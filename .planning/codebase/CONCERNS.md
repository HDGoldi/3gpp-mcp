# Codebase Concerns

**Analysis Date:** 2026-04-24

## Tech Debt

**Hardcoded corpus — adding specs requires code changes:**
- Issue: The full corpus is a static array literal in `src/ingest/corpus.ts`. There is no database table, config file, or admin endpoint for managing corpus entries. Every new spec requires editing source code and redeploying.
- Files: `src/ingest/corpus.ts`
- Impact: Non-engineers cannot expand the corpus. The GitHub Issue template at `.github/ISSUE_TEMPLATE/corpus-request.md` creates user expectations of a workflow that still requires a code PR to fulfill.
- Fix approach: Move corpus entries to a `corpus` table in Supabase. The ingest script reads from the table at runtime. An admin endpoint or script handles inserts. Alternatively, accept a JSON file path as a CLI argument to `src/ingest/index.ts`.

**No retry on embed or upsert failures — only PDF fetch retries:**
- Issue: `src/ingest/pdf.ts` has a 3-attempt exponential backoff retry. `src/ingest/embed.ts` and `src/ingest/upsert.ts` have no retry logic — a single transient OpenAI rate-limit or Supabase timeout immediately propagates as a thrown error that aborts the entire spec's ingestion.
- Files: `src/ingest/embed.ts` (line 18–19), `src/ingest/upsert.ts` (line 19–21), `src/ingest/index.ts` (line 51–54)
- Impact: A brief OpenAI rate-limit or network blip during a multi-hundred-chunk ingestion run discards all embedding work for that spec. The operator must re-run the entire spec from scratch.
- Fix approach: Extract a shared `withRetry(fn, attempts, delays)` utility. Wrap `embedChunks` batch loop and each `upsertChunks` batch call. Consider partial-progress checkpointing (skip already-upserted chunks on re-run).

**Hardcoded magic constants — not centralized:**
- Issue: Search-quality thresholds and weights are inline literals scattered across source files with no central config.
  - Corpus-miss threshold: `0.75` in `src/server/tools/findSpecClause.ts` line 99
  - Hybrid fusion weights: `0.7` (vector) and `0.3` (keyword) in `src/server/tools/findSpecClause.ts` line 28
  - Session TTL: `30 * 60 * 1000` (30 min) in `src/server/index.ts` line 47
  - Embed batch size: `100` in `src/ingest/embed.ts` line 6
  - Upsert batch size: `50` in `src/ingest/upsert.ts` line 5
  - Chunker token limits: `MIN_TOKENS=50`, `MAX_TOKENS=2000`, `SPLIT_TARGET=1500`, `OVERLAP=150` in `src/ingest/chunker.ts` lines 6–9
- Files: `src/server/tools/findSpecClause.ts`, `src/server/index.ts`, `src/ingest/embed.ts`, `src/ingest/upsert.ts`, `src/ingest/chunker.ts`
- Impact: Tuning search quality or operational parameters requires finding and editing multiple files. The corpus-miss threshold is particularly sensitive — it directly controls when the `_debug.corpus_miss` flag is set, which is logged and surfaced to callers.
- Fix approach: Introduce a `src/shared/constants.ts` module that exports named constants. Reference from call sites.

**`top_k` has no upper-bound validation:**
- Issue: `src/server/index.ts` line 89 passes `args?.top_k` directly to `findSpecClause` with no maximum cap. `findSpecClause` only clamps values `<= 0`. A caller can pass `top_k: 1000`, causing `match_count: 3000` to be sent to the `match_chunks` RPC, fetching thousands of rows from Supabase and embedding results.
- Files: `src/server/index.ts` (line 89), `src/server/tools/findSpecClause.ts` (line 43, 62)
- Impact: A single malicious or buggy MCP client request can trigger a large Supabase query and slow response. At scale this becomes a denial-of-service vector.
- Fix approach: Add `if (topK > 20) topK = 20;` guard alongside the existing `<= 0` guard in `findSpecClause.ts`.

---

## Security Considerations

**No rate limiting on MCP endpoints:**
- Risk: Any valid API key can issue unlimited requests to `POST /mcp`. Each request triggers an OpenAI embedding API call (billed per token) and a Supabase RPC. There is no per-key request throttle, global concurrency limit, or request queue.
- Files: `src/server/index.ts` (auth middleware at line 119, POST handler at line 135)
- Current mitigation: None. Auth validates the key exists and is not revoked, but imposes no rate constraint.
- Recommendations: Add an express rate-limit middleware (e.g. `express-rate-limit`) keyed on `res.locals.keyId`. A starting budget of 60 requests/minute per key matches typical interactive use. Add a global concurrency cap to avoid OpenAI cost runaway on leaked keys.

