import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadConfig } from './config';
import { createScanContext } from './project';
import { ALL_RULES, getRuleById } from './rules';
import { formatJsonReport } from './report/json';
import { formatTextReport } from './report/text';
import type { Finding, Rule, ScanResult, Severity } from './types';

const SEVERITY_LEVELS: Record<Severity, number> = {
  info: 1,
  warning: 2,
  error: 3
};

export function runCli(argv: string[]): number {
  let isJson = false;
  let noColor = false;
  let outputPath: string | undefined;
  let configPath: string | undefined;
  let rulesFilter: string[] | undefined;
  let minSeverity: Severity = 'info';
  let failOn: Severity = 'error';
  let targetPath: string | undefined;

  // Hand-rolled argument parsing
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      printHelp();
      return 0;
    }
    if (arg === '--version' || arg === '-v') {
      console.log('unproven v0.1.0');
      return 0;
    }
    if (arg === '--json') {
      isJson = true;
      continue;
    }
    if (arg === '--no-color') {
      noColor = true;
      continue;
    }

    if (arg === '--output') {
      if (i + 1 >= args.length || args[i + 1].startsWith('-')) {
        console.error('unproven: --output requires a file path');
        return 2;
      }
      outputPath = args[++i];
      continue;
    }
    if (arg.startsWith('--output=')) {
      outputPath = arg.slice('--output='.length);
      if (!outputPath) {
        console.error('unproven: --output requires a file path');
        return 2;
      }
      continue;
    }

    if (arg === '--config') {
      if (i + 1 >= args.length || args[i + 1].startsWith('-')) {
        console.error('unproven: --config requires a file path');
        return 2;
      }
      configPath = args[++i];
      continue;
    }
    if (arg.startsWith('--config=')) {
      configPath = arg.slice('--config='.length);
      if (!configPath) {
        console.error('unproven: --config requires a file path');
        return 2;
      }
      continue;
    }

    if (arg === '--rules') {
      if (i + 1 >= args.length || args[i + 1].startsWith('-')) {
        console.error('unproven: --rules requires a rule ID list');
        return 2;
      }
      rulesFilter = args[++i].split(',').map(s => s.trim()).filter(Boolean);
      continue;
    }
    if (arg.startsWith('--rules=')) {
      rulesFilter = arg.slice('--rules='.length).split(',').map(s => s.trim()).filter(Boolean);
      continue;
    }

    if (arg === '--min-severity') {
      if (i + 1 >= args.length) {
        console.error('unproven: --min-severity requires a level');
        return 2;
      }
      const val = args[++i] as Severity;
      if (!SEVERITY_LEVELS[val]) {
        console.error(`unproven: invalid --min-severity '${val}'`);
        return 2;
      }
      minSeverity = val;
      continue;
    }
    if (arg.startsWith('--min-severity=')) {
      const val = arg.slice('--min-severity='.length) as Severity;
      if (!SEVERITY_LEVELS[val]) {
        console.error(`unproven: invalid --min-severity '${val}'`);
        return 2;
      }
      minSeverity = val;
      continue;
    }

    if (arg === '--fail-on') {
      if (i + 1 >= args.length) {
        console.error('unproven: --fail-on requires a level');
        return 2;
      }
      const val = args[++i] as Severity;
      if (!SEVERITY_LEVELS[val]) {
        console.error(`unproven: invalid --fail-on '${val}'`);
        return 2;
      }
      failOn = val;
      continue;
    }
    if (arg.startsWith('--fail-on=')) {
      const val = arg.slice('--fail-on='.length) as Severity;
      if (!SEVERITY_LEVELS[val]) {
        console.error(`unproven: invalid --fail-on '${val}'`);
        return 2;
      }
      failOn = val;
      continue;
    }

    if (arg.startsWith('-')) {
      console.error(`unproven: unknown option '${arg}'`);
      return 2;
    }

    if (!targetPath) {
      targetPath = arg;
    } else {
      console.error(`unproven: unexpected argument '${arg}'`);
      return 2;
    }
  }

  const scanRoot = path.resolve(targetPath || process.cwd());

  if (!fs.existsSync(scanRoot) || !fs.statSync(scanRoot).isDirectory()) {
    console.error(`unproven: invalid or unreadable path '${scanRoot}'`);
    return 2;
  }

  // Load config
  let config;
  try {
    config = loadConfig(configPath, scanRoot);
  } catch (err: any) {
    console.error(`unproven: ${err.message}`);
    return 2;
  }

  // Determine active rules
  let rulesToRun: Rule[] = ALL_RULES;

  if (rulesFilter && rulesFilter.length > 0) {
    const selected: Rule[] = [];
    for (const rId of rulesFilter) {
      const rule = getRuleById(rId);
      if (rule) {
        selected.push(rule);
      } else {
        console.error(`unproven: unknown rule '${rId}'`);
        return 2;
      }
    }
    rulesToRun = selected;
  }

  // Filter out rules turned off in config
  rulesToRun = rulesToRun.filter(r => config.rules[r.id] !== 'off');

  // Build scan context
  const { ctx, parseErrors } = createScanContext(scanRoot, config);

  // Execute rules
  const rawFindings: Finding[] = [...parseErrors];

  for (const rule of rulesToRun) {
    const ruleFindings = rule.check(ctx);

    // Apply config severity override if specified
    const overrideSev = config.rules[rule.id];
    for (const f of ruleFindings) {
      if (overrideSev && overrideSev !== 'off') {
        f.severity = overrideSev;
      }
      rawFindings.push(f);
    }
  }

  // Handle suppressions (config ignore + inline comments)
  let suppressedCount = 0;
  const activeFindings: Finding[] = [];

  for (const f of rawFindings) {
    // 1. Check config ignore
    const isIgnored = config.ignore.some(
      ig => (ig.rule === f.ruleId || f.ruleId.startsWith(ig.rule + '-')) && ig.file === f.file
    );

    if (isIgnored) {
      suppressedCount++;
      continue;
    }

    // 2. Check inline suppression comment
    const sfc = ctx.getFile(f.file);
    if (sfc && f.line > 1) {
      const prevLineIndex = f.line - 2;
      const prevLine = sfc.lines[prevLineIndex] || '';

      const match = /\/\/\s*unproven-disable-next-line\s+([\w-]+)\s+--\s+\S+/.exec(prevLine);
      if (match) {
        const suppressedRule = match[1];
        if (suppressedRule === f.ruleId || f.ruleId.startsWith(suppressedRule + '-')) {
          suppressedCount++;
          continue;
        }
      }
    }

    // 3. Filter by min-severity
    if (SEVERITY_LEVELS[f.severity] >= SEVERITY_LEVELS[minSeverity]) {
      activeFindings.push(f);
    }
  }

  // Sort findings deterministically: file, then line, then ruleId
  activeFindings.sort((a, b) => {
    const fileCmp = a.file.localeCompare(b.file);
    if (fileCmp !== 0) return fileCmp;
    if (a.line !== b.line) return a.line - b.line;
    return a.ruleId.localeCompare(b.ruleId);
  });

  // Calculate summary
  const bySeverity = { error: 0, warning: 0, info: 0 };
  for (const f of activeFindings) {
    bySeverity[f.severity]++;
  }

  const result: ScanResult = {
    version: '0.1.0',
    root: '.',
    summary: {
      filesScanned: ctx.files.length,
      findings: activeFindings.length,
      suppressed: suppressedCount,
      parseErrors: parseErrors.length,
      bySeverity
    },
    findings: activeFindings
  };

  // Render report
  const useColor = !noColor && !process.env.NO_COLOR && process.stdout.isTTY === true;
  const outputText = isJson ? formatJsonReport(result) : formatTextReport(result, useColor);

  if (outputPath) {
    try {
      fs.writeFileSync(path.resolve(process.cwd(), outputPath), outputText, 'utf-8');
    } catch (err: any) {
      console.error(`unproven: failed to write output file '${outputPath}': ${err.message}`);
      return 2;
    }
  } else {
    process.stdout.write(outputText);
  }

  // Determine exit code
  const failOnLevel = SEVERITY_LEVELS[failOn];
  const hasFailure = activeFindings.some(f => SEVERITY_LEVELS[f.severity] >= failOnLevel);

  return hasFailure ? 1 : 0;
}

function printHelp() {
  console.log(`unproven v0.1.0  ·  Your app says it worked. Prove it.

Usage:
  unproven [path] [options]

Arguments:
  path                    Directory to scan. Default: cwd

Options:
  --json                  Emit JSON to stdout instead of the text report
  --output <file>         Write the report to a file instead of stdout
  --config <file>         Config path. Default: <path>/unproven.config.json
  --rules <ids>           Comma-separated rule IDs to run. Default: all
  --min-severity <level>  error | warning | info. Default: info
  --fail-on <level>       Exit 1 if any finding at or above this level. Default: error
  --no-color              Disable ANSI colour. Also honours NO_COLOR env var
  --version               Show version number
  --help                  Show help text
`);
}

// Entrypoint runner if executed directly
if (require.main === module) {
  try {
    const exitCode = runCli(process.argv);
    process.exit(exitCode);
  } catch (err: any) {
    console.error(`unproven: ${err.message || err}`);
    process.exit(2);
  }
}
