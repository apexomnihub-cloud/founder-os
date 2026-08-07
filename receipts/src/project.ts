import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import type { Config, Finding, ScanContext, SourceFileContext } from './types';
import { walkDirectory } from './walker';
import { classifyFile } from './classify';

export function createScanContext(rootDir: string, config: Config): { ctx: ScanContext; parseErrors: Finding[] } {
  const rootAbsolute = path.resolve(rootDir);
  const relFilePaths = walkDirectory(rootAbsolute, config.include, config.exclude, config.migrationPatterns);

  const sourceFileContexts: SourceFileContext[] = [];
  const parseErrors: Finding[] = [];

  for (const relPath of relFilePaths) {
    const absPath = path.join(rootAbsolute, relPath);
    let content = '';
    try {
      content = fs.readFileSync(absPath, 'utf-8');
    } catch {
      continue;
    }

    const lines = content.split(/\r?\n/);
    const isSql = relPath.endsWith('.sql') || config.migrationPatterns.some(p => relPath.includes('migration'));

    if (isSql) {
      const fileClass = classifyFile(relPath, content, config.serverPatterns, config.migrationPatterns);
      sourceFileContexts.push({
        filePath: relPath,
        absolutePath: absPath,
        content,
        fileClass,
        lines
      });
      continue;
    }

    let scriptKind = ts.ScriptKind.TS;
    if (relPath.endsWith('.tsx')) scriptKind = ts.ScriptKind.TSX;
    else if (relPath.endsWith('.jsx')) scriptKind = ts.ScriptKind.JSX;
    else if (relPath.endsWith('.js')) scriptKind = ts.ScriptKind.JS;

    let sourceFile: ts.SourceFile | undefined;
    try {
      sourceFile = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true, scriptKind);
    } catch (err: any) {
      parseErrors.push({
        ruleId: 'R00-parse-error',
        severity: 'info',
        file: relPath,
        line: 1,
        column: 1,
        message: `Failed to parse file: ${err.message || 'unknown error'}`,
        evidence: lines[0] ? lines[0].trim().slice(0, 120) : '',
        why: 'File could not be parsed by TypeScript compiler',
        confidence: 'high'
      });
    }

    const fileClass = classifyFile(relPath, content, config.serverPatterns, config.migrationPatterns, sourceFile);

    sourceFileContexts.push({
      filePath: relPath,
      absolutePath: absPath,
      content,
      sourceFile,
      fileClass,
      lines
    });
  }

  const fileMap = new Map<string, SourceFileContext>();
  for (const sfc of sourceFileContexts) {
    fileMap.set(sfc.filePath, sfc);
  }

  const ctx: ScanContext = {
    root: rootDir,
    config,
    files: sourceFileContexts,
    getFile(fp: string) {
      return fileMap.get(fp);
    }
  };

  return { ctx, parseErrors };
}
