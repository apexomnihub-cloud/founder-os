import * as ts from 'typescript';
import { matchGlob } from './walker';
import type { FileClass } from './types';

function hasDirective(content: string, directive: string): boolean {
  // Strip comments and leading whitespace
  const stripped = content
    .replace(/^\s*#(?:[^\n]*\n)?/, '') // shebang
    .replace(/^\s*\/\*[\s\S]*?\*\//, '') // leading block comment
    .replace(/^\s*\/\/.*/, '') // leading line comment
    .trim();

  const regex = new RegExp(`^['"]${directive}['"]`);
  return regex.test(stripped);
}

function hasJsxInAst(sourceFile?: ts.SourceFile): boolean {
  if (!sourceFile) return false;
  let found = false;

  function visit(node: ts.Node) {
    if (found) return;

    // Check if node is JSX element, self-closing element, or fragment
    if (
      ts.isJsxElement(node) ||
      ts.isJsxSelfClosingElement(node) ||
      ts.isJsxFragment(node) ||
      ts.isJsxAttribute(node)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

export function classifyFile(
  relPath: string,
  content: string,
  serverPatterns: string[],
  migrationPatterns: string[],
  sourceFile?: ts.SourceFile
): FileClass {
  // Check migration
  for (const pattern of migrationPatterns) {
    if (matchGlob(relPath, pattern)) {
      return 'migration';
    }
  }
  if (relPath.endsWith('.sql')) {
    return 'migration';
  }

  // Check server directive or server patterns
  const isUseServer = hasDirective(content, 'use server');
  const isServerPattern = serverPatterns.some(p => matchGlob(relPath, p));

  if (isUseServer || isServerPattern) {
    return 'server';
  }

  // Check client directive or JSX
  const isUseClient = hasDirective(content, 'use client');
  const hasJsxExt = relPath.endsWith('.tsx') || relPath.endsWith('.jsx');
  const hasJsxNodes = hasJsxInAst(sourceFile);

  if (isUseClient || hasJsxExt || hasJsxNodes) {
    return 'client';
  }

  return 'shared';
}
