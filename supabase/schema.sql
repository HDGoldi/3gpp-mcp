-- 3gpp-mcp Supabase schema
-- Run this against a new Supabase project after enabling the pgvector extension.
--
-- Prerequisites:
--   1. Enable pgvector: Dashboard → Database → Extensions → vector
--   2. Run this file via the SQL editor or psql

-- ---------------------------------------------------------------------------
-- spec_chunks
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS spec_chunks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id        text NOT NULL,          -- e.g. "TS29274"
  release        text NOT NULL,          -- e.g. "19.4.0"
  section_number text NOT NULL,          -- e.g. "7.2.3"
  section_title  text,
  page_start     int,
  verbatim_text  text NOT NULL,
  embedding      vector(1536),
  tsvector       tsvector GENERATED ALWAYS AS (to_tsvector('english', verbatim_text)) STORED,
  updated_at     timestamptz DEFAULT now(),
  UNIQUE (spec_id, release, section_number)
);

-- HNSW index for fast approximate nearest-neighbor vector search
CREATE INDEX IF NOT EXISTS spec_chunks_embedding_idx
  ON spec_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (ef_construction = 128, m = 16);

-- GIN index for full-text keyword search
CREATE INDEX IF NOT EXISTS spec_chunks_tsvector_idx
  ON spec_chunks USING gin (tsvector);

-- ---------------------------------------------------------------------------
-- api_keys
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS api_keys (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash    text UNIQUE NOT NULL,   -- SHA-256 of raw Bearer token (never store raw)
  user_label  text NOT NULL,          -- e.g. "jan" — for logs/revocation, not auth
  created_at  timestamptz DEFAULT now(),
  revoked_at  timestamptz             -- NULL = active; set to revoke without deleting history
);

-- ---------------------------------------------------------------------------
-- query_logs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS query_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ts           timestamptz DEFAULT now(),
  query_text   text NOT NULL,
  results      jsonb,                 -- top-k results returned
  corpus_miss  boolean NOT NULL,      -- true if top vector cosine < 0.75
  api_key_id   uuid REFERENCES api_keys(id)
);

-- Index for time-based log review
CREATE INDEX IF NOT EXISTS query_logs_ts_idx ON query_logs (ts DESC);

-- ---------------------------------------------------------------------------
-- hybrid_search function
-- Combines vector cosine similarity with ts_rank_cd keyword scoring.
-- Called by the MCP server's find_spec_clause tool.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION hybrid_search(
  query_embedding vector(1536),
  query_text      text,
  match_count     int DEFAULT 9
)
RETURNS TABLE (
  spec_id        text,
  release        text,
  section_number text,
  section_title  text,
  page_start     int,
  verbatim_text  text,
  vector_score   float,
  kw_score       float
)
LANGUAGE sql STABLE
AS $$
  SELECT
    sc.spec_id,
    sc.release,
    sc.section_number,
    sc.section_title,
    sc.page_start,
    sc.verbatim_text,
    -- Cosine similarity: 1 - cosine_distance (pgvector returns distance, not similarity)
    (1 - (sc.embedding <=> query_embedding))::float AS vector_score,
    -- Cover-density BM25 approximation with document-length normalization (flag 32)
    ts_rank_cd(sc.tsvector, websearch_to_tsquery('english', query_text), 32)::float AS kw_score
  FROM spec_chunks sc
  WHERE sc.embedding IS NOT NULL
  ORDER BY sc.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- ---------------------------------------------------------------------------
-- list_specs function
-- Returns one row per (spec_id, release) with title, chunk count, and
-- last ingestion timestamp. Title is derived from section '1' if it exists,
-- otherwise from the first available section.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION list_specs()
RETURNS TABLE (
  spec_id          text,
  title            text,
  release          text,
  chunk_count      bigint,
  last_ingested_at timestamptz
)
LANGUAGE sql STABLE
AS $$
  WITH spec_titles AS (
    SELECT DISTINCT ON (spec_id, release)
      spec_id, release, section_title AS title
    FROM spec_chunks
    ORDER BY spec_id, release,
      (section_number = '1') DESC,   -- prefer section '1' if it exists
      section_number ASC             -- otherwise take the first section alphabetically
  ),
  spec_counts AS (
    SELECT spec_id, release,
           COUNT(*) AS chunk_count,
           MAX(updated_at) AS last_ingested_at
    FROM spec_chunks
    GROUP BY spec_id, release
  )
  SELECT
    t.spec_id,
    t.title,
    t.release,
    c.chunk_count,
    c.last_ingested_at
  FROM spec_titles t
  JOIN spec_counts c USING (spec_id, release)
  ORDER BY t.spec_id, t.release;
$$;