**`validateToken` makes a DB round-trip on every request — no caching:**
- Risk: Every single MCP request (including the GET SSE stream and DELETE endpoints) calls `validateToken`, which issues a Supabase `.select()` query. Under load this multiplies DB round-trips and adds ~50–150ms latency to each request.
- Files: `src/server/auth.ts`, `src/server/index.ts` (line 125)
- Current mitigation: None.
- Recommendations: Cache validated token hashes in a short-lived in-process Map (TTL ~5 minutes) keyed by hash. Revocation propagates within the cache window. For stricter revocation, invalidate on `revoked_at` detection.

**Session store is unbounded in-process memory:**
- Risk: The three Maps (`transports`, `sessionKeyIds`, `sessionLastActivity`) at module scope in `src/server/index.ts` grow without limit until the 30-minute TTL cleanup runs. A client that opens sessions without closing them fills these Maps. The cleanup interval runs every 60 seconds, so 60 seconds of aggressive session creation can accumulate many entries before any are reaped.
- Files: `src/server/index.ts` (lines 39–54)
- Current mitigation: TTL-based cleanup at 30-minute idle threshold (line 47).
- Recommendations: Add a hard cap on concurrent sessions (e.g. 1000). Reject new `POST /mcp` without a session ID when cap is reached with HTTP 503.

---

## Test Coverage Gaps

**`upsertChunks` has zero test coverage:**
- What's not tested: batch splitting logic, Supabase upsert error propagation, the `onConflict` key behavior, correct field mapping from `SpecChunk` to DB row shape.
- Files: `src/ingest/upsert.ts` — no corresponding `.test.ts` exists
- Risk: A schema field rename or batch-size change silently breaks ingestion. The upsert conflict resolution key (`spec_id,release,section_number`) cannot be verified without tests.
- Priority: High

**`listSpecs` tool has zero test coverage:**
- What's not tested: RPC success path returning sorted results, RPC error path returning empty array, error logging on failure.
- Files: `src/server/tools/listSpecs.ts` — no corresponding `.test.ts` exists
- Risk: Silent regressions to the `list_specs` tool go undetected. The sort order guarantee is untested.
- Priority: Medium

**`create-key` script has zero test coverage:**
- What's not tested: token format (`3gpp_sk_` prefix + 32 hex bytes), hash insertion, error handling on Supabase failure, CLI argument validation.
- Files: `src/scripts/create-key.ts` — no corresponding `.test.ts` exists
- Risk: Key generation bugs (e.g. wrong prefix, truncated entropy) would only surface in production.
- Priority: Medium

**`parsePdf` function has zero test coverage:**
- What's not tested: the actual PDF parsing pipeline — `getDocument`, `getTextContent`, item filtering (the `'str' in it` check), fontSize extraction from `transform[0]`. Only `fetchPdf` is tested in `src/ingest/pdf.test.ts`.
- Files: `src/ingest/pdf.ts` (lines 29–44), `src/ingest/pdf.test.ts` (tests only `fetchPdf`)
- Risk: PDF parsing regressions (e.g. pdfjs-dist API changes) are not caught. The `any` casts on `it` at lines 36–37 bypass TypeScript safety entirely.
- Priority: High — this is the critical path for all ingestion.

**No real-PDF fixture test exists:**
- What's not tested: End-to-end ingestion pipeline against an actual 3GPP PDF. The design phase marked this as critical. All chunker tests use synthetic `ParsedPage` fixtures with uniform font sizes, which do not capture the heading detection complexity (font size heuristics, mixed-size pages, tables-of-contents, annexes) present in real spec PDFs.
- Files: `src/ingest/chunker.test.ts`, `src/ingest/pdf.test.ts`
- Risk: The `bodyFontSize` heuristic in `src/ingest/chunker.ts` (lines 15–31) could silently misclassify headings on real PDFs, producing malformed chunks that degrade search quality. This cannot be detected with synthetic tests alone.
- Priority: High

**HTTP server endpoints have zero integration test coverage:**
- What's not tested: `POST /mcp` session initialization, `GET /mcp` SSE stream, `DELETE /mcp` termination, auth middleware rejection (missing/invalid tokens), 404 on unknown sessionId.
- Files: `src/server/index.ts` — no integration test file exists
- Risk: Server wiring bugs (e.g. session not stored, wrong HTTP status code) are invisible to CI. The `supertest` package is not installed.
- Priority: Medium

