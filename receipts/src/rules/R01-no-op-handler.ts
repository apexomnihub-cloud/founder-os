import * as ts from 'typescript';
import type { Finding, Rule, ScanContext } from '../types';
import { SIDE_EFFECT_CALLEES, SUPABASE_READS, SUPABASE_WRITES } from './index';

const ALLOWED_EVENTS = new Set(['onClick', 'onSubmit', 'onChange', 'onDoubleClick', 'onDrop', 'onPaste']);
const SKIP_FILE_PATTERN = /(\.stories\.|\.test\.|\.spec\.|__mocks__|\/demo\/|\/examples?\/)/;

export const R01NoOpHandler: Rule = {
  id: 'R01-no-op-handler',
  defaultSeverity: 'error',
  title: 'Event handler changes local state and nothing else',

  check(ctx: ScanContext): Finding[] {
    const findings: Finding[] = [];

    for (const sfc of ctx.files) {
      if (sfc.fileClass === 'server' || !sfc.sourceFile) continue;
      if (SKIP_FILE_PATTERN.test(sfc.filePath)) continue;

      const sourceFile = sfc.sourceFile;
      const importedNames = getImportedNames(sourceFile);

      function visit(node: ts.Node) {
        if (ts.isJsxAttribute(node)) {
          const attrName = ts.isIdentifier(node.name) ? node.name.text : node.name.name.text;

          if (attrName.startsWith('on') && ALLOWED_EVENTS.has(attrName) && node.initializer && ts.isJsxExpression(node.initializer)) {
            const expr = node.initializer.expression;
            const localFunctions = getLocalFunctionDeclarations(node);
            let body: ts.ConciseBody | undefined;

            if (expr && (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr))) {
              body = expr.body;
            } else if (expr && ts.isIdentifier(expr) && localFunctions.has(expr.text)) {
              const fnDecl = localFunctions.get(expr.text)!;
              if (ts.isFunctionDeclaration(fnDecl) && fnDecl.body) {
                body = fnDecl.body;
              } else if (ts.isArrowFunction(fnDecl) || ts.isFunctionExpression(fnDecl)) {
                body = fnDecl.body;
              }
            }

            if (body) {
              // Guard 1: Skip if empty or only preventDefault/stopPropagation
              if (isEmptyOrOnlyPreventDefault(body)) {
                return;
              }

              // Check if handler modifies local state
              const touchesState = modifiesLocalState(body);
              if (!touchesState) {
                return;
              }

              // Get enclosing component parameters
              const compParams = getEnclosingComponentParams(node);

              // Check if handler has any side effect
              const hasSideEffect = checkSideEffect(body, importedNames, compParams, localFunctions);
              if (!hasSideEffect) {
                const startPos = node.name.getStart(sourceFile);
                const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);
                const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

                findings.push({
                  ruleId: 'R01-no-op-handler',
                  severity: 'error',
                  file: sfc.filePath,
                  line: line + 1,
                  column: character + 1,
                  message: `${attrName} handler updates local state but never reaches a server`,
                  evidence: lineStr,
                  why: 'The interface changes but nothing is persisted, so the change disappears on reload',
                  confidence: 'high'
                });
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      }

      visit(sourceFile);
    }

    return findings;
  }
};

function isEmptyOrOnlyPreventDefault(body: ts.ConciseBody): boolean {
  if (ts.isBlock(body)) {
    if (body.statements.length === 0) return true;
    if (body.statements.length === 1) {
      const stmt = body.statements[0];
      if (ts.isExpressionStatement(stmt)) {
        return isPreventDefaultCall(stmt.expression);
      }
    }
    return false;
  } else {
    return isPreventDefaultCall(body);
  }
}

function isPreventDefaultCall(node: ts.Expression): boolean {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const prop = node.expression.name.text;
    return prop === 'preventDefault' || prop === 'stopPropagation';
  }
  return false;
}

function modifiesLocalState(node: ts.Node): boolean {
  let modified = false;

  function visit(n: ts.Node) {
    if (modified) return;

    if (ts.isCallExpression(n)) {
      if (ts.isIdentifier(n.expression)) {
        const name = n.expression.text;
        if (/^set[A-Z]/.test(name) || name === 'dispatch') {
          modified = true;
          return;
        }
      }
    }

    // Assignment to useRef .current
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (ts.isPropertyAccessExpression(n.left) && n.left.name.text === 'current') {
        modified = true;
        return;
      }
    }

    ts.forEachChild(n, visit);
  }

  visit(node);
  return modified;
}

