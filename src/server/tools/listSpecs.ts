import { createClient } from "@supabase/supabase-js";

export interface SpecSummary {
  spec_id: string;
  title: string;
  release: string;
  chunk_count: number;
  last_ingested_at: string; // ISO 8601
}

/**
 * List all 3GPP specifications currently indexed in the corpus.
 *
 * Uses a CTE to derive the spec title from section '1' (or the first
 * available section if '1' doesn't exist), and aggregates chunk counts
 * and last ingestion timestamps.
 */
export async function listSpecs(
  supabase: ReturnType<typeof createClient>
): Promise<SpecSummary[]> {
  // The CTE is executed as a raw SQL query via Supabase's rpc or
  // via the REST API. We use a stored function for this.
  const { data, error } = await supabase.rpc("list_specs");

  if (error) {
    throw new Error(`list_specs query failed: ${error.message}`);
  }

  return (data as SpecSummary[]) ?? [];
}
