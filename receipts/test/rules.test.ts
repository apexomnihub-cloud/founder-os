import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { loadConfig } from '../src/config';
import { createScanContext } from '../src/project';
import { R01NoOpHandler } from '../src/rules/R01-no-op-handler';
import { R02UnearnedSuccess } from '../src/rules/R02-unearned-success';
import { R03FloatingMutation } from '../src/rules/R03-floating-mutation';
import { R04UiOnlyAuthorization } from '../src/rules/R04-ui-only-authorization';
import { R05UnprotectedTable } from '../src/rules/R05-unprotected-table';
import { R06ClientExposedSecret } from '../src/rules/R06-client-exposed-secret';

const FIXTURES_DIR = path.resolve(__dirname, '../../fixtures/sample-app');

function setupScan() {
  const config = loadConfig(undefined, FIXTURES_DIR);
  return createScanContext(FIXTURES_DIR, config).ctx;
}

test('R01-no-op-handler', async () => {
  const ctx = setupScan();
  const findings = R01NoOpHandler.check(ctx);

  const posFinding = findings.find(f => f.file.includes('R01/positive.tsx'));
  assert.ok(posFinding, 'R01 should fire on positive.tsx');
  assert.equal(posFinding.ruleId, 'R01-no-op-handler');
  assert.equal(posFinding.severity, 'error');
  assert.equal(posFinding.line, 10);

  const negFinding = findings.find(f => f.file.includes('R01/negative.tsx'));
  assert.equal(negFinding, undefined, 'R01 should NOT fire on negative.tsx');
});

test('R02-unearned-success', async () => {
  const ctx = setupScan();
  const findings = R02UnearnedSuccess.check(ctx);

  const posFinding = findings.find(f => f.file.includes('R02/positive.tsx'));
  assert.ok(posFinding, 'R02 should fire on positive.tsx');
  assert.equal(posFinding.ruleId, 'R02-unearned-success');
  assert.equal(posFinding.severity, 'error');
  assert.equal(posFinding.line, 6);

  const negFinding = findings.find(f => f.file.includes('R02/negative.tsx'));
  assert.equal(negFinding, undefined, 'R02 should NOT fire on negative.tsx');
});

test('R03-floating-mutation', async () => {
  const ctx = setupScan();
  const findings = R03FloatingMutation.check(ctx);

  const posFinding = findings.find(f => f.file.includes('R03/positive.ts'));
  assert.ok(posFinding, 'R03 should fire on positive.ts');
  assert.equal(posFinding.ruleId, 'R03-floating-mutation');
  assert.equal(posFinding.severity, 'error');
  assert.equal(posFinding.line, 4);

  const negFinding = findings.find(f => f.file.includes('R03/negative.ts'));
  assert.equal(negFinding, undefined, 'R03 should NOT fire on negative.ts');
});

test('R04-ui-only-authorization', async () => {
  const ctx = setupScan();
  const findings = R04UiOnlyAuthorization.check(ctx);

  const posFinding = findings.find(f => f.file.includes('R04/client.tsx') && f.message.includes('canEdit'));
  assert.ok(posFinding, 'R04 should fire on canEdit in client.tsx');
  assert.equal(posFinding.ruleId, 'R04-ui-only-authorization');
  assert.equal(posFinding.severity, 'error');

  const negFinding = findings.find(f => f.message.includes('isOpen'));
  assert.equal(negFinding, undefined, 'R04 should NOT fire on isOpen in negative.tsx');
});

test('R05-unprotected-table', async () => {
  const ctx = setupScan();
  const findings = R05UnprotectedTable.check(ctx);

  const posFindingA = findings.find(f => f.message.includes("'unprotected_table'"));
  assert.ok(posFindingA, 'R05 should fire error on unprotected_table');
  assert.equal(posFindingA.ruleId, 'R05-unprotected-table');
  assert.equal(posFindingA.severity, 'error');

  const posFindingB = findings.find(f => f.message.includes("'rls_only_table'"));
  assert.ok(posFindingB, 'R05 should fire warning on rls_only_table');
  assert.equal(posFindingB.ruleId, 'R05-unprotected-table');
  assert.equal(posFindingB.severity, 'warning');

  const negFinding = findings.find(f => f.message.includes("'protected_table'"));
  assert.equal(negFinding, undefined, 'R05 should NOT fire on protected_table');
});

test('R06-client-exposed-secret', async () => {
  const ctx = setupScan();
  const findings = R06ClientExposedSecret.check(ctx);

  const posFindingSecret = findings.find(f => f.message.includes('NEXT_PUBLIC_STRIPE_SECRET_KEY'));
  assert.ok(posFindingSecret, 'R06 should fire on NEXT_PUBLIC_STRIPE_SECRET_KEY');
  assert.equal(posFindingSecret.ruleId, 'R06-client-exposed-secret');
  assert.equal(posFindingSecret.severity, 'error');

  const posFindingLiteral = findings.find(f => f.message.includes('Stripe secret key appears as a literal'));
  assert.ok(posFindingLiteral, 'R06 should fire on sk_live literal');
  assert.equal(posFindingLiteral.ruleId, 'R06-client-exposed-secret');

  const negFinding = findings.find(f => f.file.includes('R06/negative.example.ts'));
  assert.equal(negFinding, undefined, 'R06 should NOT fire on negative.example.ts');
});
