# Architecture Research

**Date:** 2026-04-24
**Domain:** Hosted MCP server for 3GPP spec retrieval
**Overall confidence:** HIGH for session/deploy/Railway concerns (official sources). MEDIUM for pgvector scale numbers (no publicly available 1536-dim/20k-row benchmark found; extrapolated from pgvector docs and Supabase guidance).

---

## Component Boundaries

### What the current design gets right

The two-process split (ingest pipeline vs. server) is architecturally sound. The only durable state is Postgres. The MCP server is otherwise stateless with respect to business data — a process restart loses only the session map, not anything a client cannot recover from by re-initialising.

The `ToolError` discriminated union is a correct pattern for a hosted tool server. It prevents unhandled exceptions from surfacing as opaque 500 errors.

The `logQuery` fire-and-forget pattern is appropriate: audit log writes should never block the response path.

### Gaps to address before production use

**1. Session map is not scoped to the MCP spec's session lifecycle.**

The MCP Streamable HTTP spec (confirmed via official documentation at modelcontextprotocol.io) says:

- The server assigns a session ID on `InitializeResult` and includes it in the `Mcp-Session-Id` response header.
- Clients that receive a 404 on a session-keyed request MUST re-initialise. This is correct and the code handles it.
- The server MAY terminate a session at any time; after that it MUST return 404 for that session ID.

The current TTL approach (30-minute idle, 60-second cleanup sweep) is spec-compliant. The structural risk is not the TTL value — it is the missing hard cap on concurrent sessions. The `CONCERNS.md` notes this. With no cap, a client that initialises but never sends a DELETE, crashes, or is behind a retry loop can accumulate orphaned `StreamableHTTPServerTransport` instances. Each instance holds an open SSE response object and its associated Node.js socket. At 10 concurrent engineers this is irrelevant. At public product scale (or a misconfigured MCP client that re-initialises on every tool call), this becomes a file-descriptor leak.

**Concrete fix:** Add `if (transports.size >= MAX_SESSIONS) { res.status(503).json(...); return; }` before creating a new transport in the POST handler. 100 is a reasonable starting cap for Railway Hobby. Also add a `GET /health` endpoint returning `{ sessions: transports.size, uptime: process.uptime() }` — this doubles as a Railway health check endpoint.

**2. `createServer` is called per session, not per process.**

Currently each `POST /mcp` without a session ID creates a new `Server` instance. The `Server` object in the MCP SDK is cheap to create (it holds request handlers in a Map), but the pattern means tool handler closures capture `keyId` per-session, which is intentional. This is fine and actually correct — the SDK design assumes one `Server` per transport connection. No change needed.

**3. The `supabase` client is shared across all sessions.**

The `@supabase/supabase-js` client is created once at module scope and shared. This is correct: the client uses an internal connection pool (via `pg` under the hood for direct queries, or HTTP for PostgREST/RPC). Creating one per session would thrash connection limits. No change needed, but worth noting explicitly in code comments because the pattern looks unusual.

**4. Origin header validation is missing.**

The MCP transport spec explicitly warns: "Servers MUST validate the Origin header on all incoming connections to prevent DNS rebinding attacks." The current auth middleware validates the bearer token but does not check `Origin`. For a server accessed from Claude Code (which sends requests from a local process, not a browser), DNS rebinding is not a realistic attack vector. However, once deployed publicly at 3gpp-mcp.com, this becomes relevant if any web-based MCP client is supported. Flag for the public launch milestone, not for v1.

---

## Data Flow

### Ingestion pipeline — specific improvements needed before 24-spec run

**Problem 1: No retry on embed or upsert — confirmed in `CONCERNS.md`.**

For 24 specs at ~800 chunks each, that is approximately 20,000 embed API calls across 200 batches of 100. OpenAI's embeddings endpoint rate-limits at tier-1 are 1,000,000 tokens/minute and 3,000 requests/minute. A single batch is ~100 requests; the whole corpus is ~200 batches. This is comfortably within limits for a single sequential run. But a single transient 429 or 503 from OpenAI kills the entire spec's work with no retry.

**Fix:** Extract a `withRetry<T>(fn: () => Promise<T>, maxAttempts: number, baseDelayMs: number): Promise<T>` utility. Wrap the `openai.embeddings.create()` call inside `embedChunks` and each `supabase.from(...).upsert()` call inside `upsertChunks`. Use exponential backoff with jitter: 1s, 2s, 4s (3 attempts). This is the same pattern already used in `fetchPdf`.

