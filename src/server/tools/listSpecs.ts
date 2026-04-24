import type { SupabaseClient } from '@supabase/supabase-js';
import type { SpecSummary } from '../../shared/types.js';

export async function listSpecs(supabase: SupabaseClient): Promise<SpecSummary[]> {
  const { data, error } = await supabase.rpc('list_specs');
  if (error || !data) {
    if (error) console.error('list_specs RPC failed:', error.message);
    return [];
  }
  return (data as SpecSummary[]).sort((a, b) => a.spec_id.localeCompare(b.spec_id));
}
