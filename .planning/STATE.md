---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: Ready to execute
stopped_at: Completed 02-02-PLAN.md
last_updated: "2026-04-25T15:19:00.053Z"
progress:
  total_phases: 3
  completed_phases: 1
  total_plans: 10
  completed_plans: 9
  percent: 90
---

# Project State

## Status

Phase: 2
Started: 2026-04-24

## Project Reference

See: .planning/PROJECT.md

**Core value:** Engineers can retrieve a verbatim, citable 3GPP spec clause from inside their AI coding tool in under 3 seconds — without leaving, without guessing, and without paraphrasing.

**Current focus:** Phase 02 — corpus-and-features

## Phase Progress

| Phase | Name | Status | Completed |
|-------|------|--------|-----------|
| 1 | Validation | Complete | 2026-04-25 |
| 2 | Corpus and Features | In Progress | - |
| 3 | Internal Rollout | Not started | - |

## Current Position

Phase: 02 (corpus-and-features) — EXECUTING
Plan: 4 of 4

- **Active phase:** 02-corpus-and-features (in progress)
- **Active plan:** None — 02-01, 02-02, 02-03 finished; only 02-04 remains
- **Blocking issues:** None

## Performance Metrics

| Phase | Plan | Duration | Tasks | Files |
|-------|------|----------|-------|-------|
| 01-validation | 01 | 8min | 2 | 5 |
| 01-validation | 03 | 8min | 2 | 5 |
| 01-validation | 04 | 15min | 2 | 4 |
| 01-validation | 05 | 30min | 2 | 6 |
| 01-validation | 06 | 45min | 3 | 1 |
| 02-corpus-and-features | 01 | 5min | 2 | 8 |
| 02-corpus-and-features | 03 | 5min | 2 | 3 |
| 02-corpus-and-features | 02 | 2min | 2 | 5 |

## Accumulated Context

### Key Decisions Logged

- Phase 1 must complete before any corpus expansion — chunking heuristic (`bodyFontSize`) has never run against real ETSI PDFs; a poisoned corpus requires full re-ingestion
- `max_score` must be stored in `query_logs` before the first real query — the 0.75 threshold is a placeholder and recalibration requires raw float data
- `canvas` moved to `optionalDependencies` is a Railway deploy blocker; must be resolved in Phase 1 before any deploy attempt
- `@modelcontextprotocol/sdk` upgrade from 1.12.1 → 1.29.0 is a security fix (cross-client data leakage) and a hard breaking rename (`.reject()` → `.decline()`); mandatory in Phase 1
- FindSpecClauseResponse flattened: corpus_miss and max_score at top level (no _debug) for MCP client compatibility — completed in 01-01
- Math.max(range, 0.01) guard in hybridFuse prevents silent score collapse on spec-specific queries — completed in 01-01
- suggestion field emitted only on corpus_miss:true to avoid noise in high-confidence results — completed in 01-01
- logQuery parameter order: apiKeyId (5th) before maxScore (6th) — matches index.ts call sites and DB column insert ordering — completed in 01-03
- SSE keep-alive at 30s interval on GET /mcp — half of Railway 60s proxy timeout, cleared on connection close to prevent interval leak — completed in 01-03
- OBS-03 startup probe is non-fatal: console.warn on failure, server continues — write path verified at startup without blocking traffic — completed in 01-03
- Fake timers required for retry tests — real setTimeout delays (2+4+8s) exceed vitest 5s default timeout — completed in 01-04
- onRetry callback on embedChunks propagates retry events to pipeline logger without coupling embed module to console — matches DI pattern — completed in 01-04
- Attach rejection handler before vi.runAllTimersAsync() in throws test to avoid unhandled rejection warning in vitest — completed in 01-04
- Dynamic import inside test body defers loadConfig() — prevents test suite crash when env vars are absent — completed in 01-05
- describe.skipIf at suite level for integration tests — cleaner skip reporting and prevents credential exposure in CI — completed in 01-05
- OBS-03 integration test uses insert+delete probe — verifies write path without leaving test data in production tables — completed in 01-05
- Health test skips gracefully when server not running — fetch error caught, prevents suite failure in CI without live server — completed in 01-05
- Pipeline test lower bound corrected to 10: TS29272 produces 38 chunks empirically — pre-validation estimate of 50 was too conservative — completed in 01-05
- Default port changed 3000 to 3050 in config.ts — avoids local conflicts; GET /health confirmed at localhost:3050 — completed in 01-05
- railway.toml uses node dist/server/index.js as startCommand — avoids npm wrapper overhead and keeps startup fast — completed in 01-06
- SSE keep-alive at 30s interval confirmed effective through Railway 60s proxy timeout in production at 92s idle — CORP-03 satisfied — completed in 01-06
- Railway secrets stored in encrypted variable store, not railway.toml — T-06-01 Information Disclosure mitigated — completed in 01-06
- Rate limiter in dedicated rateLimit.ts (not inline in index.ts) — keeps server entry focused on routing — completed in 02-01
- validateTokenCached uses SHA-256 hash as cache key — raw token never in process memory; consistent with DB storage model — completed in 02-01
- VITEST guard on app.listen prevents port binding during test imports — cleaner than startServer() refactor — completed in 02-01
- supertest installed as devDependency for end-to-end HTTP-level session cap test in index.test.ts — completed in 02-01
- curl-check.ts is a standalone pre-ingest validator (not wired into ingest) — operator runs it manually before npm run ingest; AbortSignal.timeout(10_000) prevents hangs — completed in 02-03
- TS 29.274 @ 19.4.0 was the only exact duplicate in the 24-entry user-provided list; 23 new entries added, corpus expanded to 26 total — completed in 02-03
- corpus supports multiple releases of the same specId — TS 29.060 (Rel-17.4.0 + Rel-19.0.0) and TS 29.272 (Rel-17.5.0 + Rel-19.3.0) both present — completed in 02-03
- .like() (case-sensitive) used for section_number prefix match in getSpecSection — section numbers are ASCII-only decimals; ERROR_MESSAGES record in findSpecClause.ts kept exhaustive over updated ToolError union by adding NOT_FOUND entry — completed in 02-02

### Known Risks

- `bodyFontSize` modal heuristic is the single largest quality risk — must be empirically validated on real ETSI PDFs in Phase 1 before expanding to full corpus
- `hybridFuse` min-max normalization risk RESOLVED — Math.max(range, 0.01) guard applied in 01-01

### Todos

- None active — max_score column migration completed in 01-02; server wiring completed in 01-03

## Session Continuity

**Last updated:** 2026-04-25 — 02-02 complete; get_spec_section tool live, 3 MCP tools now registered
**Stopped at:** Completed 02-02-PLAN.md
**Next action:** Execute 02-04 (README + CORPUS.md — final plan of phase 2)
