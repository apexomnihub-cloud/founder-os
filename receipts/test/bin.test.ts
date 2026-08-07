import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';

const REPO = path.resolve(__dirname, '../..');
const BIN = path.join(REPO, 'bin', 'unproven.js');
const FIXTURES = path.join(REPO, 'fixtures', 'sample-app');

function runBin(args: string[]): { stdout: string; status: number } {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
    return { stdout, status: 0 };
  } catch (err: any) {
    return { stdout: (err.stdout as string) ?? '', status: err.status as number };
  }
}

test('bin: produces output and exits 1 on the defective fixture app', () => {
  const { stdout, status } = runBin([FIXTURES, '--no-color']);
  assert.notEqual(stdout.trim(), '', 'binary must not exit silently with no output');
  assert.match(stdout, /unproven v/);
  assert.match(stdout, /No receipts for \d+ claims/);
  assert.equal(status, 1, 'binary must exit 1 when errors are found');
});

test('bin: emits parseable JSON with findings', () => {
  const { stdout, status } = runBin([FIXTURES, '--json']);
  const parsed = JSON.parse(stdout);
  assert.ok(parsed.findings.length > 0, 'JSON output must contain findings');
  assert.equal(parsed.summary.findings, parsed.findings.length);
  assert.equal(status, 1);
});

test('bin: exits 2 on a nonexistent path', () => {
  assert.equal(runBin([path.join(REPO, 'no-such-dir')]).status, 2);
});

test('bin: --version and --help exit 0 with output', () => {
  for (const flag of ['--version', '--help']) {
    const { stdout, status } = runBin([flag]);
    assert.notEqual(stdout.trim(), '', `${flag} must print something`);
    assert.equal(status, 0, `${flag} must exit 0`);
  }
});

test('bin: never prints a full credential from the fixtures', () => {
  const { stdout } = runBin([FIXTURES, '--no-color']);
  assert.doesNotMatch(stdout, /sk_live_[A-Za-z0-9]{20,}/, 'credential must be redacted');
});
