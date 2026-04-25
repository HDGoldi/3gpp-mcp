---
phase: 01-validation
plan: 03
subsystem: api
tags: [express, mcp, supabase, sse, health-endpoint, query-logging, search-filters]

# Dependency graph
requires:
  - phase: 01-validation/01-01
    provides: "FindSpecClauseResponse flattened type (corpus_miss, max_score at top level), hybridFuse range guard"
  - phase: 01-validation/01-02
    provides: "query_logs migration with max_score column, match_chunks RPC with filter_spec_id/filter_release params"
provides:
  - "GET /health endpoint returning { ok, sessions } without auth (VAL-04)"
  - "SSE keep-alive every 30s on GET /mcp to prevent Railway proxy timeout (D-11, CORP-03)"
  - "findSpecClause accepts optional release and spec_id filter params (SRCH-01, SRCH-02)"
  - "logQuery stores max_score in query_logs on every query (OBS-01)"
  - "OBS-03 startup probe: insert+delete on query_logs at server startup"
  - "find_spec_clause tool schema exposes release and spec_id optional params to MCP clients"
affects:
  - 01-04
  - 02-corpus
  - deploy

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Health endpoint before auth middleware — unauthenticated operational metadata"
    - "SSE keep-alive with setInterval/clearInterval on res.on('close') for Railway proxy compatibility"
    - "Startup probe: insert+delete test row to verify write path before accepting traffic"
    - "Filter options passed as optional 5th arg to findSpecClause; RPC params always explicit (null when absent)"

key-files:
  created: []
  modified:
    - src/server/index.ts
    - src/server/tools/queryLog.ts
    - src/server/tools/queryLog.test.ts
    - src/server/tools/findSpecClause.ts
    - src/server/tools/findSpecClause.test.ts

key-decisions:
  - "logQuery parameter order: apiKeyId (5th) before maxScore (6th) — matches index.ts call sites and aligns with DB column ordering in insert payload"
  - "SSE keep-alive interval set to 30s (Railway proxy timeout is 60s) — cleared on res.on('close') to prevent interval leak"
  - "OBS-03 probe uses fixed '__startup_probe__' string with null api_key_id and immediately deletes the row — no user-controllable input (T-03-04 mitigated)"
  - "_warn forwarded in find_spec_clause payload — was missing from index.ts before this plan"

patterns-established:
  - "Health endpoint pattern: app.get('/health') before app.use('/mcp') auth middleware"
  - "SSE keep-alive pattern: setInterval in GET /mcp, cleared on connection close"
  - "Startup probe pattern: try/catch insert+delete with console.warn on failure (non-fatal)"

requirements-completed: [VAL-04, CORP-03, SRCH-01, SRCH-02, OBS-01, OBS-03]

# Metrics
duration: 8min
completed: 2026-04-25
---

# Phase 01 Plan 03: Server Wiring Summary

**GET /health, SSE keep-alive, release/spec_id search filters, max_score query logging, and OBS-03 startup probe wired into Express server**

## Performance

- **Duration:** 8 min
- **Started:** 2026-04-25T10:10:00Z
- **Completed:** 2026-04-25T10:18:28Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- Unauthenticated `GET /health` endpoint returns `{ ok: true, sessions: N }` before auth middleware
- SSE keep-alive comment written every 30s on `GET /mcp` to prevent Railway 60s proxy timeout
- `findSpecClause` now accepts optional `release` and `spec_id` filter options, normalized via `normalizeSpecId` and passed as explicit RPC params
- `logQuery` stores `max_score` in every query_logs row; parameter order fixed (apiKeyId 5th, maxScore 6th)
- OBS-03 startup probe runs insert+delete on `query_logs` at `app.listen` to verify write path before traffic
- `_warn` field now forwarded in `find_spec_clause` MCP payload (was silently dropped before this plan)

## Task Commits

Each task was committed atomically:

1. **Task 1: Update queryLog + findSpecClause filter params + tests** - `039cc45` (feat)
2. **Task 2: Server wiring — health, SSE keep-alive, OBS-03 probe, tool schema, dispatch** - `5079497` (feat)

**Plan metadata:** (docs commit — see below)

## Files Created/Modified
- `src/server/index.ts` — Added GET /health, SSE keep-alive, filter schema params, updated dispatch (options, logQuery order, _warn), OBS-03 startup probe
- `src/server/tools/queryLog.ts` — Reordered params: apiKeyId now 5th, maxScore now 6th
- `src/server/tools/queryLog.test.ts` — Updated call sites to new parameter order; max_score: 0.85 assertion
- `src/server/tools/findSpecClause.ts` — Added options param, normalizeSpecId import, filter_spec_id/filter_release in RPC call
- `src/server/tools/findSpecClause.test.ts` — Added 3 new tests for filter_spec_id, filter_release, and null-filter pass-through

## Decisions Made
- `logQuery` parameter order changed to `(supabase, queryText, results, corpusMiss, apiKeyId, maxScore)` — puts apiKeyId before maxScore to match the DB column insert order and index.ts call patterns
- SSE keep-alive at 30s interval (half of Railway's 60s proxy timeout) for safety margin
- OBS-03 probe is non-fatal: logs `console.warn` and continues if write check fails — server still starts
- `_warn` forwarded to MCP payload (plan spec required it; was missing from original index.ts)

## Deviations from Plan

**1. [Rule 2 - Missing Critical] Forwarded `result._warn` to MCP payload**
- **Found during:** Task 2 (index.ts dispatch update)
- **Issue:** The original `index.ts` included `result.suggestion` in the payload but silently dropped `result._warn`. The plan explicitly required `_warn` to be forwarded; omitting it would hide terse-query warnings from MCP clients.
- **Fix:** Added `if (result._warn) payload._warn = result._warn;` before the suggestion check.
- **Files modified:** src/server/index.ts
- **Verification:** TypeScript compiles cleanly; `_warn` is part of `FindSpecClauseResponse` interface.
- **Committed in:** `5079497` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (Rule 2 — missing critical field forwarding)
**Impact on plan:** Necessary for correctness — terse-query warnings were being silently swallowed. No scope creep.

## Issues Encountered
None — both tasks executed cleanly.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- All Phase 1 server-side features are complete
- Server is ready for end-to-end validation (01-04): real Supabase connection, real OpenAI embedding, live query test
- `GET /health` available for Railway health check configuration
- OBS-03 probe will verify query_logs write path at first startup after migration is applied

---
*Phase: 01-validation*
*Completed: 2026-04-25*

## Self-Check: PASSED
- FOUND: .planning/phases/01-validation/01-03-SUMMARY.md
- FOUND: src/server/index.ts
- FOUND: src/server/tools/queryLog.ts
- FOUND: src/server/tools/findSpecClause.ts
- FOUND commit: 039cc45 (Task 1)
- FOUND commit: 5079497 (Task 2)