**Problem 2: No progress persistence — a mid-run crash loses all work for specs not yet upserted.**

The upsert uses `ON CONFLICT (spec_id, release, section_number) DO UPDATE`, so re-running a spec that was already fully upserted is safe and cheap (it overwrites identical data). The problem is partially-upserted specs: if the process crashes after embedding batch 3 of 8 for a spec, the next run will re-embed batches 1-3 unnecessarily and may produce slightly different embeddings (they should be deterministic for `text-embedding-3-small` but this is not guaranteed across API updates).

**Fix (pragmatic for v1):** Log per-spec completion to a local `ingest-progress.json` file at the end of each successful spec. On startup, read this file and skip specs already in it. This is a 20-line addition that avoids re-embedding specs that already completed. The file can be `.gitignore`d and deleted to force a full re-run.

**Fix (production-grade):** Use the existing `spec_chunks` table. At the start of each spec, query `SELECT COUNT(*) FROM spec_chunks WHERE spec_id=$1 AND release=$2`. If count matches the expected chunk count from a previous run, skip. This requires storing the expected count somewhere (e.g., a `corpus` table row), which is scope for a later milestone.

**Problem 3: No observable per-batch progress within a spec.**

The current log line for a spec appears only when all steps complete. For a 1,000-chunk spec (some 3GPP specs are large), embed takes ~10 batches and upsert takes ~20 batches — this can run for 2-3 minutes with no output. For a 24-spec run this is acceptable. For a 100-spec run, silent intervals of 5+ minutes make it hard to distinguish "running" from "hung".

**Fix:** Log per-batch progress inside `embedChunks` and `upsertChunks`. One line per batch: `[3/8] TS29274 Rel-17: embedding batch 4/10...`. This is a logging change only.

### Query/search flow — the hybrid fusion over-fetch

The current `match_chunks` RPC fetches `topK * 3` rows ordered by vector distance, then the application re-ranks by hybrid score and selects the top `topK`. At `topK=3` this is 9 rows. At `topK=10` (which users are advised to use for broader coverage) this is 30 rows. At an abusive `top_k=1000` (no current cap) this would be 3,000 rows.

This is documented in `CONCERNS.md`. The correct fix is to move the hybrid fusion CTE into the SQL function, but this is a search-quality decision that should be validated after observing real query patterns. The immediate fix is the cap (`topK > 20` → clamp to 20) and is the only one needed before v1.

---

## Suggested Build Order

The following is ordered by risk reduction — earlier items prevent data loss or deployment failure, later items are quality-of-life or scale concerns.

**1. Before the 24-spec ingestion run (pre-condition)**

- Add `withRetry` around `embedChunks` batches and each `upsertChunks` batch call.
- Add `top_k` upper-bound cap of 20 in `findSpecClause`.
- Add per-batch progress logging to `embedChunks` and `upsertChunks`.
- These three changes are mechanical and low-risk. None of them require schema or test changes.

**2. Before Railway deploy (pre-condition)**

- Add `GET /health` endpoint returning `{ ok: true, sessions: transports.size }`.
- Configure the Railway health check to point at this endpoint. Without a health check, Railway's zero-downtime deploy cannot verify the new instance is ready before cutting traffic, so rolling restarts can serve 503s to in-flight MCP clients during the transition window.
- Add the session cap (e.g., `MAX_SESSIONS = 100`) with 503 response.

**3. Before internal user onboarding**

- Add `express-rate-limit` keyed on `res.locals.keyId`: 60 req/min per key.
- Add in-process token hash cache (5-minute TTL Map) in `auth.ts` to remove DB round-trip on every request.
- Add `src/shared/constants.ts` and move the inline thresholds and weights there.
- Create the OpenAI client once at server startup and inject it into `findSpecClause` rather than constructing it per call.

**4. After 60 days of query logs (deferred)**

- Recalibrate `CORPUS_MISS_THRESHOLD` (currently `0.75`) from actual score distributions.
- Recalibrate hybrid fusion weights (`0.7/0.3`) based on which query types hit corpus-miss: if most misses are on spec ID queries, increase the keyword weight.
- Investigate moving hybrid fusion into the SQL function if over-fetch is measurable in response time.

---

## Risk Areas

### Risk 1: Railway restarts invalidate all active sessions (HIGH for v1, LOW for internal use)

