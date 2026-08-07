import * as ts from 'typescript';
import type { Finding, Rule, ScanContext } from '../types';
import { SIDE_EFFECT_CALLEES, SUPABASE_WRITES } from './index';

export const R03FloatingMutation: Rule = {
  id: 'R03-floating-mutation',
  defaultSeverity: 'error',
  title: 'Write operation whose result is discarded',

  check(ctx: ScanContext): Finding[] {
    const findings: Finding[] = [];

    for (const sfc of ctx.files) {
      if (!sfc.sourceFile) continue;

      const sourceFile = sfc.sourceFile;

      function visit(node: ts.Node) {
        if (ts.isExpressionStatement(node)) {
          let expr = node.expression;

          // Guard 2: Skip void-prefixed expressions: void fetch(...)
          if (ts.isVoidExpression(expr)) {
            return;
          }

          // Check if expression is a CallExpression
          if (ts.isCallExpression(expr)) {
            const calleeInfo = matchFloatingMutationCallee(expr);
            if (calleeInfo) {
              // Guard 1: Skip if preceded on immediately previous line by fire-and-forget comment
              const startPos = node.getStart(sourceFile);
              const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);

              if (hasFireAndForgetComment(sfc.lines, line)) {
                return;
              }

              // Guard 4: Skip if chain contains .subscribe( or .on(
              if (hasStreamRegistration(expr)) {
                return;
              }

              // Guard 3: Skip if non-async in useEffect cleanup
              if (isUseEffectCleanup(node)) {
                return;
              }

              const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

              findings.push({
                ruleId: 'R03-floating-mutation',
                severity: 'error',
                file: sfc.filePath,
                line: line + 1,
                column: character + 1,
                message: `${calleeInfo.displayCallee} result is discarded, so failures are invisible`,
                evidence: lineStr,
                why: 'If this operation fails, nothing catches it and the interface continues as though it succeeded',
                confidence: 'high'
              });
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

function matchFloatingMutationCallee(callNode: ts.CallExpression): { displayCallee: string } | null {
  const calleeText = callNode.expression.getText();

  // Check if ending in .then or .catch (which means it's handled)
  if (ts.isPropertyAccessExpression(callNode.expression)) {
    const propName = callNode.expression.name.text;
    if (propName === 'then' || propName === 'catch') {
      return null;
    }
  }

  // Case a: member call ending in SUPABASE_WRITES member
  if (ts.isPropertyAccessExpression(callNode.expression)) {
    const propName = callNode.expression.name.text;
    if (SUPABASE_WRITES.includes(propName)) {
      // Build clean display callee e.g. "supabase.from('orders').insert"
      return { displayCallee: truncateCalleeText(calleeText) };
    }
  }

  // Case b: call to SIDE_EFFECT_CALLEES entry
  if (ts.isIdentifier(callNode.expression)) {
    const name = callNode.expression.text;
    if (SIDE_EFFECT_CALLEES.includes(name)) {
      return { displayCallee: name };
    }
  }

  // Case c: member call ending in .mutateAsync or .mutate
  if (ts.isPropertyAccessExpression(callNode.expression)) {
    const propName = callNode.expression.name.text;
    if (propName === 'mutateAsync' || propName === 'mutate') {
      return { displayCallee: truncateCalleeText(calleeText) };
    }
  }

  return null;
}

function truncateCalleeText(text: string): string {
  // Truncate long receiver chains if needed
  if (text.length > 50) {
    return text.slice(0, 47) + '...';
  }
  return text;
}

function hasFireAndForgetComment(lines: string[], currentLineIndex: number): boolean {
  if (currentLineIndex > 0) {
    const prevLine = lines[currentLineIndex - 1];
    const lower = prevLine.toLowerCase();
    if (lower.includes('fire-and-forget') || lower.includes('fire and forget') || lower.includes('intentionally not awaited')) {
      return true;
    }
  }
  // Also check same line comment
  const currentLine = lines[currentLineIndex] || '';
  const lowerCurrent = currentLine.toLowerCase();
  if (lowerCurrent.includes('fire-and-forget') || lowerCurrent.includes('fire and forget') || lowerCurrent.includes('intentionally not awaited')) {
    return true;
  }
  return false;
}

function hasStreamRegistration(callNode: ts.CallExpression): boolean {
  let curr: ts.Expression = callNode.expression;
  while (curr) {
    if (ts.isCallExpression(curr)) {
      if (ts.isPropertyAccessExpression(curr.expression)) {
        const prop = curr.expression.name.text;
        if (prop === 'subscribe' || prop === 'on') {
          return true;
        }
      }
      curr = curr.expression;
    } else if (ts.isPropertyAccessExpression(curr)) {
      const prop = curr.name.text;
      if (prop === 'subscribe' || prop === 'on') {
        return true;
      }
      curr = curr.expression;
    } else {
      break;
    }
  }
  return false;
}

function isUseEffectCleanup(node: ts.Node): boolean {
  let curr: ts.Node | undefined = node.parent;
  let isReturnStmt = false;

  while (curr) {
    if (ts.isReturnStatement(curr)) {
      isReturnStmt = true;
    }
    if (ts.isCallExpression(curr) && ts.isIdentifier(curr.expression) && curr.expression.text === 'useEffect') {
      if (isReturnStmt) {
        // Check if enclosing function is async
        const fnNode = getEnclosingFunc(node);
        if (fnNode && !isAsyncFunction(fnNode)) {
          return true;
        }
      }
    }
    curr = curr.parent;
  }
  return false;
}

function getEnclosingFunc(node: ts.Node): ts.Node | undefined {
  let curr: ts.Node | undefined = node.parent;
  while (curr) {
    if (ts.isFunctionDeclaration(curr) || ts.isArrowFunction(curr) || ts.isFunctionExpression(curr)) {
      return curr;
    }
    curr = curr.parent;
  }
  return undefined;
}

function isAsyncFunction(fnNode: ts.Node): boolean {
  if (ts.isFunctionDeclaration(fnNode) || ts.isArrowFunction(fnNode) || ts.isFunctionExpression(fnNode)) {
    return (ts.getCombinedModifierFlags(fnNode) & ts.ModifierFlags.Async) !== 0;
  }
  return false;
}
