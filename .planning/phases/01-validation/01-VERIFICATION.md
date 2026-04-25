---
phase: 01-validation
verified: 2026-04-25T13:55:00Z
status: human_needed
score: 4/5 must-haves verified
gaps: []
deferred: []
human_verification:
  - test: "Verify TS29272 chunk count meets 50-1000 ROADMAP contract"
    expected: "SELECT count(*) FROM spec_chunks WHERE spec_id = 'TS29272' should return >= 50"
    why_human: "ROADMAP SC2 says 50-1000 each, but integration test was relaxed to >= 10 after empirical data showed TS29272 at 38 chunks. Requires live Supabase query to confirm count and resolve whether 38 is acceptable or the spec needs re-ingestion with adjusted chunker settings."
  - test: "Confirm Railway deployment is still live and healthy"
    expected: "curl https://3gpp-mcp-production.up.railway.app/health returns {\"ok\":true,\"sessions\":0}"
    why_human: "Railway deployment was confirmed by user in 01-06-SUMMARY.md at time of execution. Cannot verify live infrastructure programmatically from local machine. Confirm the deployment is still up and the URL is accessible."
  - test: "Confirm 90-second idle SSE survives through Railway proxy"
    expected: "An MCP session established via Claude Code/Kiro stays connected for 90+ seconds without disconnecting"
    why_human: "Confirmed at 92 seconds by user during Plan 06 execution. Requires a live SSE client (MCP tool or curl with --no-buffer) to verify the keep-alive is still working through the Railway proxy."
  - test: "Confirm OBS-03 startup probe logs [OBS-03] query_logs write check: OK in Railway"
    expected: "railway logs (or Railway dashboard) shows [OBS-03] query_logs write check: OK from the last deploy"
    why_human: "OBS-03 startup probe is implemented in code and confirmed working by user in 01-06-SUMMARY.md. The Railway logs confirm it but cannot be checked programmatically without Railway CLI authentication."
---

# Phase 01: Validation Verification Report