---

## Performance Bottlenecks

**OpenAI client instantiated per `findSpecClause` call:**
- Problem: `new OpenAI({ apiKey: openaiApiKey })` is called inside `findSpecClause` on every tool invocation (line 48 of `src/server/tools/findSpecClause.ts`). Each call creates a new client instance with a new HTTP connection pool.
- Files: `src/server/tools/findSpecClause.ts` (line 48)
- Cause: The `openaiApiKey` is passed as a parameter rather than injecting a shared client instance.
- Improvement path: Create the OpenAI client once at server startup in `src/server/index.ts` and pass it to `findSpecClause`. This reuses the connection pool across requests.

**`match_chunks` SQL function orders by vector distance then re-ranks in application:**
- Problem: The `match_chunks` RPC in `src/db/schema.sql` (line 63) orders by vector distance and returns `match_count` rows. The application then runs `hybridFuse` to re-rank using keyword scores. This means `topK * 3` rows are always fetched from Supabase regardless of keyword relevance, transmitting more data than necessary for high-`top_k` requests.
- Files: `src/db/schema.sql` (lines 56–70), `src/server/tools/findSpecClause.ts` (line 62)
- Cause: Hybrid re-ranking is done in application code rather than inside the SQL function.
- Improvement path: Move the hybrid score computation into the SQL function using a CTE, returning only the top `match_count` rows by final hybrid score. This avoids over-fetching.

---

## Fragile Areas

**`bodyFontSize` heuristic is the single point of failure for all chunking:**
- Files: `src/ingest/chunker.ts` (lines 15–31)
- Why fragile: The entire heading detection pipeline depends on detecting that heading text has `fontSize > bfs` (body font size). `bodyFontSize` returns the modal font size across all pages. If a spec has an unusually text-heavy cover page, TOC, or annex, the modal font could shift, causing body text to be misclassified as headings or vice versa. Real 3GPP PDFs have tables with small text, header/footer text, and figure captions that all affect the modal calculation.
- Safe modification: Any change to `bodyFontSize` or the `isHeading` predicate in `chunkBySection` requires running against at least one real 3GPP PDF and manually inspecting chunk boundaries.
- Test coverage: Only synthetic fixtures — does not catch real-PDF modal-shift failures.

**`logQuery` is fully fire-and-forget with no observability:**
- Files: `src/server/tools/queryLog.ts`
- Why fragile: Query logging failures only emit `console.error`. There is no metric, alert, or retry. If the `query_logs` table fills, is dropped, or Supabase RLS blocks inserts, query logging silently stops with no operator notification.
- Safe modification: Safe to change — does not affect tool response path. But silent log loss makes debugging production query patterns impossible.
- Test coverage: Tested for the happy path and error-suppression, but not for observability of persistent failures.

**Session cleanup interval runs even when there are no sessions:**
- Files: `src/server/index.ts` (lines 44–54)
- Why fragile: The `setInterval` at 60-second cadence iterates all three Maps on every tick regardless of whether any sessions exist. In a low-traffic deployment this is trivial; in a process restart scenario the interval starts immediately at process boot with empty Maps.
- Safe modification: Add an early return when all Maps are empty. Does not affect behavior.
- Test coverage: None.

---

## Dependencies at Risk

**`pdfjs-dist` legacy build path:**
- Risk: `src/ingest/pdf.ts` imports from `pdfjs-dist/legacy/build/pdf.mjs`. The `legacy` build is provided for non-browser environments lacking certain APIs, but is not the primary maintenance target for pdfjs-dist. The import path has changed between major versions.
- Impact: A major pdfjs-dist version bump may break the import path or the `GlobalWorkerOptions.workerSrc = ''` workaround (line 3), requiring investigation to find the new non-worker API surface.
- Migration plan: Pin pdfjs-dist to a minor version range and test the import path explicitly in CI before upgrading.

**`canvas` native dependency:**
- Risk: `canvas` (version `^3.1.0` in `package.json`) is a native Node.js addon that requires build toolchain (Python, node-gyp, libcairo). It is listed as a production dependency but appears to be a transitive requirement of pdfjs-dist for server-side rendering, not a direct application dependency.
- Impact: Docker or CI environments without the native build toolchain will fail `npm install`. This adds deployment complexity.
- Migration plan: Investigate whether `canvas` can be moved to an optional dependency or replaced with a lighter pdfjs-dist configuration that disables canvas rendering.

---

*Concerns audit: 2026-04-24*
