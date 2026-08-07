#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const distCli = path.join(__dirname, '..', 'dist', 'src', 'cli.js');
const altDistCli = path.join(__dirname, '..', 'dist', 'cli.js');

const target = fs.existsSync(distCli)
  ? distCli
  : fs.existsSync(altDistCli)
    ? altDistCli
    : null;

if (target === null) {
  console.error('receipts: dist/src/cli.js not found. Please run "npm run build" first.');
  process.exit(2);
}

// Invoke runCli explicitly. Requiring the module is not enough: cli.js self-executes
// only under `require.main === module`, which is false when loaded through this wrapper.
const { runCli } = require(target);

if (typeof runCli !== 'function') {
  console.error('receipts: build is missing the runCli export. Please run "npm run build" again.');
  process.exit(2);
}

try {
  process.exit(runCli(process.argv));
} catch (err: any) {
  console.error(`receipts: ${(err && err.message) || err}`);
  process.exit(2);
}
