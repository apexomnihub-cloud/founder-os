import { supabase } from '../db';

export async function submitOrderCorrect() {
  await supabase.from('orders').insert({ id: 123 });
}

export function fireAndForget() {
  // fire-and-forget
  fetch('/api/metrics');
}

export function voidFetch() {
  void fetch('/api/log');
}
