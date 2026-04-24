import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { normalizeSpecId } from "../../ingest/pipeline.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ClauseResult {
  verbatim_text: string;
  citation: string;
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  score: number;
}

export interface FindSpecClauseSuccess {
  results: ClauseResult[];
  _warn?: string;
  _debug?: {
    corpus_miss: boolean;
    max_score: number;
    suggestion: string;
  };
}

export interface FindSpecClauseError {
  error: string;
  code: "EMBEDDING_FAILURE" | "NO_RESULTS" | "DB_ERROR";
}

// ---------------------------------------------------------------------------
// Hybrid score fusion
// ---------------------------------------------------------------------------

interface RawRow {
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  verbatim_text: string;
  vector_score: number;
  kw_score: number;
}

/**
 * Fuse vector and keyword scores into a single hybrid score.
 * Both scores are normalized to [0,1] via min-max over the candidate set.
 * final_score = 0.7 * vector_score + 0.3 * kw_score
 *
 * Division-by-zero guard: if all scores are equal (including all-zero),
 * the normalized score is set to 0 for all rows (fall back to the other signal).
 */
export function hybridFuse(rows: RawRow[]): (RawRow & { final_score: number })[] {
  if (rows.length === 0) return [];

  const vectorScores = rows.map((r) => r.vector_score);
  const kwScores = rows.map((r) => r.kw_score);

  const minV = Math.min(...vectorScores);
  const maxV = Math.max(...vectorScores);
  const minK = Math.min(...kwScores);
  const maxK = Math.max(...kwScores);

  const rangeV = maxV - minV;
  const rangeK = maxK - minK;

  return rows.map((row) => {
    const normV = rangeV === 0 ? 0 : (row.vector_score - minV) / rangeV;
    const normK = rangeK === 0 ? 0 : (row.kw_score - minK) / rangeK;
    const final_score = 0.7 * normV + 0.3 * normK;
    return { ...row, final_score };
  });
}

// ---------------------------------------------------------------------------
// Query embedding
// ---------------------------------------------------------------------------

/**
 * Embed a query string using OpenAI text-embedding-3-small.
 * Throws with code EMBEDDING_FAILURE on OpenAI errors.
 */
export async function embedQuery(
  openai: OpenAI,
  query: string
): Promise<number[]> {
  try {
    const response = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: query,
    });
    return response.data[0].embedding;
  } catch (err) {
    const error = new Error(
      "OpenAI embedding service unavailable. Your query was not processed. " +
        "Try again in 30 seconds. You can use list_specs() to browse available specs manually while waiting."
    ) as Error & { code: string };
    error.code = "EMBEDDING_FAILURE";
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Query logging
// ---------------------------------------------------------------------------

/**
 * Log a query to query_logs. corpus_miss=true when top vector cosine < 0.75.
 */
export async function logQuery(
  supabase: ReturnType<typeof createClient>,
  queryText: string,
  results: ClauseResult[],
  topVectorScore: number,
  apiKeyId: string | null
): Promise<void> {
  const corpusMiss = topVectorScore < 0.75;
  await supabase.from("query_logs").insert({
    query_text: queryText,
    results: results,
    corpus_miss: corpusMiss,
    api_key_id: apiKeyId,
  });
}

// ---------------------------------------------------------------------------
// Main tool handler
// ---------------------------------------------------------------------------

export async function findSpecClause(
  query: string,
  topK: number,
  supabase: ReturnType<typeof createClient>,
  openai: OpenAI,
  apiKeyId: string | null
): Promise<FindSpecClauseSuccess | FindSpecClauseError> {
  // Guard: top_k must be a positive integer
  if (!Number.isInteger(topK) || topK < 1) {
    topK = 3; // fall back to default rather than crashing
  }

  // Guard: empty query
  if (!query || !query.trim()) {
    return {
      error:
        "Query must not be empty. Provide a natural-language question or spec citation.",
      code: "NO_RESULTS",
    };
  }

  // Normalize any spec ID references in the query
  const normalizedQuery = query.replace(
    /(?:TS\s*)?(\d{2,3}\.\d{3})/gi,
    (match) => normalizeSpecId(match)
  );

  // Terse-query guard
  const wordCount = normalizedQuery.trim().split(/\s+/).length;
  const isTerse = wordCount < 5 || normalizedQuery.length < 30;

  // Embed the query
  let queryEmbedding: number[];
  try {
    queryEmbedding = await embedQuery(openai, normalizedQuery);
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    if (e.code === "EMBEDDING_FAILURE") {
      return {
        error: e.message ?? "OpenAI embedding service unavailable.",
        code: "EMBEDDING_FAILURE",
      };
    }
    return {
      error:
        "OpenAI embedding service unavailable. Your query was not processed. " +
        "Try again in 30 seconds. You can use list_specs() to browse available specs manually while waiting.",
      code: "EMBEDDING_FAILURE",
    };
  }

  // Fetch candidates via hybrid search (vector + keyword)
  // We fetch top_k * 3 candidates to have enough for re-ranking
  const candidateCount = topK * 3;

  let rows: RawRow[];
  let topRawVectorScore = 0;

  try {
    // Vector search via pgvector
    const { data: vectorData, error: vectorError } = await supabase.rpc(
      "hybrid_search",
      {
        query_embedding: JSON.stringify(queryEmbedding),
        query_text: normalizedQuery,
        match_count: candidateCount,
      }
    );

    if (vectorError) {
      return {
        error:
          "Database query failed (transient error). Your query was not completed. " +
          "Try again. If this error repeats, contact @jan on Slack.",
        code: "DB_ERROR",
      };
    }

    rows = (vectorData as RawRow[]) ?? [];
    if (rows.length > 0) {
      topRawVectorScore = rows[0].vector_score;
    }
  } catch {
    return {
      error:
        "Database query failed (transient error). Your query was not completed. " +
        "Try again. If this error repeats, contact @jan on Slack.",
      code: "DB_ERROR",
    };
  }

  if (rows.length === 0) {
    // Log the miss
    await logQuery(supabase, query, [], 0, apiKeyId).catch(() => {});
    return {
      error:
        "No matching clauses found for your query. The corpus may not cover this topic yet. " +
        "Run list_specs() to see what's indexed, or check CORPUS.md to request a spec addition.",
      code: "NO_RESULTS",
    };
  }

  // Fuse scores and take top_k
  const fused = hybridFuse(rows)
    .sort((a, b) => b.final_score - a.final_score)
    .slice(0, topK);

  const results: ClauseResult[] = fused.map((row) => ({
    verbatim_text: row.verbatim_text,
    citation: `${row.spec_id} §${row.section_number} (Rel-${row.release})`,
    spec_id: row.spec_id,
    release: row.release,
    section_number: row.section_number,
    section_title: row.section_title,
    page_start: row.page_start,
    score: row.final_score,
  }));

  // Log the query
  await logQuery(supabase, query, results, topRawVectorScore, apiKeyId).catch(
    () => {}
  );

  const response: FindSpecClauseSuccess = { results };

  // Terse-query warning
  if (isTerse) {
    response._warn =
      "Query is short — include protocol name and action context for better results. " +
      "Example: 'GTPv2-C S-GW Delete Session Request missing TEID handling' rather than 'missing TEID'.";
  }

  // Corpus miss debug hint
  if (topRawVectorScore < 0.75) {
    response._debug = {
      corpus_miss: true,
      max_score: topRawVectorScore,
      suggestion:
        "Results are low-confidence. Try list_specs() to check corpus coverage, " +
        "then rephrase the query or request corpus expansion.",
    };
  }

  return response;
}