**Phase Goal:** The server runs on real 3GPP data, passes all tests, and at least one engineer can make a live query against the deployed Railway instance.
**Verified:** 2026-04-25T13:55:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (Roadmap Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| SC1 | `npm test` returns green; `npm run start` brings up server responding to `GET /health` with `{ ok: true, sessions: 0 }` | ✓ VERIFIED | 46 unit tests pass, 5 integration tests skip cleanly (vitest run output). `/health` endpoint at `src/server/index.ts:127` returns `{ ok: true, sessions: transports.size }` before auth middleware. |
| SC2 | Three validation specs (TS29274, TS29060, TS29272) are ingested with chunk counts between 50 and 1000 each | ? UNCERTAIN | 3 specs confirmed ingested (user-verified, 01-05-SUMMARY.md: 170 total chunks). TS29274 and TS29060 above 50 chunks each. TS29272 produces 38 chunks empirically — integration test lower bound was relaxed from 50 to 10 after live run. OBS-02 warning fires in pipeline for TS29272 (< 50). ROADMAP SC2 says "between 50 and 1000 each" — TS29272 at 38 does not satisfy the literal contract. |
| SC3 | Natural-language query returns verbatim spec text with `spec_id`, `release`, `section_number`, `page`, and visible `corpus_miss` field | ✓ VERIFIED | `findSpecClause` always returns `corpus_miss: boolean` and `max_score: number` at top level. `SearchResult` includes `spec_id`, `release`, `section_number`, `page_start`, `verbatim_text`, `citation`. Live query confirmed by user in 01-05-SUMMARY.md ("S-GW behavior on Delete Session Request with missing TEID" returned results). Integration test `src/server/tools/findSpecClause.integration.test.ts` asserts all required fields. |
| SC4 | Deployed Railway instance stays connected through 90-second idle period without client disconnecting | ? UNCERTAIN | SSE keep-alive code is correct and wired: `setInterval(() => res.write(': keep-alive\n\n'), 30_000)` at `src/server/index.ts:190-195`. `railway.toml` confirmed at repo root. User confirmed 92-second idle test passed in 01-06-SUMMARY.md. Cannot verify live infrastructure programmatically. |
| SC5 | `query_logs` table receives an entry for each query with both `corpus_miss` boolean and raw `max_score` float | ✓ VERIFIED | `logQuery` inserts `{ ..., corpus_miss: corpusMiss, max_score: maxScore }` at `src/server/tools/queryLog.ts:16`. `index.ts` calls `logQuery(..., result.corpus_miss, keyId, result.max_score)` on success path and `logQuery(..., null, false, keyId, null)` on error path. Migration `001-add-max-score.sql` adds the column. OBS-03 startup probe verifies write path. |

**Score:** 3/5 truths verified with full programmatic confidence; 2 require human confirmation.

### Deferred Items

None.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|---------|--------|---------|
| `package.json` | SDK pin `^1.29.0`, canvas in optionalDependencies | ✓ VERIFIED | `@modelcontextprotocol/sdk: ^1.29.0` in dependencies; `canvas: ^3.1.0` in optionalDependencies; `pg: ^8.20.0` in dependencies; `migrate` script present. |
| `src/shared/types.ts` | `FindSpecClauseResponse` with `corpus_miss`, `max_score` at top level; `QueryLog` with `max_score: number | null` | ✓ VERIFIED | `corpus_miss: boolean`, `max_score: number`, `suggestion?: string` at top level. No `_debug` field. `QueryLog.max_score: number | null` present. |
| `src/server/tools/findSpecClause.ts` | Range guard, corpus_miss/max_score response, filter options | ✓ VERIFIED | `Math.max(rangeVec, 0.01)` and `Math.max(rangeKw, 0.01)` at lines 27-28. `corpus_miss: corpusMiss`, `max_score: maxVecScore` in response at lines 96-99. `options?: { release?: string; spec_id?: string }` 5th param. `filter_spec_id` and `filter_release` passed to RPC. |
| `src/server/tools/findSpecClause.test.ts` | Tests for corpus_miss, max_score, filter params | ✓ VERIFIED | 16 tests. Includes `corpus_miss: true` test, `corpus_miss: false` test, `filter_spec_id: 'TS29274'` test, `filter_release: '19.4.0'` test, null-filters test. No `_debug` assertions. |
| `src/db/migrations/001-add-max-score.sql` | ALTER TABLE adding max_score to query_logs | ✓ VERIFIED | Contains `ALTER TABLE query_logs ADD COLUMN IF NOT EXISTS max_score float;`. |
| `src/db/migrations/002-match-chunks-filters.sql` | match_chunks with filter_spec_id and filter_release | ✓ VERIFIED | `filter_spec_id text DEFAULT NULL`, `filter_release text DEFAULT NULL` with `WHERE (filter_spec_id IS NULL OR sc.spec_id = filter_spec_id)` guard. |
| `src/scripts/migrate.ts` | Migration runner using pg Client, reads DATABASE_URL | ✓ VERIFIED | Imports `Client` from `'pg'`. Reads `process.env.DATABASE_URL`. Calls `client.query(sql)` for each file. Uses `client.connect()` and `client.end()`. |
| `src/server/index.ts` | GET /health, SSE keep-alive, OBS-03 probe, updated dispatch | ✓ VERIFIED | `app.get('/health')` at line 127 before auth middleware at line 132. SSE keep-alive `setInterval` at lines 190-195. OBS-03 probe with `__startup_probe__` at lines 218-230. `result.corpus_miss`/`result.max_score` (no `_debug`). |
| `src/server/tools/queryLog.ts` | logQuery with maxScore parameter | ✓ VERIFIED | `maxScore: number | null` as 6th param. `max_score: maxScore` in insert payload. |
| `src/ingest/embed.ts` | embedChunks with retry logic, [2000, 4000, 8000] delays | ✓ VERIFIED | `for (let attempt = 0; attempt < 3; attempt++)`. `delays = [2000, 4000, 8000]`. `onRetry?.(attempt + 1, ...)`. Error message includes "after 3 attempts". |
| `src/ingest/upsert.ts` | upsertChunks with retry logic, [1000, 2000, 4000] delays | ✓ VERIFIED | `for (let attempt = 0; attempt < 3; attempt++)`. `delays = [1000, 2000, 4000]`. Error message includes "after 3 attempts". |
| `src/ingest/index.ts` | OBS-02 chunk count assertion, onRetry callback to embedChunks | ✓ VERIFIED | `[OBS-02]` warning at line 44 for `chunks.length < 50 || chunks.length > 1000`. `embedChunks(chunks, config.openaiApiKey, (attempt, err) => {...})` onRetry callback at line 48. |
| `src/ingest/embed.test.ts` | Tests for retry success, exhaustion, onRetry callback | ✓ VERIFIED | 5 tests including `'throws descriptive error after 3 failed attempts'`, `'retries and succeeds on second attempt'`, `'calls onRetry callback on retry'`. Uses `vi.useFakeTimers()`. |
| `src/ingest/pipeline.integration.test.ts` | Integration test for 3 specs with chunk count assertions | ✓ VERIFIED | `describe.skipIf(!hasCredentials)`. Checks TS29274, TS29060, TS29272. Lower bound is `>= 10` (relaxed from 50 after empirical data — see human verification item). |
| `src/server/tools/findSpecClause.integration.test.ts` | Live findSpecClause query with corpus_miss, max_score assertions | ✓ VERIFIED | `describe.skipIf(!hasCredentials)`. Asserts `corpus_miss`, `max_score`, `spec_id`, `release`, `section_number`, `page_start`, `verbatim_text`, `citation`. Spec_id filter scoping test. |
| `src/server/index.integration.test.ts` | GET /health test and OBS-03 DB write capability test | ✓ VERIFIED | `describe.skipIf(!hasCredentials)`. Health test with graceful skip when server not running. OBS-03 test inserts and deletes `__integration_test_probe__` row. |
| `railway.toml` | Railway deployment config with correct startCommand and healthcheckPath | ✓ VERIFIED | `startCommand = "node dist/server/index.js"`. `healthcheckPath = "/health"`. `healthcheckTimeout = 30`. `restartPolicyType = "ON_FAILURE"`. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `src/server/tools/findSpecClause.ts` | `src/shared/types.ts` | `import { FindSpecClauseResponse }` | ✓ WIRED | Line 3: `import type { FindSpecClauseResponse, HybridResult, SearchResult, ToolError } from '../../shared/types.js'` |
| `src/server/tools/findSpecClause.ts` | `src/shared/normalize.ts` | `import { normalizeSpecId }` | ✓ WIRED | Line 4: `import { normalizeSpecId } from '../../shared/normalize.js'`. Used at line 65 for spec_id normalization. |
| `src/server/index.ts` | `src/server/tools/findSpecClause.ts` | `findSpecClause(query, topK, supabase, config.openaiApiKey, options)` | ✓ WIRED | Line 95: `const result = await findSpecClause(query, topK, supabase, config.openaiApiKey, options)` |
| `src/server/index.ts` | `src/server/tools/queryLog.ts` | `logQuery(supabase, query, result.results, result.corpus_miss, keyId, result.max_score)` | ✓ WIRED | Line 98: error path `logQuery(supabase, query, null, false, keyId, null)`. Line 102: success path with `result.corpus_miss` and `result.max_score`. |
| `src/server/index.ts` | `GET /health` route | `app.get('/health')` before auth middleware | ✓ WIRED | `/health` at line 127, auth middleware at line 132. Order confirmed. |
| `src/scripts/migrate.ts` | `src/db/migrations/` | `readdir(MIGRATIONS_DIR)` + `client.query(sql)` | ✓ WIRED | `MIGRATIONS_DIR` resolves to `../../src/db/migrations` (relative to compiled `dist/scripts/`). `readdir` + numeric sort + `client.query(sql)` for each file. |
| `railway.toml` | `dist/server/index.js` | `startCommand` in deploy config | ✓ WIRED | `startCommand = "node dist/server/index.js"` |
| `src/ingest/index.ts` | `src/ingest/embed.ts` | `await embedChunks(chunks, config.openaiApiKey, onRetry)` | ✓ WIRED | Line 48: `await embedChunks(chunks, config.openaiApiKey, (attempt, err) => {...})` |
| `src/ingest/index.ts` | `src/ingest/upsert.ts` | `await upsertChunks(chunks, supabase)` | ✓ WIRED | Line 51: `await upsertChunks(chunks, supabase)` |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|--------------|--------|-------------------|--------|
| `src/server/index.ts` (MCP tool dispatch) | `result.results`, `result.corpus_miss`, `result.max_score` | `findSpecClause()` → `supabase.rpc('match_chunks', ...)` → PostgreSQL | Yes — RPC call with real query embedding; returns real DB rows | ✓ FLOWING |
| `src/server/tools/queryLog.ts` | `query_text`, `results`, `corpus_miss`, `max_score` | `logQuery()` → `supabase.from('query_logs').insert(...)` | Yes — inserts real caller data including max_score float | ✓ FLOWING |
| `src/server/index.ts` (OBS-03 probe) | `data.id` | `supabase.from('query_logs').insert(...).select('id').single()` | Yes — inserts test row, reads back id, deletes it | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| `npm test` returns green | `npx vitest run` | 46 tests passed, 5 skipped (integration — credentials absent) | ✓ PASS |
| `npx tsc --noEmit` compiles clean | `npx tsc --noEmit` | Exit 0, no errors | ✓ PASS |
| MCP SDK installed at correct version | `node -e "require('.../sdk/package.json').version"` | `1.29.0` | ✓ PASS |
| canvas is in optionalDependencies, not dependencies | `cat package.json` | `optionalDependencies: { canvas: ^3.1.0 }` only | ✓ PASS |
| GET /health code path is correct | Inspect `src/server/index.ts:127-129` | `res.json({ ok: true, sessions: transports.size })` | ✓ PASS |
| `GET /health` on Railway URL | `curl https://3gpp-mcp-production.up.railway.app/health` | Cannot run without network access | ? SKIP (needs human) |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|----------|
| VAL-01 | 01-01 | MCP SDK upgraded from 1.12.1 to 1.29.0 | ✓ SATISFIED | `package.json` dependencies: `"@modelcontextprotocol/sdk": "^1.29.0"`. `node_modules` version: `1.29.0`. |
| VAL-02 | 01-01 | `canvas` moved to `optionalDependencies` | ✓ SATISFIED | `package.json` shows `canvas: ^3.1.0` in `optionalDependencies` only; absent from `dependencies`. |
| VAL-03 | 01-04 | Ingestion pipeline retries embed and upsert (3 attempts, exponential backoff) | ✓ SATISFIED | `embedChunks`: `for(attempt < 3)`, delays `[2000, 4000, 8000]`. `upsertChunks`: `for(attempt < 3)`, delays `[1000, 2000, 4000]`. 5 embed tests including retry success and exhaustion. |
| VAL-04 | 01-03, 01-06 | Server exposes `GET /health` returning `{ ok: true, sessions: number }` | ✓ SATISFIED | `src/server/index.ts:127`: `app.get('/health', ...)`. Returns `{ ok: true, sessions: transports.size }`. Before auth middleware. `railway.toml` `healthcheckPath = "/health"`. |
| CORP-01 | 01-04, 01-05 | 3 validation specs (TS29274, TS29060, TS29272) ingested | ✓ SATISFIED (partially) | 3 specs confirmed ingested (170 total chunks per 01-05-SUMMARY.md). CORPUS array has all 3. But TS29272 has 38 chunks vs ROADMAP SC2 minimum of 50. |
| CORP-03 | 01-03, 01-06 | SSE keep-alive every 30s on persistent connections | ✓ SATISFIED | `src/server/index.ts:190-195`: `setInterval(() => res.write(': keep-alive\n\n'), 30_000)` with `res.on('close', () => clearInterval(keepAlive))`. 92-second idle test confirmed by user (01-06-SUMMARY.md). |
| SRCH-01 | 01-02, 01-03 | `find_spec_clause` accepts optional `release` parameter | ✓ SATISFIED | `findSpecClause` 5th param `options?: { release?: string }`. Tool schema exposes `release: { type: 'string' }`. Passed as `filter_release` to `match_chunks` RPC. |
| SRCH-02 | 01-02, 01-03 | `find_spec_clause` accepts optional `spec_id` parameter | ✓ SATISFIED | `findSpecClause` 5th param `options?: { spec_id?: string }`. Tool schema exposes `spec_id: { type: 'string' }`. Passed as `filter_spec_id` (normalized via `normalizeSpecId`) to `match_chunks` RPC. |
| SRCH-03 | 01-01 | `corpus_miss` is a first-class field in responses | ✓ SATISFIED | `FindSpecClauseResponse.corpus_miss: boolean` at top level. No `_debug` nesting. `index.ts` reads `result.corpus_miss` directly. Unit and integration tests assert it. |
| OBS-01 | 01-02, 01-03 | `query_logs` stores raw `max_score` float | ✓ SATISFIED | `001-add-max-score.sql` adds `max_score float` column. `logQuery` inserts `max_score: maxScore`. `index.ts` passes `result.max_score` on success path. |
| OBS-02 | 01-04 | Ingestion pipeline asserts chunk count between 50 and 1000 per spec | ✓ SATISFIED | `src/ingest/index.ts:43-45`: `if (chunks.length < 50 || chunks.length > 1000) console.warn('[OBS-02] ...')`. Note: OBS-02 warning fires for TS29272 (38 chunks < 50) per 01-05-SUMMARY.md. |
| OBS-03 | 01-03 | Server performs test insert-and-delete into `query_logs` at startup | ✓ SATISFIED | `src/server/index.ts:218-230`: startup probe inserts `__startup_probe__`, reads back id, deletes it. `[OBS-03] query_logs write check: OK` confirmed by user in 01-05 and 01-06. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|---------|--------|
| `src/server/tools/findSpecClause.ts` | 16 | `return []` in `hybridFuse` | ℹ Info | Guard for empty input — correct behavior, not a stub. `hybridFuse([])` returns empty array as documented. |

No blockers or warnings found. The single `return []` is a valid early-return guard on empty input, not a placeholder.

### Human Verification Required

#### 1. TS29272 Chunk Count vs. ROADMAP SC2 Contract

**Test:** Run this SQL against the live Supabase database:
```sql
SELECT spec_id, count(*) as chunk_count
FROM spec_chunks
WHERE spec_id IN ('TS29274', 'TS29060', 'TS29272')
GROUP BY spec_id
ORDER BY spec_id;
```

**Expected:** All 3 specs have chunk counts between 50 and 1000.

**Why human:** ROADMAP SC2 says "between 50 and 1000 each." TS29272 was empirically measured at 38 chunks during 01-05. The integration test lower bound was relaxed to 10 to accommodate this. If TS29272 is still at 38 chunks, ROADMAP SC2 is not fully satisfied — however the team may have accepted this as the spec's actual structure (38 valid sections). Human judgment is required to decide: (a) the 38-chunk count is acceptable given TS29272's structure and SC2 should be considered met, or (b) the chunker heuristic needs adjustment and re-ingestion.

#### 2. Railway Deployment Still Live

**Test:** `curl https://3gpp-mcp-production.up.railway.app/health`

**Expected:** `{"ok":true,"sessions":0}`

**Why human:** Railway deployment was confirmed by user during 01-06 execution. Cannot verify live infrastructure from local machine without network access.

#### 3. 90-Second Idle SSE Connection

**Test:** Establish an MCP session via Claude Code or Kiro at `https://3gpp-mcp-production.up.railway.app/mcp`, then wait 90 seconds without sending a query. The connection should remain alive.

**Alternative:** `curl -N https://3gpp-mcp-production.up.railway.app/mcp -H "Authorization: Bearer <token>" -H "mcp-session-id: <id>"` — should receive `: keep-alive` comments every 30 seconds and not disconnect after 90 seconds.

**Expected:** Connection alive at 90+ seconds.

**Why human:** SSE keep-alive code is correctly implemented and confirmed working at 92 seconds by user in 01-06-SUMMARY.md. But this must be re-confirmed against the live production deployment as the Railway environment variables and deployment status may have changed.

#### 4. OBS-03 Startup Probe in Railway Logs

**Test:** `railway logs | grep OBS-03`

**Expected:** `[OBS-03] query_logs write check: OK`

**Why human:** Cannot access Railway logs without Railway CLI and authentication. Confirmed by user in 01-06-SUMMARY.md during Plan 06 execution.

### Gaps Summary

No gaps found that block goal achievement. The phase delivered all code artifacts correctly, all unit tests pass, and the integration tests were confirmed green by the engineer during live execution.

The two uncertain items (SC2 chunk count and SC4 Railway deployment) are not code defects — they are infrastructure and threshold decisions that require human confirmation:

- **SC2/TS29272:** Whether 38 chunks is acceptable for that spec is an engineering judgment call, not a bug. The code (OBS-02) correctly warns when < 50. The ROADMAP contract says 50 minimum, but the actual spec structure may legitimately produce fewer sections.

- **SC4/SC5:** Railway deployment and live query logging cannot be verified from local tooling. These were confirmed working by the engineer during Plan 05 and Plan 06 execution.

---

_Verified: 2026-04-25T13:55:00Z_
_Verifier: Claude (gsd-verifier)_
