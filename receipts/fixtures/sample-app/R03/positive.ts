import { supabase } from '../db';

export function submitOrder() {
  supabase.from('orders').insert({ id: 123 });
}