function getImportedNames(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();

  for (const stmt of sourceFile.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.importClause) {
      const clause = stmt.importClause;
      if (clause.name) {
        names.add(clause.name.text);
      }
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          names.add(clause.namedBindings.name.text);
        } else if (ts.isNamedImports(clause.namedBindings)) {
          for (const spec of clause.namedBindings.elements) {
            names.add(spec.name.text);
          }
        }
      }
    }
  }

  return names;
}

function getLocalFunctionDeclarations(startNode: ts.Node): Map<string, ts.Node> {
  const map = new Map<string, ts.Node>();
  let curr: ts.Node | undefined = startNode;

  while (curr) {
    let stmts: ts.NodeArray<ts.Statement> | undefined;
    if (ts.isSourceFile(curr) || ts.isBlock(curr)) {
      stmts = curr.statements;
    } else if (ts.isFunctionDeclaration(curr) && curr.body) {
      stmts = curr.body.statements;
    }

    if (stmts) {
      for (const stmt of stmts) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          map.set(stmt.name.text, stmt);
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name) && decl.initializer) {
              if (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) {
                map.set(decl.name.text, decl.initializer);
              }
            }
          }
        }
      }
    }
    curr = curr.parent;
  }

  return map;
}

function getEnclosingComponentParams(node: ts.Node): Set<string> {
  const params = new Set<string>();
  let curr: ts.Node | undefined = node.parent;

  while (curr) {
    if (ts.isFunctionDeclaration(curr) || ts.isArrowFunction(curr) || ts.isFunctionExpression(curr)) {
      for (const param of curr.parameters) {
        if (ts.isIdentifier(param.name)) {
          params.add(param.name.text);
        } else if (ts.isObjectBindingPattern(param.name)) {
          for (const elt of param.name.elements) {
            if (ts.isIdentifier(elt.name)) {
              params.add(elt.name.text);
            }
          }
        }
      }
      break;
    }
    curr = curr.parent;
  }

  return params;
}

function checkSideEffect(
  node: ts.Node,
  importedNames: Set<string>,
  compParams: Set<string>,
  localFunctions: Map<string, ts.Node>,
  depth: number = 0
): boolean {
  if (depth > 1) return false;
  let hasSide = false;

  function visit(n: ts.Node) {
    if (hasSide) return;

    if (ts.isAwaitExpression(n)) {
      hasSide = true;
      return;
    }

    if (ts.isCallExpression(n)) {
      const expr = n.expression;

      if (ts.isIdentifier(expr)) {
        const name = expr.text;
        if (SIDE_EFFECT_CALLEES.includes(name)) {
          hasSide = true;
          return;
        }
        if (importedNames.has(name)) {
          hasSide = true;
          return;
        }
        if (compParams.has(name)) {
          hasSide = true;
          return;
        }
        if (localFunctions.has(name) && depth === 0) {
          const fnBody = localFunctions.get(name)!;
          if (checkSideEffect(fnBody, importedNames, compParams, localFunctions, depth + 1)) {
            hasSide = true;
            return;
          }
        }
      }

      if (ts.isPropertyAccessExpression(expr)) {
        const propName = expr.name.text;

        if (SUPABASE_WRITES.includes(propName) || SUPABASE_READS.includes(propName)) {
          hasSide = true;
          return;
        }

        if (propName === 'push' || propName === 'replace') {
          if (ts.isIdentifier(expr.expression) && expr.expression.text.includes('router')) {
            hasSide = true;
            return;
          }
        }

        if (propName === 'submit') {
          hasSide = true;
          return;
        }

        if (ts.isIdentifier(expr.expression) && expr.expression.text === 'navigator') {
          hasSide = true;
          return;
        }

        if (ts.isIdentifier(expr.expression) && compParams.has(expr.expression.text)) {
          hasSide = true;
          return;
        }
      }
    }

    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (ts.isPropertyAccessExpression(n.left)) {
        const text = n.left.getText();
        if (text.startsWith('window.location') || text.startsWith('location.')) {
          hasSide = true;
          return;
        }
      }
    }

    ts.forEachChild(n, visit);
  }

  visit(node);
  return hasSide;
}
