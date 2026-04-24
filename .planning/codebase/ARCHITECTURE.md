# Architecture

**Analysis Date:** 2026-04-24

## Pattern Overview

**Overall:** Two-process pipeline with a shared type layer — an offline ingestion pipeline and an online MCP server, both backed by a single Supabase (PostgreSQL + pgvector) database.

**Key Characteristics:**
- Ingestion and serving are fully decoupled; the ingest pipeline is a CLI script, the server is a long-running HTTP process
- The MCP server exposes tools over Streamable HTTP (Server-Sent Events + POST), not stdio
- All search logic lives in the database via PostgreSQL functions (`match_chunks`, `list_specs`); the application layer only scores and formats results
- Authentication is token-based with SHA-256 hashing; secrets are never stored in plaintext
- Session state is held in-memory on the server process (not persisted); TTL cleanup runs every 60 seconds

## Layers

**Shared / Domain Model:**
- Purpose: Types and pure utility functions shared across both pipeline and server
- Location: `src/shared/`
- Contains: TypeScript interfaces (`SpecChunk`, `SearchResult`, `SpecSummary`, `HybridResult`, `ToolError`, etc.), config loader, spec ID normalizer
- Depends on: Nothing (no internal imports)
- Used by: All other layers

**Ingestion Pipeline:**
- Purpose: Fetch 3GPP spec PDFs, extract text, chunk by section, embed, and upsert to Supabase
- Location: `src/ingest/`
- Contains: `corpus.ts` (spec registry), `pdf.ts` (fetch + parse), `chunker.ts` (section splitter), `embed.ts` (OpenAI batch embedder), `upsert.ts` (Supabase writer), `index.ts` (orchestrator)
- Depends on: `src/shared/`, Supabase, OpenAI API, pdfjs-dist
- Used by: Run once via `npm run ingest`; not called by the server at runtime

**MCP Server:**
- Purpose: Expose 3GPP search as MCP tools over HTTP to AI clients (e.g. Claude)
- Location: `src/server/`
- Contains: `index.ts` (Express app + MCP session management), `auth.ts` (Bearer token validation), `tools/findSpecClause.ts` (hybrid search), `tools/listSpecs.ts` (corpus inventory), `tools/queryLog.ts` (fire-and-forget audit log)
- Depends on: `src/shared/`, Supabase, OpenAI API
- Used by: MCP clients via HTTP

**Database Layer:**
- Purpose: Storage and search computation (vector similarity + full-text ranking)
- Location: `src/db/schema.sql`
- Contains: `spec_chunks` table (with pgvector embedding column and GENERATED tsvector), `api_keys` table, `query_logs` table, `match_chunks` RPC function, `list_specs` RPC function
- Depends on: PostgreSQL + `vector` extension (pgvector), hosted on Supabase
- Used by: Both the ingest pipeline and the MCP server via `@supabase/supabase-js`

**Scripts:**
- Purpose: Operational one-off utilities
- Location: `src/scripts/`
- Contains: `create-key.ts` — generates a random API key, hashes it, and inserts the hash into Supabase
- Depends on: `src/shared/config.ts`, `src/server/auth.ts`

## Data Flow

**Ingestion Flow (offline, run once per spec update):**

1. `src/ingest/index.ts` iterates over `CORPUS` entries from `src/ingest/corpus.ts`
2. `fetchPdf()` in `src/ingest/pdf.ts` downloads the PDF with 3-attempt retry
3. `parsePdf()` extracts per-page text items with font sizes via pdfjs-dist
4. `chunkBySection()` in `src/ingest/chunker.ts` detects section headings by font size threshold, splits oversized sections recursively, enforces deduplication
5. `embedChunks()` in `src/ingest/embed.ts` calls OpenAI `text-embedding-3-small` in batches of 100, attaching 1536-dim vectors to each `SpecChunk`
6. `upsertChunks()` in `src/ingest/upsert.ts` writes to Supabase `spec_chunks` in batches of 50, using upsert on `(spec_id, release, section_number)`

**Query / Search Flow (online, per MCP tool call):**

