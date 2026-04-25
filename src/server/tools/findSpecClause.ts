import OpenAI from 'openai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FindSpecClauseResponse, HybridResult, SearchResult, ToolError } from '../../shared/types.js';
import { normalizeSpecId } from '../../shared/normalize.js';

const ERROR_MESSAGES: Record<ToolError['code'], string> = {
  EMBEDDING_FAILURE:
    'OpenAI embedding service unavailable. Your query was not processed. Try again in 30 seconds. You can use list_specs() to browse available specs manually while waiting.',
  NO_RESULTS:
    'No matching clauses found for your query. The corpus may not cover this topic yet. Run list_specs() to see what\'s indexed, or check CORPUS.md to request a spec addition.',
  DB_ERROR:
    'Database query failed (transient error). Your query was not completed. Try again. If this error repeats, contact @jan on Slack.',
  // NOT_FOUND is used by getSpecSection; included here to keep Record exhaustive
  NOT_FOUND:
    'Section not found. Try find_spec_clause() for semantic search or list_specs() to verify coverage.',
};

export function hybridFuse(results: HybridResult[]): HybridResult[] {
  if (results.length === 0) return [];

  const minVec = Math.min(...results.map((r) => r.vector_score));
  const maxVec = Math.max(...results.map((r) => r.vector_score));
  const minKw = Math.min(...results.map((r) => r.kw_score));
  const maxKw = Math.max(...results.map((r) => r.kw_score));

  const rangeVec = maxVec - minVec;
  const rangeKw = maxKw - minKw;

  for (const r of results) {
    const normVec = (r.vector_score - minVec) / Math.max(rangeVec, 0.01);
    const normKw = (r.kw_score - minKw) / Math.max(rangeKw, 0.01);
    r.final_score = 0.7 * normVec + 0.3 * normKw;
  }

  return results.sort((a, b) => (b.final_score ?? 0) - (a.final_score ?? 0));
}

export async function findSpecClause(
  query: string,
  topK: number,
  supabase: SupabaseClient,
  openaiApiKey: string,
  options?: { release?: string; spec_id?: string },
): Promise<FindSpecClauseResponse | ToolError> {
  if (!query.trim()) {
    return { error: ERROR_MESSAGES.NO_RESULTS, code: 'NO_RESULTS' };
  }
  if (topK <= 0) topK = 3;

  // Embed query
  let embedding: number[];
  try {
    const client = new OpenAI({ apiKey: openaiApiKey });
    const res = await client.embeddings.create({
      model: 'text-embedding-3-small',
      input: query,
    });
    embedding = res.data[0].embedding;
  } catch {
    return { error: ERROR_MESSAGES.EMBEDDING_FAILURE, code: 'EMBEDDING_FAILURE' };
  }

  // Query DB
  const { data, error } = await supabase.rpc('match_chunks', {
    query_embedding: embedding,
    query_text: query,
    match_count: topK * 3,
    filter_spec_id: options?.spec_id ? normalizeSpecId(options.spec_id) : null,
    filter_release: options?.release ?? null,
  });

  if (error || !data) {
    return { error: ERROR_MESSAGES.DB_ERROR, code: 'DB_ERROR' };
  }

  const candidates = data as HybridResult[];
  if (candidates.length === 0) {
    return { error: ERROR_MESSAGES.NO_RESULTS, code: 'NO_RESULTS' };
  }

  // Hybrid fusion scoring
  const fused = hybridFuse(candidates).slice(0, topK);

  const results: SearchResult[] = fused.map((r) => ({
    verbatim_text: r.verbatim_text,
    citation: `${r.spec_id} §${r.section_number} (Rel-${r.release})`,
    spec_id: r.spec_id,
    release: r.release,
    section_number: r.section_number,
    section_title: r.section_title,
    page_start: r.page_start,
    score: r.final_score ?? 0,
  }));

  const maxVecScore = Math.max(...fused.map((r) => r.vector_score));
  const corpusMiss = maxVecScore < 0.75;

  const response: FindSpecClauseResponse = {
    results,
    corpus_miss: corpusMiss,
    max_score: maxVecScore,
  };

  // Terse-query guard
  const wordCount = query.trim().split(/\s+/).length;
  if (wordCount < 5 || query.length < 30) {
    response._warn =
      "Query is short — include protocol name and action context for better results. Example: 'GTPv2-C S-GW Delete Session Request missing TEID handling' rather than 'missing TEID'.";
  }

  // D-09: suggestion only on corpus miss
  if (corpusMiss) {
    response.suggestion = 'Results are low-confidence. Try list_specs() to check corpus coverage, then rephrase the query or request corpus expansion.';
  }

  return response;
}