**What happens:** Railway sends SIGTERM to the running process when a new deploy is triggered or a health check fails. The Express server has no SIGTERM handler, so it exits immediately. All `StreamableHTTPServerTransport` instances in the in-process map are lost. Connected MCP clients receive a connection drop on their next request and will get 404 for their session ID.

**Severity for v1:** LOW in practice. The MCP spec requires clients to re-initialise on 404, and Claude Code does this correctly. The user sees a one-time "reconnecting" delay — they do not lose data (no business state lives in the session map). Session state is routing-only: it maps a session UUID to a transport object.

**Severity at product scale:** MEDIUM. If many users are mid-query during a deploy, they all get concurrent re-initialisation bursts, causing a spike in `validateToken` DB calls and potential auth cache misses. The rate-limit middleware (item 3 above) and the token cache (item 3 above) are the correct mitigations.

**Railway-specific note:** Railway supports zero-downtime rolling deploys with configurable overlap time (old deployment stays up until new one passes health check) and draining time (SIGTERM with configurable grace period before SIGKILL). To benefit from this, the server needs the `GET /health` endpoint (item 2 above). Without a health check, Railway cuts over immediately on process start without verifying readiness.

**What is NOT a risk here:** Persistent data. The database (Supabase) is fully unaffected by Railway restarts. All spec chunks, API keys, and query logs survive. Only the in-flight session map is lost.

### Risk 2: pgvector HNSW at 20,000 vectors is well inside comfort zone, but index must be created before queries (MEDIUM confidence on numbers)

**Scale context:** 24 specs × ~800 chunks = ~19,200 vectors at 1536 dimensions. This is a small corpus for HNSW. The Supabase guidance notes that for small tables, sequential scan is fast enough that indexes are optional — a 20k-row table fits comfortably in Postgres shared_buffers on any Supabase compute tier.

**HNSW defaults (confirmed via pgvector README):** `m=16`, `ef_construction=64`, `ef_search=40`. These defaults are explicitly recommended for production unless recall is measurably low. At 20k vectors and 1536 dims, HNSW query time will be in the single-digit milliseconds range. The dominant latencies at this scale are network RTT to Supabase (~10-50ms depending on region) and the OpenAI embedding call (~100-300ms).

**At 100 specs (~80,000 vectors):** Still comfortably in HNSW's efficient range. pgvector HNSW is designed for millions of vectors; 80k is trivial. No index parameter changes are needed up to this scale.

**Critical condition:** The HNSW index must be created on the `spec_chunks` table before the first query, not after. The schema.sql must include the `CREATE INDEX ... USING hnsw` statement. If vectors are inserted before the index is created, the index still builds correctly — but an ad-hoc sequential scan during early testing (before indexing) on a fully-loaded table will be noticeably slower and may confuse search-quality evaluation. Confirm the index exists in `schema.sql` before the first ingestion run.

**Supabase plan note:** The Supabase free tier has 500MB storage and no pgvector support past a small row count. For 20,000 × 1536-dim vectors at 4 bytes each, storage for the embedding column alone is ~117MB. The Pro tier ($25/month) is required for production. This is not an architecture concern but a pre-launch ops checklist item.

### Risk 3: OpenAI transient failures during query time are not gracefully degradable (MEDIUM)

**What the code does today:** `findSpecClause` catches OpenAI embedding failures and returns a `ToolError` with `code: 'EMBEDDING_FAILURE'`. The server returns `isError: true` to the MCP client, and the design spec says to suggest `list_specs` as a fallback. This is correct.

**What is missing:** No structured error distinction between retryable (429 rate-limit, 503 transient, network timeout) and fatal (401 invalid key, 400 bad request) OpenAI errors. The OpenAI Node.js SDK throws typed errors (`APIStatusError` with `status` field). A single retry with 1s delay on 429/503/timeout adds ~1 line of code and eliminates false negatives from transient blips.

**Cross-region latency:** Railway and Supabase default to US regions (Railway: US West; Supabase free/pro: us-east-1 or us-west-1 by choice). OpenAI's API is globally distributed. If the Railway instance is US-West and Supabase is US-East, every query adds ~50ms of cross-region RTT. Choose the same region for Railway and Supabase at deploy time.

**Supabase outage:** The `@supabase/supabase-js` RPC call to `match_chunks` will throw or return an error object on Supabase downtime. The current error handling in `findSpecClause` returns `DB_ERROR`. This is correct. No change needed. Supabase offers 99.9% uptime SLA on Pro tier (not Free).

