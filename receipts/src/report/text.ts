import type { Finding, ScanResult } from '../types';

export function formatTextReport(result: ScanResult, useColor: boolean): string {
  const lines: string[] = [];

  // Header line
  lines.push('unproven v0.1.0  ·  Your app says it worked. Prove it.');
  lines.push('');

  // Group findings by file
  const grouped = new Map<string, Finding[]>();
  for (const f of result.findings) {
    if (!grouped.has(f.file)) {
      grouped.set(f.file, []);
    }
    grouped.get(f.file)!.push(f);
  }

  for (const [filePath, fileFindings] of grouped.entries()) {
    lines.push(`  ${filePath}`);

    for (const f of fileFindings) {
      const locStr = `${f.line}:${f.column}`.padEnd(7);
      const sevStr = formatSeverity(f.severity, useColor).padEnd(useColor ? 16 : 7);
      const ruleCode = getRuleCode(f.ruleId).padEnd(4);

      lines.push(`    ${locStr} ${sevStr} ${ruleCode} ${f.message}`);
      if (f.evidence) {
        lines.push(`                         ${f.evidence}`);
      }
      if (f.why) {
        // Indent why message nicely
        const wrappedWhy = wrapText(f.why, 60);
        for (const wLine of wrappedWhy) {
          lines.push(`                         ${wLine}`);
        }
      }
      lines.push('');
    }
  }

  // Summary section
  lines.push('  ─────────────────────────────────────────────────────────────────────');

  const filesCount = result.summary.filesScanned;
  const totalFindings = result.summary.findings;
  const errCount = result.summary.bySeverity.error;
  const warnCount = result.summary.bySeverity.warning;
  const infoCount = result.summary.bySeverity.info;
  const suppressedCount = result.summary.suppressed;
  const parseErrCount = result.summary.parseErrors;

  const findingNoun = totalFindings === 1 ? 'finding' : 'findings';

  lines.push(`  ${filesCount} files scanned  ·  ${totalFindings} ${findingNoun}  ·  ${errCount} error  ${warnCount} warning  ${infoCount} info`);
  lines.push(`  ${suppressedCount} suppressed  ·  ${parseErrCount} parse errors`);
  lines.push('');

  if (totalFindings === 0) {
    lines.push('  Every claim has a receipt.');
  } else if (totalFindings === 1) {
    lines.push('  No receipts for 1 claim.');
  } else {
    lines.push(`  No receipts for ${totalFindings} claims.`);
  }

  return lines.join('\n') + '\n';
}

function formatSeverity(sev: 'error' | 'warning' | 'info', useColor: boolean): string {
  if (!useColor) return sev;
  if (sev === 'error') return '\x1b[31merror\x1b[0m';
  if (sev === 'warning') return '\x1b[33mwarning\x1b[0m';
  if (sev === 'info') return '\x1b[2minfo\x1b[0m';
  return sev;
}

function getRuleCode(ruleId: string): string {
  const match = /^R\d+/.exec(ruleId);
  return match ? match[0] : ruleId;
}

function wrapText(text: string, maxLen: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let curr = '';

  for (const w of words) {
    if ((curr + ' ' + w).trim().length > maxLen) {
      if (curr) lines.push(curr);
      curr = w;
    } else {
      curr = curr ? curr + ' ' + w : w;
    }
  }
  if (curr) lines.push(curr);

  return lines;
}
