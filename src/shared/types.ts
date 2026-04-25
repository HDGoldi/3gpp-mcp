export interface SpecChunk {
  id: string;
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  verbatim_text: string;
  embedding?: number[];
  updated_at?: string;
}

export interface SearchResult {
  verbatim_text: string;
  citation: string;
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  score: number;
}

export interface SpecSummary {
  spec_id: string;
  title: string;
  release: string;
  chunk_count: number;
  last_ingested_at: string;
}

export interface ApiKey {
  id: string;
  key_hash: string;
  user_label: string;
  created_at: string;
  revoked_at: string | null;
}

export interface QueryLog {
  id: string;
  ts: string;
  query_text: string;
  results: SearchResult[] | null;
  corpus_miss: boolean;
  api_key_id: string;
  max_score: number | null;
}

export interface ToolError {
  error: string;
  code: 'EMBEDDING_FAILURE' | 'NO_RESULTS' | 'DB_ERROR' | 'NOT_FOUND';
}

export interface GetSpecSectionResponse {
  results: SearchResult[];
  truncated?: boolean;
  note?: string;
}

export interface FindSpecClauseResponse {
  results: SearchResult[];
  _warn?: string;
  corpus_miss: boolean;
  max_score: number;
  suggestion?: string;
}

export interface HybridResult {
  id: string;
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  verbatim_text: string;
  vector_score: number;
  kw_score: number;
  final_score?: number;
}