### Risk 4: Ingestion pipeline is not re-runnable safely for partial failures at 24+ specs (HIGH for ops)

**What fails today:** If the process is interrupted (SIGKILL from Railway timeout, network drop, OOM) mid-ingest, specs that were partially embedded but not upserted have no record. The next run starts from spec 1. For 24 specs, a full run at ~800 chunks/spec with embed + upsert takes roughly 30-40 minutes. A crash at spec 20 means losing ~80% of the work.

**What is safe today:** The upsert uses `ON CONFLICT (...) DO UPDATE`, so re-running a fully-completed spec is safe. The problem is only partially-completed specs, where some batches of embeddings were computed but not yet upserted.

**Railway-specific concern:** Railway Hobby tier has no special ingestion environment. The ingest script must be run from a local machine or a one-off Railway service. If run from a Railway service that has a deploy timeout, it may be killed mid-run. Running locally is the safer choice for v1.

**Recommended approach for v1:** Run ingestion locally (not on Railway). Use a `--spec` flag to target individual specs for debugging. Add the `withRetry` wrapper (item 1 in build order) before the 24-spec run. This is sufficient for v1 ops.

**Recommended approach for production:** Add a `corpus` Supabase table with per-spec `last_ingested_at` and `chunk_count` columns. The ingest script checks this before processing each spec and skips specs ingested within the last N days unless `--force` is passed. This eliminates re-work on re-runs and provides an audit trail. This is milestone 2 scope.

### Risk 5: `bodyFontSize` heuristic failure on real 3GPP PDFs — the only architectural single point of failure for data quality (HIGH)

**This is the most serious architectural risk in the current design.** Every piece of search quality depends on chunks being correctly bounded by section headings. The heading detector uses a modal font-size heuristic that has never been tested against real 3GPP PDFs.

3GPP specs are known to have:
- Multi-column TOC pages where small text density is high — can shift the modal font size down
- Annexes with different typographic conventions than normative sections
- Tables with header rows in bold/larger fonts that may be misclassified as section headings
- Cover pages with large title text

If the modal font-size calculation is wrong for even a few specs, those specs will produce either giant under-chunked sections (entire clauses merged into one chunk, degrading retrieval precision) or over-chunked noise (sentence-level fragments, making it impossible to return a coherent verbatim clause).

**This risk cannot be mitigated by code alone.** It requires running ingestion on 2-3 representative real PDFs and manually inspecting the chunk boundaries. This should be the first test in Phase 1 validation, before the 24-spec ingestion run. If the heuristic fails on even one PDF, the chunker needs tuning before the full corpus is committed.

**Detection approach:** After ingesting the first 3 validation specs, run a SQL query to check for outlier chunk sizes:
```sql
SELECT spec_id, section_number, length(content) as chars
FROM spec_chunks
WHERE length(content) > 8000   -- probable under-chunking
   OR length(content) < 100    -- probable over-chunking / noise
ORDER BY chars DESC
LIMIT 20;
```
Inspect the flagged chunks manually. Fix the `bodyFontSize` heuristic, wipe the table, re-ingest.

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Session lifecycle / MCP spec compliance | HIGH | Verified against official modelcontextprotocol.io transport spec |
| Railway deploy/restart behavior | HIGH | Verified against docs.railway.com deployment teardown and health check docs |
| pgvector HNSW at 20k vectors | MEDIUM | pgvector README + Supabase going-to-prod guide; no publicly available 1536-dim/20k-row latency benchmark found. Scale judgement extrapolated from documentation guidance. |
| OpenAI embedding failure modes | MEDIUM | Based on SDK error type inspection and general API retry patterns; official error-codes doc returned 403 during research. |
| Ingestion pipeline failure modes | HIGH | Derived directly from code reading; no external source required. |
| chunker heuristic fragility | HIGH | Derived directly from code reading; confirmed by absence of real-PDF tests. |

## Gaps to Address

- No publicly available benchmark for pgvector HNSW specifically at 1536 dimensions and 20k rows with concurrent queries. Empirical measurement during validation phase is the correct approach.
- The `MCP-Protocol-Version` header requirement (added in the current MCP spec) is not explicitly handled by the server. The SDK may handle it internally — verify this before deploy.
- Supabase connection pool limits under concurrent MCP sessions have not been measured. At 10 engineers × 1 session each, this is not a concern. At 100 concurrent users, the shared `supabase` client's HTTP concurrency should be profiled.
