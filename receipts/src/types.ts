import type * as ts from 'typescript';

export type Severity = 'error' | 'warning' | 'info';
export type Confidence = 'high' | 'medium';
export type FileClass = 'server' | 'client' | 'shared' | 'migration';

export interface Finding {
  ruleId: string;
  severity: Severity;
  file: string; // POSIX-normalised, relative to scan root
  line: number; // 1-based
  column: number; // 1-based
  message: string; // what was found, one sentence, no trailing period
  evidence: string; // the source line, trimmed, max 120 chars
  why: string; // consequence in plain language, one sentence
  confidence: Confidence;
}

export interface IgnoreEntry {
  rule: string;
  file: string;
  reason: string;
}

export interface Config {
  include: string[];
  exclude: string[];
  serverPatterns: string[];
  migrationPatterns: string[];
  publicEnvAllowlist: string[];
  rules: Record<string, Severity | 'off'>;
  ignore: IgnoreEntry[];
}

export interface SourceFileContext {
  filePath: string; // POSIX-normalised relative path
  absolutePath: string;
  content: string;
  sourceFile?: ts.SourceFile;
  fileClass: FileClass;
  lines: string[];
}

export interface ScanContext {
  root: string;
  config: Config;
  files: SourceFileContext[];
  getFile(filePath: string): SourceFileContext | undefined;
}

export interface Rule {
  id: string;
  defaultSeverity: Severity;
  title: string;
  check(ctx: ScanContext): Finding[];
}

export interface ScanSummary {
  filesScanned: number;
  findings: number;
  suppressed: number;
  parseErrors: number;
  bySeverity: {
    error: number;
    warning: number;
    info: number;
  };
}

export interface ScanResult {
  version: string;
  root: string;
  summary: ScanSummary;
  findings: Finding[];
}
