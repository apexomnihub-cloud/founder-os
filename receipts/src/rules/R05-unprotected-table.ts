import * as ts from 'typescript';
import type { Finding, Rule, ScanContext, SourceFileContext } from '../types';

interface TableOccurrence {
  tableName: string;
  sfc: SourceFileContext;
  line: number;
  column: number;
  evidence: string;
}

export const R05UnprotectedTable: Rule = {
  id: 'R05-unprotected-table',
  defaultSeverity: 'error',
  title: 'Table reachable from the client with no row-level security',

  check(ctx: ScanContext): Finding[] {
    const migrationFiles = ctx.files.filter(f => f.fileClass === 'migration');

    // Guard 1: If no migration files exist, emit one info finding
    if (migrationFiles.length === 0) {
      return [
        {
          ruleId: 'R05-unprotected-table',
          severity: 'info',
          file: '.',
          line: 1,
          column: 1,
          message: 'no migration files found, row level security not verified',
          evidence: '',
          why: 'Row level security can only be verified against migration files',
          confidence: 'high'
        }
      ];
    }

    // Pass 1: Collect table names from .from('X') calls in client and shared files
    const targetFiles = ctx.files.filter(f => f.fileClass === 'client' || f.fileClass === 'shared');
    const tableOccurrences: TableOccurrence[] = [];

    for (const sfc of targetFiles) {
      if (!sfc.sourceFile) continue;
      const sourceFile = sfc.sourceFile;

      function visit(node: ts.Node) {
        if (ts.isCallExpression(node)) {
          if (ts.isPropertyAccessExpression(node.expression)) {
            const propName = node.expression.name.text;
            if (propName === 'from') {
              const receiverText = node.expression.expression.getText();
              if (/supabase|sb|db/i.test(receiverText)) {
                if (node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) {
                  const tableName = node.arguments[0].text;
                  const startPos = node.getStart(sourceFile);
                  const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);
                  const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

                  tableOccurrences.push({
                    tableName,
                    sfc,
                    line: line + 1,
                    column: character + 1,
                    evidence: lineStr
                  });
                }
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      }

      visit(sourceFile);
    }

    // Deduplicate table occurrences by name, keeping first occurrence
    const uniqueTables = new Map<string, TableOccurrence>();
    for (const occ of tableOccurrences) {
      if (!uniqueTables.has(occ.tableName)) {
        uniqueTables.set(occ.tableName, occ);
      }
    }

    // Pass 2: Parse migration files for rlsEnabled and policied table names
    const rlsEnabledTables = new Set<string>();
    const policiedTables = new Set<string>();

    const rlsRegex = /alter\s+table\s+(?:only\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?\s+enable\s+row\s+level\s+security/gi;
    const policyRegex = /create\s+policy\s+[^\n]*?\son\s+(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi;

    for (const mf of migrationFiles) {
      let match: RegExpExecArray | null;

      // Reset regex state
      rlsRegex.lastIndex = 0;
      while ((match = rlsRegex.exec(mf.content)) !== null) {
        if (match[1]) {
          rlsEnabledTables.add(match[1].toLowerCase());
        }
      }

      policyRegex.lastIndex = 0;
      while ((match = policyRegex.exec(mf.content)) !== null) {
        if (match[1]) {
          policiedTables.add(match[1].toLowerCase());
        }
      }
    }

    const findings: Finding[] = [];

    for (const [name, occ] of uniqueTables.entries()) {
      const lowerName = name.toLowerCase();

      // Message A: absent from rlsEnabled
      if (!rlsEnabledTables.has(lowerName)) {
        findings.push({
          ruleId: 'R05-unprotected-table',
          severity: 'error',
          file: occ.sfc.filePath,
          line: occ.line,
          column: occ.column,
          message: `Table '${name}' is queried from the client but row level security is never enabled`,
          evidence: occ.evidence,
          why: 'Any user with the public key can read or write this table directly',
          confidence: 'high'
        });
      }
      // Message B: present in rlsEnabled but absent from policied
      else if (!policiedTables.has(lowerName)) {
        findings.push({
          ruleId: 'R05-unprotected-table',
          severity: 'warning',
          file: occ.sfc.filePath,
          line: occ.line,
          column: occ.column,
          message: `Table '${name}' has row level security enabled but no policy, so every query returns nothing`,
          evidence: occ.evidence,
          why: 'Enabled without a policy denies all access, so this table is either unused or silently broken',
          confidence: 'high'
        });
      }
    }

    return findings;
  }
};
