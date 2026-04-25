import type { SupabaseClient } from '@supabase/supabase-js';
import type { SearchResult } from '../../shared/types.js';

export function logQuery(
  supabase: SupabaseClient,
  queryText: string,
  results: SearchResult[] | null,
  corpusMiss: boolean,
  apiKeyId: string,
  maxScore: number | null,
): void {
  // Fire-and-forget — don't block the response
  Promise.resolve(
    supabase
      .from('query_logs')
      .insert({ query_text: queryText, results, corpus_miss: corpusMiss, api_key_id: apiKeyId, max_score: maxScore }),
  )
    .then(({ error }) => {
      if (error) console.error('Failed to log query:', error.message);
    })
    .catch((err: unknown) => console.error('Query log insert rejected:', err));
}
