import type { ScanResult } from '../types';

export function formatJsonReport(result: ScanResult): string {
  return JSON.stringify(result, null, 2) + '\n';
}
