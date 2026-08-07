import * as ts from 'typescript';
import type { Finding, Rule, ScanContext } from '../types';

const SUCCESS_SIGNALS = [
  'toast.success',
  'toast',
  'notify.success',
  'notification.success',
  'enqueueSnackbar',
  'message.success',
  'alert',
  'Swal.fire',
  'sonner.success'
];

const SKIP_FILE_PATTERN = /(\.stories\.|\.test\.|\.spec\.|__mocks__|\/demo\/|\/examples?\/)/;
const SKIP_FUNC_NAME_PATTERN = /^(mock|fake|stub|demo|example)/i;

export const R02UnearnedSuccess: Rule = {
  id: 'R02-unearned-success',
  defaultSeverity: 'error',
  title: 'Success message with no awaited operation behind it',

  check(ctx: ScanContext): Finding[] {
    const findings: Finding[] = [];

    for (const sfc of ctx.files) {
      if (sfc.fileClass === 'server' || !sfc.sourceFile) continue;
      if (SKIP_FILE_PATTERN.test(sfc.filePath)) continue;

      const sourceFile = sfc.sourceFile;

      function visit(node: ts.Node) {
        if (ts.isCallExpression(node)) {
          if (isSuccessCall(node)) {
            // Guard 5: Skip if toast(...) with non-string, non-template-literal first arg
            if (isToastCallWithNonStringFirstArg(node)) {
              return;
            }

            // Find enclosing function
            const enclosingFunc = getEnclosingFunction(node);
            if (enclosingFunc) {
              // Guard 3: Skip if function name matches mock/fake/stub/demo/example
              const funcName = getFunctionName(enclosingFunc);
              if (funcName && SKIP_FUNC_NAME_PATTERN.test(funcName)) {
                return;
              }

              // Guard 1: Skip if inside .then() or catch block
              if (isInsideThenOrCatch(node)) {
                return;
              }

              // Check if preceded by await or .then(
              if (!hasAwaitedOperationBefore(node, enclosingFunc)) {
                const startPos = node.getStart(sourceFile);
                const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);
                const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

                findings.push({
                  ruleId: 'R02-unearned-success',
                  severity: 'error',
                  file: sfc.filePath,
                  line: line + 1,
                  column: character + 1,
                  message: 'Success shown without awaiting any operation',
                  evidence: lineStr,
                  why: 'The user is told it worked before anything was written, so a failure looks like a success',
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

function isSuccessCall(callNode: ts.CallExpression): boolean {
  const expr = callNode.expression;

  let text = '';
  if (ts.isIdentifier(expr)) {
    text = expr.text;
  } else if (ts.isPropertyAccessExpression(expr)) {
    text = expr.getText();
  }

  for (const sig of SUCCESS_SIGNALS) {
    if (text === sig || text.endsWith('.' + sig)) {
      return true;
    }
  }

  // setX(true) or setX(...) matching pattern
  if (ts.isIdentifier(expr)) {
    const name = expr.text;

    // setXSuccess / setXSaved / setXComplete / setXDone
    if (/^set[A-Z]\w*(Success|Saved|Complete|Done)$/.test(name)) {
      return true;
    }

    // setX(true) where name matches set(Is)?(Success|Saved|Submitted|Complete)
    if (/^set(Is)?(Success|Saved|Submitted|Complete)/.test(name)) {
      if (callNode.arguments.length > 0 && callNode.arguments[0].kind === ts.SyntaxKind.TrueKeyword) {
        return true;
      }
    }
  }

  return false;
}

function isToastCallWithNonStringFirstArg(node: ts.CallExpression): boolean {
  const text = node.expression.getText();
  if (text === 'toast' || text.endsWith('.toast')) {
    if (node.arguments.length > 0) {
      const firstArg = node.arguments[0];
      if (!ts.isStringLiteral(firstArg) && !ts.isNoSubstitutionTemplateLiteral(firstArg) && !ts.isTemplateExpression(firstArg)) {
        return true;
      }
    }
  }
  return false;
}

function getEnclosingFunction(node: ts.Node): ts.Node | undefined {
  let curr: ts.Node | undefined = node.parent;
  while (curr) {
    if (ts.isFunctionDeclaration(curr) || ts.isArrowFunction(curr) || ts.isFunctionExpression(curr) || ts.isMethodDeclaration(curr)) {
      return curr;
    }
    curr = curr.parent;
  }
  return undefined;
}

function getFunctionName(funcNode: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(funcNode) && funcNode.name) {
    return funcNode.name.text;
  }
  if (ts.isMethodDeclaration(funcNode) && ts.isIdentifier(funcNode.name)) {
    return funcNode.name.text;
  }
  if (funcNode.parent && ts.isVariableDeclaration(funcNode.parent) && ts.isIdentifier(funcNode.parent.name)) {
    return funcNode.parent.name.text;
  }
  return undefined;
}

function isInsideThenOrCatch(node: ts.Node): boolean {
  let curr: ts.Node | undefined = node.parent;
  while (curr) {
    // Check if inside a .then() or .catch() callback
    if (ts.isCallExpression(curr) && ts.isPropertyAccessExpression(curr.expression)) {
      const prop = curr.expression.name.text;
      if (prop === 'then' || prop === 'catch') {
        return true;
      }
    }
    // Check if inside catch block
    if (ts.isCatchClause(curr)) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

function hasAwaitedOperationBefore(successCallNode: ts.Node, enclosingFunc: ts.Node): boolean {
  let hasAwaitOrThen = false;

  // Walk statements of enclosing function up to the success call position
  const targetPos = successCallNode.getStart();

  function visit(n: ts.Node) {
    if (hasAwaitOrThen) return;
    if (n.getStart() >= targetPos) return;

    if (ts.isAwaitExpression(n)) {
      hasAwaitOrThen = true;
      return;
    }

    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      if (n.expression.name.text === 'then') {
        hasAwaitOrThen = true;
        return;
      }
    }

    ts.forEachChild(n, visit);
  }

  visit(enclosingFunc);
  return hasAwaitOrThen;
}
