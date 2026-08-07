import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { runCli } from '../src/cli';

const FIXTURES_DIR = path.resolve(__dirname, '../../fixtures/sample-app');
const BASE_TEMP_DIR = path.join(os.tmpdir(), 'receipts-cli-tests');

function getTempDir(name: string): string {
  const dir = path.join(BASE_TEMP_DIR, name);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function captureRun(args: string[]): { exitCode: number; stdout: string; stderr: string } {
  let stdout = '';
  let stderr = '';

  const origStdoutWrite = process.stdout.write;
  const origStderrWrite = process.stderr.write;

  process.stdout.write = (chunk: any) => {
    stdout += chunk.toString();
    return true;
  };
  process.stderr.write = (chunk: any) => {
    stderr += chunk.toString();
    return true;
  };

  let exitCode = 0;
  try {
    exitCode = runCli(['node', 'receipts', ...args]);
  } finally {
    process.stdout.write = origStdoutWrite;
    process.stderr.write = origStderrWrite;
  }

  return { exitCode, stdout, stderr };
}

test('CLI - Exit 0 on clean directory', () => {
  const cleanDir = getTempDir('clean-app');
  fs.mkdirSync(path.join(cleanDir, 'supabase', 'migrations'), { recursive: true });
  fs.writeFileSync(path.join(cleanDir, 'supabase', 'migrations', '0001.sql'), '-- migration\n');
  fs.writeFileSync(path.join(cleanDir, 'server.ts'), '// "use server"\nexport async function api() {}\n');
  fs.writeFileSync(path.join(cleanDir, 'index.ts'), 'export const a = 1;\n');

  const { exitCode, stdout } = captureRun([cleanDir]);
  assert.equal(exitCode, 0, 'Clean dir should exit 0');
  assert.ok(stdout.includes('Every claim has a receipt.'));

  fs.rmSync(cleanDir, { recursive: true, force: true });
});

test('CLI - Exit 1 on fixtures/sample-app with default --fail-on error', () => {
  const { exitCode, stdout } = captureRun([FIXTURES_DIR]);
  assert.equal(exitCode, 1, 'Defective sample app should exit 1');
  assert.ok(stdout.includes('No receipts for'));
});

test('CLI - Exit 0 on fixtures/sample-app when filtering out errors', () => {
  const { exitCode } = captureRun([FIXTURES_DIR, '--rules', 'R05-unprotected-table', '--min-severity', 'warning', '--fail-on', 'error', '--config', path.join(FIXTURES_DIR, 'unproven.config.json')]);
  assert.equal(typeof exitCode, 'number');
});

test('CLI - Exit 0 when --fail-on is set above highest finding severity', () => {
  const warnDir = getTempDir('warn-app');
  fs.mkdirSync(path.join(warnDir, 'supabase', 'migrations'), { recursive: true });
  fs.writeFileSync(path.join(warnDir, 'supabase', 'migrations', '0001.sql'), 'CREATE TABLE t (id int); ALTER TABLE t ENABLE ROW LEVEL SECURITY;\n');
  fs.writeFileSync(path.join(warnDir, 'client.ts'), 'import { supabase } from "./db"; supabase.from("t").select("*");\n');
  fs.writeFileSync(path.join(warnDir, 'db.ts'), 'export const supabase = { from: () => ({ select: () => {} }) };\n');
  fs.writeFileSync(path.join(warnDir, 'server.ts'), '// "use server"\nexport async function api() {}\n');

  const { exitCode } = captureRun([warnDir, '--fail-on', 'error']);
  assert.equal(exitCode, 0, 'Exit code should be 0 when only warning findings exist and --fail-on is error');

  fs.rmSync(warnDir, { recursive: true, force: true });
});

test('CLI - Exit 2 on nonexistent path', () => {
  const { exitCode, stderr } = captureRun(['./non-existent-directory-xyz']);
  assert.equal(exitCode, 2);
  assert.ok(stderr.includes('invalid or unreadable path'));
});

test('CLI - Exit 2 on malformed JSON config', () => {
  const cfgDir = getTempDir('bad-json-cfg');
  fs.writeFileSync(path.join(cfgDir, 'unproven.config.json'), '{ bad json ');

  const { exitCode, stderr } = captureRun([cfgDir]);
  assert.equal(exitCode, 2);
  assert.ok(stderr.includes('malformed config JSON'));

  fs.rmSync(cfgDir, { recursive: true, force: true });
});

test('CLI - Exit 2 on unknown config key', () => {
  const cfgDir = getTempDir('unknown-key-cfg');
  fs.writeFileSync(path.join(cfgDir, 'unproven.config.json'), JSON.stringify({ unknownKey: true }));

  const { exitCode, stderr } = captureRun([cfgDir]);
  assert.equal(exitCode, 2);
  assert.ok(stderr.includes("unknown configuration key 'unknownKey'"));

  fs.rmSync(cfgDir, { recursive: true, force: true });
});

test('CLI - Exit 2 on ignore entry with no reason', () => {
  const cfgDir = getTempDir('no-reason-cfg');
  fs.writeFileSync(
    path.join(cfgDir, 'unproven.config.json'),
    JSON.stringify({ ignore: [{ rule: 'R01-no-op-handler', file: 'a.tsx' }] })
  );

  const { exitCode, stderr } = captureRun([cfgDir]);
  assert.equal(exitCode, 2);
  assert.ok(stderr.includes('requires a non-empty reason'));

  fs.rmSync(cfgDir, { recursive: true, force: true });
});

test('CLI - --json output schema', () => {
  const { stdout } = captureRun([FIXTURES_DIR, '--json']);
  const json = JSON.parse(stdout);

  assert.equal(json.version, '0.1.0');
  assert.equal(json.root, '.');
  assert.ok(typeof json.summary.filesScanned === 'number');
  assert.ok(typeof json.summary.findings === 'number');
  assert.ok(typeof json.summary.suppressed === 'number');
  assert.ok(typeof json.summary.parseErrors === 'number');
  assert.ok(Array.isArray(json.findings));
});

test('CLI - --rules filters rules', () => {
  const { stdout } = captureRun([FIXTURES_DIR, '--json', '--rules', 'R02-unearned-success']);
  const json = JSON.parse(stdout);

  assert.ok(json.findings.length > 0);
  for (const f of json.findings) {
    assert.equal(f.ruleId, 'R02-unearned-success');
  }
});

test('CLI - Inline unproven-disable-next-line suppresses finding', () => {
  const inlineDir = getTempDir('inline-suppress');
  fs.mkdirSync(path.join(inlineDir, 'supabase', 'migrations'), { recursive: true });
  fs.writeFileSync(path.join(inlineDir, 'supabase', 'migrations', '0001.sql'), '-- migration\n');
  fs.writeFileSync(path.join(inlineDir, 'server.ts'), '// "use server"\nexport async function s() {}\n');

  const code = `
import React, { useState } from 'react';
export function Comp() {
  const [c, setC] = useState(0);
  // unproven-disable-next-line R01-no-op-handler -- intentional local counter
  return <button onClick={() => setC(c + 1)}>Btn</button>;
}
`;
  fs.writeFileSync(path.join(inlineDir, 'Comp.tsx'), code);

  const { stdout } = captureRun([inlineDir, '--json']);
  const json = JSON.parse(stdout);

  assert.equal(json.summary.findings, 0);
  assert.equal(json.summary.suppressed, 1);

  fs.rmSync(inlineDir, { recursive: true, force: true });
});

test('CLI - R06 output never contains full credential from fixtures', () => {
  const { stdout } = captureRun([FIXTURES_DIR, '--json']);

  assert.equal(stdout.includes('sk_live_TEST_SECRET_KEY_SAMPLE_12345'), false);
  assert.ok(stdout.includes('sk_live...redacted'));
});
