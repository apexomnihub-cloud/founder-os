import { supabase } from '../db';

export async function getUnprotectedData() {
  await supabase.from('unprotected_table').select('*');
  await supabase.from('rls_only_table').select('*');
  await supabase.from('protected_table').select('*');
}
