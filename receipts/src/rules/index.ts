import type { Rule } from '../types';
import { R01NoOpHandler } from './R01-no-op-handler';
import { R02UnearnedSuccess } from './R02-unearned-success';
import { R03FloatingMutation } from './R03-floating-mutation';
import { R04UiOnlyAuthorization } from './R04-ui-only-authorization';
import { R05UnprotectedTable } from './R05-unprotected-table';
import { R06ClientExposedSecret } from './R06-client-exposed-secret';

export const SIDE_EFFECT_CALLEES = ['fetch', 'axios', '$fetch', 'ky', 'got'];
export const SUPABASE_WRITES = ['insert', 'update', 'upsert', 'delete', 'rpc'];
export const SUPABASE_READS = ['select'];
export const SUCCESS_SIGNALS = [
  'toast.success',
  'toast',
  'notify.success',
  'notification.success',
  'enqueueSnackbar',
  'message.success',
  'alert',
  'Swal.fire',
  'sonner.success'
];
export const CLIENT_ENV_PREFIXES = ['NEXT_PUBLIC_', 'VITE_', 'REACT_APP_', 'EXPO_PUBLIC_', 'PUBLIC_'];

export const ALL_RULES: Rule[] = [
  R01NoOpHandler,
  R02UnearnedSuccess,
  R03FloatingMutation,
  R04UiOnlyAuthorization,
  R05UnprotectedTable,
  R06ClientExposedSecret
];

export function getRuleById(id: string): Rule | undefined {
  // Support both full ID e.g. R01-no-op-handler and short ID e.g. R01
  return ALL_RULES.find(r => r.id === id || r.id.startsWith(id + '-'));
}
