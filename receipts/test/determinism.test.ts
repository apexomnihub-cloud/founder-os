import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { runCli } from '../src/cli';

const FIXTURES_DIR = path.resolve(__dirname, '../../fixtures/sample-app');

function captureJsonRun(): string {
  let stdout = '';
  const origStdoutWrite = process.stdout.write;

  process.stdout.write = (chunk: any) => {
    stdout += chunk.toString();
    return true;
  };

  try {
    runCli(['node', 'receipts', FIXTURES_DIR, '--json']);
  } finally {
    process.stdout.write = origStdoutWrite;
  }

  return stdout;
}

test('Determinism - Two consecutive runs produce byte-identical output', () => {
  const run1 = captureJsonRun();
  const run2 = captureJsonRun();

  assert.equal(run1, run2, 'JSON output must be byte-identical on consecutive runs');
});

test('Determinism - Findings are sorted by file, then line, then ruleId', () => {
  const jsonStr = captureJsonRun();
  const data = JSON.parse(jsonStr);
  const findings: any[] = data.findings;

  for (let i = 1; i < findings.length; i++) {
    const prev = findings[i - 1];
    const curr = findings[i];

    const fileCmp = prev.file.localeCompare(curr.file);
    if (fileCmp === 0) {
      if (prev.line === curr.line) {
        assert.ok(
          prev.ruleId.localeCompare(curr.ruleId) <= 0,
          `Findings on same file & line must be sorted by ruleId: ${prev.ruleId} vs ${curr.ruleId}`
        );
      } else {
        assert.ok(prev.line < curr.line, `Findings on same file must be sorted by line: ${prev.line} vs ${curr.line}`);
      }
    } else {
      assert.ok(fileCmp < 0, `Findings must be sorted by file: ${prev.file} vs ${curr.file}`);
    }
  }
});
