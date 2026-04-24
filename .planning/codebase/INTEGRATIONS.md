# External Integrations

**Analysis Date:** 2026-04-24

## APIs & External Services

**AI / Embeddings:**
- OpenAI Embeddings API - Generates 1536-dimension vectors for spec chunks and query embedding
  - SDK/Client: `openai` ^4.96.0
  - Model: `text-embedding-3-small`
  - Auth: `OPENAI_API_KEY` env var
  - Used in: `src/ingest/embed.ts` (batch ingestion, 100 chunks per request), `src/server/tools/findSpecClause.ts` (single query embedding at search time)

**3GPP / ETSI Spec Source:**
- ETSI document server (`https://www.etsi.org/deliver/...`) - Source of 3GPP specification PDFs
  - Client: native `fetch` with 3-attempt retry (1s/2s/4s backoff)
  - Auth: None (public URLs)
  - Used in: `src/ingest/pdf.ts` `fetchPdf()`
  - Corpus defined in: `src/ingest/corpus.ts` (currently 3 specs: TS 29.274, TS 29.060, TS 29.272)

## Data Storage

**Databases:**
- Supabase (PostgreSQL + pgvector extension)
  - Connection: `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` env vars
  - Client: `@supabase/supabase-js` ^2.49.4 (`createClient`)
  - Schema: `src/db/schema.sql`
  - Tables:
    - `spec_chunks` — stores parsed spec text with `vector(1536)` embeddings, full-text `tsvector`, HNSW index
    - `api_keys` — hashed API keys with revocation support
    - `query_logs` — audit log of all tool invocations with results as JSONB
  - RPC functions:
    - `match_chunks(query_embedding, query_text, match_count)` — hybrid vector + keyword search
    - `list_specs()` — aggregated spec inventory
  - Used in: `src/server/index.ts`, `src/server/auth.ts`, `src/server/tools/findSpecClause.ts`, `src/server/tools/listSpecs.ts`, `src/server/tools/queryLog.ts`, `src/ingest/upsert.ts`, `src/scripts/create-key.ts`

**File Storage:**
- Local filesystem only — PDFs are fetched from ETSI at ingest time, not persisted (`.gitignore` excludes `*.pdf`)

**Caching:**
- None

## Authentication & Identity

**Auth Provider:**
- Custom (no third-party auth service)
  - Implementation: `src/server/auth.ts`
  - Token format: `3gpp_sk_<64 hex chars>` (generated in `src/scripts/create-key.ts`)
  - Storage: SHA-256 hash of token stored in `api_keys.key_hash` (Supabase)
  - Validation: Bearer token extracted from `Authorization` header, hashed with SHA-256, looked up in Supabase; revoked if `revoked_at` is set
  - Every authenticated session tracks `api_key_id` for audit logging

## Monitoring & Observability

**Error Tracking:**
- None (no Sentry, Datadog, etc.)

**Logs:**
- `console.log` / `console.error` to stdout only
- Structured query audit log in Supabase `query_logs` table (via `src/server/tools/queryLog.ts`) — records query text, results, corpus_miss flag, api_key_id

## CI/CD & Deployment

**Hosting:**
- Not specified — no deployment config, Dockerfile, or platform manifests present

**CI Pipeline:**
- No CI workflow files detected (`.github/` contains only an issue template)

## Environment Configuration

**Required env vars:**
- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (bypasses RLS)
- `OPENAI_API_KEY` — OpenAI API key for embeddings

**Optional env vars:**
- `PORT` — HTTP server port (default: `3000`)

**Secrets location:**
- `.env` file (gitignored, not present in repo); must be set in host environment or deployment platform secrets

## MCP Protocol

**Transport:**
- Streamable HTTP (`StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk`)
- Endpoints: `POST /mcp` (tool calls), `GET /mcp` (SSE stream), `DELETE /mcp` (session teardown)
- Session management: in-memory `Map` keyed by UUID, 30-minute TTL with 1-minute cleanup interval
- Session header: `mcp-session-id`

**Exposed Tools:**
- `find_spec_clause` — hybrid semantic + keyword search over indexed 3GPP specs
- `list_specs` — lists all ingested specs with metadata

## Webhooks & Callbacks

**Incoming:**
- None

**Outgoing:**
- None

---

*Integration audit: 2026-04-24*
