-- SRCH-01, SRCH-02: Add optional filter params to match_chunks
CREATE OR REPLACE FUNCTION match_chunks(
  query_embedding vector(1536),
  query_text text,
  match_count int DEFAULT 10,
  filter_spec_id text DEFAULT NULL,
  filter_release text DEFAULT NULL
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
  WHERE
    (filter_spec_id IS NULL OR sc.spec_id = filter_spec_id)
    AND (filter_release IS NULL OR sc.release = filter_release)
  ORDER BY sc.embedding <=> query_embedding
  LIMIT match_count;
$$;
