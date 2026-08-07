import * as ts from 'typescript';
import type { Finding, Rule, ScanContext, SourceFileContext } from '../types';

const COSMETIC_PATTERN = /^(isOpen|isLoading|isVisible|isMobile|isDark|isActive|isExpanded|isHovered|isFocused|isDisabled|isCollapsed|isDragging|isSelected|hasError|hasFocus|canScroll|shouldAnimate|shouldRender)$/;
const GATING_NAME_PATTERN = /^(is|can|has|may|should)[A-Z]|(Admin|Owner|Permission|Role|Access|Allowed|Authorized)$/i;

interface GatingOccurrence {
  name: string;
  sfc: SourceFileContext;
  line: number;
  column: number;
  evidence: string;
}

export const R04UiOnlyAuthorization: Rule = {
  id: 'R04-ui-only-authorization',
  defaultSeverity: 'error',
  title: 'Permission check appears only in the interface',

  check(ctx: ScanContext): Finding[] {
    const serverOrMigrationFiles = ctx.files.filter(f => f.fileClass === 'server' || f.fileClass === 'migration');

    if (serverOrMigrationFiles.length === 0) {
      return [
        {
          ruleId: 'R04-ui-only-authorization',
          severity: 'info',
          file: '.',
          line: 1,
          column: 1,
          message: 'no server-side or migration files found, authorization coverage not checked',
          evidence: '',
          why: 'A frontend-only repository must not be flooded with false positives',
          confidence: 'medium'
        }
      ];
    }

    const clientFiles = ctx.files.filter(f => f.fileClass === 'client');
    const collectedGatings: GatingOccurrence[] = [];

    for (const sfc of clientFiles) {
      if (!sfc.sourceFile) continue;
      const sourceFile = sfc.sourceFile;

      function visit(node: ts.Node) {
        if (ts.isJsxExpression(node) && node.expression) {
          collectGatingNamesFromExpr(node.expression, sfc, sourceFile, collectedGatings);
        }

        if (ts.isJsxAttribute(node) && node.name) {
          const attr = ts.isIdentifier(node.name) ? node.name.text : node.name.name.text;
          if (attr === 'disabled' || attr === 'hidden' || attr === 'readOnly') {
            if (node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression) {
              collectGatingNamesFromExpr(node.initializer.expression, sfc, sourceFile, collectedGatings);
            }
          }
        }

        if (ts.isIfStatement(node)) {
          if (isReturnNullGuard(node.thenStatement)) {
            collectGatingNamesFromExpr(node.expression, sfc, sourceFile, collectedGatings);
          }
        }

        ts.forEachChild(node, visit);
      }

      visit(sourceFile);
    }

    const uniqueGatings = new Map<string, GatingOccurrence>();
    for (const g of collectedGatings) {
      if (!uniqueGatings.has(g.name)) {
        uniqueGatings.set(g.name, g);
      }
    }

    const findings: Finding[] = [];

    for (const [name, g] of uniqueGatings.entries()) {
      let foundServerSide = false;

      for (const smf of serverOrMigrationFiles) {
        if (smf.content.includes(name)) {
          foundServerSide = true;
          break;
        }
      }

      if (!foundServerSide) {
        findings.push({
          ruleId: 'R04-ui-only-authorization',
          severity: 'error',
          file: g.sfc.filePath,
          line: g.line,
          column: g.column,
          message: `'${name}' gates the interface but appears nowhere server-side`,
          evidence: g.evidence,
          why: 'Anyone calling the API directly bypasses this check entirely',
          confidence: 'medium'
        });
      }
    }

    return findings;
  }
};

function collectGatingNamesFromExpr(
  expr: ts.Expression,
  sfc: SourceFileContext,
  sourceFile: ts.SourceFile,
  out: GatingOccurrence[]
) {
  function walk(n: ts.Expression) {
    if (ts.isPrefixUnaryExpression(n)) {
      walk(n.operand);
      return;
    }

    if (ts.isParenthesizedExpression(n)) {
      walk(n.expression);
      return;
    }

    if (ts.isBinaryExpression(n)) {
      const roleName = getRoleComparisonName(n);
      if (roleName) {
        if (!COSMETIC_PATTERN.test(roleName)) {
          addOccurrence(roleName, n, sfc, sourceFile, out);
        }
      }
      walk(n.left);
      walk(n.right);
      return;
    }

    if (ts.isIdentifier(n)) {
      const name = n.text;
      if (GATING_NAME_PATTERN.test(name) && !COSMETIC_PATTERN.test(name)) {
        addOccurrence(name, n, sfc, sourceFile, out);
      }
      return;
    }

    if (ts.isPropertyAccessExpression(n)) {
      const propName = n.name.text;
      if (GATING_NAME_PATTERN.test(propName) && !COSMETIC_PATTERN.test(propName)) {
        addOccurrence(propName, n, sfc, sourceFile, out);
      }
      return;
    }
  }

  walk(expr);
}

function getRoleComparisonName(binExpr: ts.BinaryExpression): string | null {
  const leftText = binExpr.left.getText();
  const rightText = binExpr.right.getText();

  if (leftText.endsWith('.role') || leftText.endsWith('.roles') || leftText.endsWith('.permissions') || leftText.endsWith('.plan')) {
    if (ts.isStringLiteral(binExpr.right)) {
      return binExpr.right.text;
    }
  }

  if (rightText.endsWith('.role') || rightText.endsWith('.roles') || rightText.endsWith('.permissions') || rightText.endsWith('.plan')) {
    if (ts.isStringLiteral(binExpr.left)) {
      return binExpr.left.text;
    }
  }

  return null;
}

function isReturnNullGuard(stmt: ts.Statement): boolean {
  if (ts.isReturnStatement(stmt)) {
    if (stmt.expression && stmt.expression.kind === ts.SyntaxKind.NullKeyword) {
      return true;
    }
  }
  if (ts.isBlock(stmt)) {
    if (stmt.statements.length === 1 && ts.isReturnStatement(stmt.statements[0])) {
      const ret = stmt.statements[0];
      if (ret.expression && ret.expression.kind === ts.SyntaxKind.NullKeyword) {
        return true;
      }
    }
  }
  return false;
}

function addOccurrence(
  name: string,
  node: ts.Node,
  sfc: SourceFileContext,
  sourceFile: ts.SourceFile,
  out: GatingOccurrence[]
) {
  const startPos = node.getStart(sourceFile);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);
  const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

  out.push({
    name,
    sfc,
    line: line + 1,
    column: character + 1,
    evidence: lineStr
  });
}
