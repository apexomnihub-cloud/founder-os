import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Config, Severity } from './types';

export const DEFAULT_CONFIG: Config = {
  include: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
  exclude: ['node_modules', 'dist', 'build', '.next', 'out', 'coverage', '.git'],
  serverPatterns: ['**/api/**', '**/*.server.*', '**/route.ts', '**/actions.ts', '**/supabase/functions/**', '**/server/**'],
  migrationPatterns: ['**/supabase/migrations/*.sql', '**/migrations/*.sql'],
  publicEnvAllowlist: ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_URL'],
  rules: {},
  ignore: []
};

const KNOWN_CONFIG_KEYS = new Set([
  'include',
  'exclude',
  'serverPatterns',
  'migrationPatterns',
  'publicEnvAllowlist',
  'rules',
  'ignore'
]);

const VALID_SEVERITIES = new Set<string>(['error', 'warning', 'info', 'off']);

export function loadConfig(configPath?: string, rootDir: string = process.cwd()): Config {
  const targetPath = configPath
    ? path.resolve(rootDir, configPath)
    : path.resolve(rootDir, 'unproven.config.json');

  const fileExists = fs.existsSync(targetPath);

  if (configPath && !fileExists) {
    throw new Error(`config file not found '${configPath}'`);
  }

  if (!fileExists) {
    return { ...DEFAULT_CONFIG };
  }

  let content: string;
  try {
    content = fs.readFileSync(targetPath, 'utf-8');
  } catch (err: any) {
    throw new Error(`unreadable config file '${targetPath}': ${err.message}`);
  }

  // Strip single-line and multi-line comments for JSONC support
  const cleanedContent = content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '');

  let raw: any;
  try {
    raw = JSON.parse(cleanedContent);
  } catch {
    throw new Error(`malformed config JSON in '${targetPath}'`);
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`malformed config JSON in '${targetPath}'`);
  }

  // Check unknown keys
  for (const key of Object.keys(raw)) {
    if (!KNOWN_CONFIG_KEYS.has(key)) {
      throw new Error(`unknown configuration key '${key}'`);
    }
  }

  // Validate ignore array
  if (raw.ignore !== undefined) {
    if (!Array.isArray(raw.ignore)) {
      throw new Error(`config field 'ignore' must be an array`);
    }
    for (const item of raw.ignore) {
      if (typeof item !== 'object' || item === null) {
        throw new Error(`invalid ignore entry in config`);
      }
      const rule = item.rule || 'unknown';
      const file = item.file || 'unknown';
      const reason = item.reason;
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        throw new Error(`ignore entry for rule '${rule}' in file '${file}' requires a non-empty reason`);
      }
    }
  }

  // Validate rules object
  if (raw.rules !== undefined) {
    if (typeof raw.rules !== 'object' || raw.rules === null || Array.isArray(raw.rules)) {
      throw new Error(`config field 'rules' must be an object`);
    }
    for (const [ruleId, severity] of Object.entries(raw.rules)) {
      if (typeof severity !== 'string' || !VALID_SEVERITIES.has(severity)) {
        throw new Error(`invalid severity '${severity}' for rule '${ruleId}' in config`);
      }
    }
  }

  return {
    include: Array.isArray(raw.include) ? raw.include : DEFAULT_CONFIG.include,
    exclude: Array.isArray(raw.exclude) ? raw.exclude : DEFAULT_CONFIG.exclude,
    serverPatterns: Array.isArray(raw.serverPatterns) ? raw.serverPatterns : DEFAULT_CONFIG.serverPatterns,
    migrationPatterns: Array.isArray(raw.migrationPatterns) ? raw.migrationPatterns : DEFAULT_CONFIG.migrationPatterns,
    publicEnvAllowlist: Array.isArray(raw.publicEnvAllowlist) ? raw.publicEnvAllowlist : DEFAULT_CONFIG.publicEnvAllowlist,
    rules: raw.rules ? { ...raw.rules } : { ...DEFAULT_CONFIG.rules },
    ignore: Array.isArray(raw.ignore) ? raw.ignore : [...DEFAULT_CONFIG.ignore]
  };
}
