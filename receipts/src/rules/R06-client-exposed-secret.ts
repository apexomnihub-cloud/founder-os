import * as ts from 'typescript';
import type { Finding, Rule, ScanContext } from '../types';
import { CLIENT_ENV_PREFIXES } from './index';

const SECRET_NAME_PATTERN = /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|CREDENTIAL|_SK$|WEBHOOK_SECRET|SIGNING)/i;
const SKIP_FILE_PATTERN = /(\.test\.|\.spec\.|__mocks__|fixtures?\/|\.example$|\.sample$)/;
const SKIP_LINE_PATTERN = /(example|placeholder|your-key-here|x{3,}|dummy)/i;

interface SecretPatternDef {
  provider: string;
  regex?: RegExp;
  isJwt?: boolean;
}

const LITERAL_PATTERNS: SecretPatternDef[] = [
  { provider: 'Stripe secret', regex: /\bsk_live_[A-Za-z0-9_]{16,}/ },
  { provider: 'Stripe restricted', regex: /\brk_live_[A-Za-z0-9_]{16,}/ },
  { provider: 'GitHub personal token', regex: /\bghp_[A-Za-z0-9_]{30,}/ },
  { provider: 'GitHub fine-grained', regex: /\bgithub_pat_[A-Za-z0-9_]{50,}/ },
  { provider: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}/ },
  { provider: 'Google API key', regex: /\bAIza[0-9A-Za-z_\-]{35}/ },
  { provider: 'Slack token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}/ },
  { provider: 'OpenAI-style', regex: /\bsk-[A-Za-z0-9_]{25,}/ },
  { provider: 'Supabase service', isJwt: true }
];

export const R06ClientExposedSecret: Rule = {
  id: 'R06-client-exposed-secret',
  defaultSeverity: 'error',
  title: 'Secret reachable from the browser bundle',

  check(ctx: ScanContext): Finding[] {
    const findings: Finding[] = [];
    const allowlist = new Set(ctx.config.publicEnvAllowlist || []);

    for (const sfc of ctx.files) {
      if (!sfc.sourceFile) continue;

      const sourceFile = sfc.sourceFile;
      const isSkipFile = SKIP_FILE_PATTERN.test(sfc.filePath);

      function visit(node: ts.Node) {
        // Check A — environment variables
        if (ts.isPropertyAccessExpression(node)) {
          const envVarName = getEnvVarAccessName(node);
          if (envVarName) {
            const hasClientPrefix = CLIENT_ENV_PREFIXES.some(p => envVarName.startsWith(p));

            let isExposedSecret = false;
            if (hasClientPrefix) {
              const prefix = CLIENT_ENV_PREFIXES.find(p => envVarName.startsWith(p))!;
              const remainder = envVarName.slice(prefix.length);
              if (SECRET_NAME_PATTERN.test(remainder) && !allowlist.has(envVarName)) {
                isExposedSecret = true;
              }
            } else if (sfc.fileClass === 'client') {
              if (SECRET_NAME_PATTERN.test(envVarName) && !allowlist.has(envVarName)) {
                isExposedSecret = true;
              }
            }

            if (isExposedSecret) {
              const startPos = node.getStart(sourceFile);
              const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);
              const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

              if (!SKIP_LINE_PATTERN.test(lineStr)) {
                findings.push({
                  ruleId: 'R06-client-exposed-secret',
                  severity: 'error',
                  file: sfc.filePath,
                  line: line + 1,
                  column: character + 1,
                  message: `'${envVarName}' is exposed to the browser and its name indicates a secret`,
                  evidence: redactCredentials(lineStr),
                  why: 'Anything in a client bundle is readable by any visitor. Treat this key as compromised and rotate it',
                  confidence: 'high'
                });
              }
            }
          }
        }

        // Check B — literal key shapes
        if (!isSkipFile && ts.isStringLiteral(node)) {
          const text = node.text;

          for (const def of LITERAL_PATTERNS) {
            let matchedValue: string | null = null;

            if (def.regex) {
              const match = def.regex.exec(text);
              if (match) {
                matchedValue = match[0];
              }
            } else if (def.isJwt) {
              if (isSupabaseServiceRoleJwt(text)) {
                matchedValue = text;
              }
            }

            if (matchedValue) {
              const startPos = node.getStart(sourceFile);
              const { line, character } = sourceFile.getLineAndCharacterOfPosition(startPos);
              const lineStr = sfc.lines[line] ? sfc.lines[line].trim().slice(0, 120) : '';

              if (!SKIP_LINE_PATTERN.test(lineStr)) {
                const redactedLine = redactMatchedValue(lineStr, matchedValue);

                findings.push({
                  ruleId: 'R06-client-exposed-secret',
                  severity: 'error',
                  file: sfc.filePath,
                  line: line + 1,
                  column: character + 1,
                  message: `${def.provider} key appears as a literal in source`,
                  evidence: redactedLine,
                  why: 'Anything in a client bundle is readable by any visitor. Treat this key as compromised and rotate it',
                  confidence: 'high'
                });
                break;
              }
            }
          }
        }

        ts.forEachChild(node, visit);
      }

      visit(sourceFile);
    }

    return findings;
  }
};

function getEnvVarAccessName(node: ts.PropertyAccessExpression): string | null {
  const exprText = node.expression.getText();
  if (exprText === 'process.env' || exprText === 'import.meta.env') {
    return node.name.text;
  }
  return null;
}

function isSupabaseServiceRoleJwt(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf-8');
    const payload = JSON.parse(payloadJson);
    return payload && payload.role === 'service_role';
  } catch {
    return false;
  }
}

function redactMatchedValue(line: string, fullVal: string): string {
  const redacted = fullVal.slice(0, 7) + '...redacted';
  return line.replace(fullVal, redacted);
}

function redactCredentials(line: string): string {
  let result = line;
  for (const def of LITERAL_PATTERNS) {
    if (def.regex) {
      result = result.replace(def.regex, m => m.slice(0, 7) + '...redacted');
    }
  }
  return result;
}