1. MCP client sends POST to `/mcp` with Bearer token
2. Express auth middleware in `src/server/index.ts` calls `validateToken()` in `src/server/auth.ts` — SHA-256 hashes the token, queries `api_keys` table
3. Session management creates or reuses a `StreamableHTTPServerTransport` instance keyed by `mcp-session-id` header
4. `CallToolRequestSchema` handler dispatches to `findSpecClause()` in `src/server/tools/findSpecClause.ts`
5. Query is embedded via OpenAI `text-embedding-3-small`
6. `match_chunks` Supabase RPC runs vector cosine search + `ts_rank_cd` full-text ranking, returning `topK * 3` candidates
7. `hybridFuse()` min-max normalizes both scores and computes `0.7 * normVec + 0.3 * normKw`, selects top-K
8. Response is assembled into `SearchResult[]`; optional `_warn` (short query) and `_debug` (corpus miss at vec_score < 0.75) fields added
9. `logQuery()` fires and forgets an insert into `query_logs`

**State Management:**
- Session transport map (`transports: Map<string, StreamableHTTPServerTransport>`) and TTL metadata held in process memory
- No persistent session state; reconnection creates a new session
- Database is the only durable store

## Key Abstractions

**SpecChunk:**
- Purpose: The unit of storage and search — one section of a spec, with verbatim text and optional embedding
- Examples: `src/shared/types.ts`, written by `src/ingest/upsert.ts`, queried via `match_chunks` RPC
- Pattern: Plain TypeScript interface; embedding field is optional during chunking, filled by `embedChunks()`

**HybridResult:**
- Purpose: Raw DB return type from `match_chunks` RPC, carries both raw scores before fusion
- Examples: `src/shared/types.ts`, consumed in `src/server/tools/findSpecClause.ts`
- Pattern: Extended by `hybridFuse()` which mutates `final_score` in-place

**ToolError:**
- Purpose: Typed error discriminant returned from tool functions instead of thrown exceptions
- Examples: `src/shared/types.ts`, returned by `findSpecClause()`
- Pattern: `{ error: string; code: 'EMBEDDING_FAILURE' | 'NO_RESULTS' | 'DB_ERROR' }`; checked at call site with `isToolError()`

**CORPUS:**
- Purpose: Static registry of which 3GPP specs to ingest — the source of truth for corpus coverage
- Examples: `src/ingest/corpus.ts`
- Pattern: Exported constant array of `{ specId, release, url }`; adding a spec requires only appending an entry and re-running ingest

## Entry Points

**MCP Server:**
- Location: `src/server/index.ts`
- Triggers: `npm run start` → `node dist/server/index.js`
- Responsibilities: Express HTTP server on `PORT` (default 3000), auth middleware, MCP session lifecycle, tool dispatch

**Ingestion Pipeline:**
- Location: `src/ingest/index.ts`
- Triggers: `npm run ingest` → `node dist/ingest/index.js`
- Responsibilities: Iterate CORPUS, orchestrate fetch → parse → chunk → embed → upsert, print progress summary

**API Key Creation:**
- Location: `src/scripts/create-key.ts`
- Triggers: `npm run create-key -- <user_label>`
- Responsibilities: Generate random token with `3gpp_sk_` prefix, insert SHA-256 hash into Supabase, print token once to stdout

## Error Handling

**Strategy:** Return-typed errors in tool functions; exceptions propagate naturally in the ingestion pipeline; HTTP middleware returns structured JSON errors.

**Patterns:**
- Tool functions return `ToolError | SuccessType` — no thrown errors cross module boundaries in server tools
- `isToolError()` type guard in `src/server/index.ts` discriminates at call site
- Ingest pipeline uses `try/catch` per spec with `continue` on failure; partial success is expected and reported in summary
- Auth failures return 401 JSON before reaching tool handlers
- `logQuery()` is fire-and-forget with `.catch()` to prevent query logging from affecting response latency

## Cross-Cutting Concerns

**Logging:** `console.log` / `console.error` throughout; structured only in ingestion progress lines. No logging framework.

**Validation:** Input validation is minimal — `findSpecClause` checks for empty/blank query; `loadConfig` throws on missing env vars; `chunkBySection` enforces `MIN_TOKENS = 50` and deduplicates section numbers.

**Authentication:** Bearer token extracted from `Authorization` header, SHA-256 hashed, looked up in `api_keys` table. `revoked_at` field checked. Key ID stored in `res.locals.keyId` for downstream audit logging.

**Spec ID Normalization:** `normalizeSpecId()` in `src/shared/normalize.ts` canonicalizes all spec identifiers to `TS29274` format — called at ingest time and by the chunker, ensuring consistent lookup keys.

---

*Architecture analysis: 2026-04-24*
