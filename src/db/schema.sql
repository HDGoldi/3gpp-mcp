CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE spec_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id text NOT NULL,
  release text NOT NULL,
  section_number text NOT NULL,
  section_title text NOT NULL,
  page_start int NOT NULL,
  verbatim_text text NOT NULL,
  embedding vector(1536),
  tsvector tsvector GENERATED ALWAYS AS (to_tsvector('english', verbatim_text)) STORED,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (spec_id, release, section_number)
);

CREATE INDEX idx_spec_chunks_embedding ON spec_chunks
  USING hnsw (embedding vector_cosine_ops) WITH (ef_construction=128, m=16);

CREATE INDEX idx_spec_chunks_tsvector ON spec_chunks USING gin (tsvector);

CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash text UNIQUE NOT NULL,
  user_label text NOT NULL,
  created_at timestamptz DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE query_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ts timestamptz DEFAULT now(),
  query_text text NOT NULL,
  results jsonb,
  corpus_miss boolean DEFAULT false,
  api_key_id uuid REFERENCES api_keys(id)
);

CREATE OR REPLACE FUNCTION match_chunks(
  query_embedding vector(1536),
  query_text text,
  match_count int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  spec_id text,
  release text,
  section_number text,
  section_title text,
  page_start int,
  verbatim_text text,
  vector_score float,
  kw_score float
)
LANGUAGE sql STABLE
AS $$
  SELECT
    sc.id,
    sc.spec_id,
    sc.release,
    sc.section_number,
    sc.section_title,
    sc.page_start,
    sc.verbatim_text,
    1 - (sc.embedding <=> query_embedding) AS vector_score,
    ts_rank_cd(sc.tsvector, plainto_tsquery('english', query_text), 32) AS kw_score
  FROM spec_chunks sc
  ORDER BY sc.embedding <=> query_embedding
  LIMIT match_count;
$$;

CREATE OR REPLACE FUNCTION list_specs()
RETURNS TABLE (
  spec_id text,
  title text,
  release text,
  chunk_count bigint,
  last_ingested_at timestamptz
)
LANGUAGE sql STABLE
AS $$
  SELECT
    sc.spec_id,
    COALESCE(
      (SELECT s2.section_title FROM spec_chunks s2
       WHERE s2.spec_id = sc.spec_id AND s2.release = sc.release
         AND s2.section_number = '1'
       LIMIT 1),
      (SELECT s3.section_title FROM spec_chunks s3
       WHERE s3.spec_id = sc.spec_id AND s3.release = sc.release
       ORDER BY s3.section_number
       LIMIT 1)
    ) AS title,
    sc.release,
    COUNT(*) AS chunk_count,
    MAX(sc.updated_at) AS last_ingested_at
  FROM spec_chunks sc
  GROUP BY sc.spec_id, sc.release;
$$;