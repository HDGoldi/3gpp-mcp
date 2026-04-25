---
phase: 01-validation
plan: 04
subsystem: ingest
tags: [openai, supabase, retry, exponential-backoff, observability]

# Dependency graph
requires:
  - phase: 01-validation/01-01
    provides: SpecChunk types and hybridFuse guard
  - phase: 01-validation/01-03
    provides: server startup probe and session management
provides:
  - embedChunks with 3-attempt exponential backoff [2000, 4000, 8000]ms and onRetry callback
  - upsertChunks with 3-attempt exponential backoff [1000, 2000, 4000]ms
  - OBS-02 chunk count range assertion (50-1000) in ingestion pipeline
affects: [02-corpus, ingest-pipeline, observability]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Retry loop: for (let attempt = 0; attempt < 3; attempt++) with delays array and break on success"
    - "TDD with vi.useFakeTimers() for async retry tests — attach rejection handler before running timers"

key-files:
  created: []
  modified:
    - src/ingest/embed.ts
    - src/ingest/upsert.ts
    - src/ingest/index.ts
    - src/ingest/embed.test.ts

key-decisions:
  - "Fake timers required for retry tests — real setTimeout delays (2+4+8s) exceed vitest 5s default timeout"
  - "Attach rejection handler before vi.runAllTimersAsync() to avoid unhandled rejection warning in throws test"
  - "onRetry callback on embedChunks propagates retry events to pipeline logger without coupling embed module to console"

patterns-established:
  - "Retry pattern: delays array + for(attempt < 3) + break on success + throw after attempt===2"
  - "TDD fake timer pattern: vi.useFakeTimers in beforeEach, vi.useRealTimers in afterEach, vi.runAllTimersAsync() per test"

requirements-completed: [VAL-03, OBS-02, CORP-01]

# Metrics
duration: 15min
completed: 2026-04-25
---

# Phase 01 Plan 04: Ingest Retry and Observability Summary

**embedChunks and upsertChunks hardened with 3-attempt exponential backoff; OBS-02 chunk count range assertion added to ingestion pipeline**

## Performance

- **Duration:** ~15 min
- **Started:** 2026-04-25T12:21:00Z
- **Completed:** 2026-04-25T12:23:50Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments

- embedChunks retries each batch up to 3 times with [2000, 4000, 8000]ms exponential backoff; accepts optional onRetry callback
- upsertChunks retries each batch up to 3 times with [1000, 2000, 4000]ms exponential backoff
- Ingestion pipeline emits OBS-02 warning when chunk count is outside 50-1000 range
- embedChunks called with onRetry logger in index.ts so retry events appear in pipeline output
- 5 embed tests covering batch grouping, embedding population, retry exhaustion, retry success, and onRetry callback

## Task Commits

Each task was committed atomically:

1. **Task 1: Add retry logic to embedChunks + upsertChunks (VAL-03) + update embed tests** - `279217e` (feat)
2. **Task 2: Add chunk count assertion to ingestion pipeline (OBS-02)** - `ee69f4e` (feat)

**Plan metadata:** (docs commit — see below)

## Files Created/Modified

- `src/ingest/embed.ts` - Added 3-attempt retry loop with [2000, 4000, 8000]ms delays and onRetry callback parameter
- `src/ingest/upsert.ts` - Added 3-attempt retry loop with [1000, 2000, 4000]ms delays
- `src/ingest/index.ts` - Added OBS-02 chunk count assertion and onRetry callback passed to embedChunks
- `src/ingest/embed.test.ts` - Updated error message test, added retry success test, onRetry callback test; uses vi.useFakeTimers()

## Decisions Made

- Used `vi.useFakeTimers()` with `vi.runAllTimersAsync()` to keep retry tests fast — real delays (2+4+8=14s per exhaustion test) exceed vitest's 5s default timeout
- Attach rejection handler before `vi.runAllTimersAsync()` in the "throws after 3 attempts" test to avoid unhandled rejection warning from vitest
- `onRetry` callback on `embedChunks` is the right seam for pipeline logging rather than hardcoding `console.log` inside the embed module — matches dependency injection pattern from CLAUDE.md

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed unhandled rejection warning in embed tests**
- **Found during:** Task 1 (GREEN phase, first test run)
- **Issue:** Vitest reported an unhandled rejection when running the "throws after 3 failed attempts" test because the promise was created before `vi.runAllTimersAsync()` but the assertion was awaited after, leaving a window where the rejection was unhandled
- **Fix:** Attach `expect(promise).rejects.toThrow(...)` before calling `vi.runAllTimersAsync()` so the rejection handler is registered immediately
- **Files modified:** `src/ingest/embed.test.ts`
- **Verification:** Test run shows 5 tests pass with no unhandled errors
- **Committed in:** 279217e (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - Bug in test timing)
**Impact on plan:** Minor test correctness fix; no scope creep; no production code affected.

## Issues Encountered

- Initial test run with fake timers still showed 3 mock calls instead of 2 in the "retries and succeeds on second attempt" test — resolved by ensuring `mockRejectedValueOnce` queue ordering was correct; root cause was `vi.clearAllMocks()` running before the test's own mock setup, which worked correctly once confirmed.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Ingestion pipeline is now hardened for real-world use: transient OpenAI 429s and Supabase timeouts will be retried automatically
- OBS-02 warning will surface `bodyFontSize` heuristic failures on real ETSI PDFs in Phase 2
- All 46 tests pass, TypeScript compiles clean
- Ready to proceed to 01-05 or next phase work

---
*Phase: 01-validation*
*Completed: 2026-04-25*

## Self-Check: PASSED

- FOUND: src/ingest/embed.ts
- FOUND: src/ingest/upsert.ts
- FOUND: src/ingest/index.ts
- FOUND: src/ingest/embed.test.ts
- FOUND: .planning/phases/01-validation/01-04-SUMMARY.md
- FOUND commit: 279217e (Task 1)
- FOUND commit: ee69f4e (Task 2)
