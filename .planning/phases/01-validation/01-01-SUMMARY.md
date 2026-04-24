---
phase: 01-validation
plan: 01
subsystem: api
tags: [mcp-sdk, typescript, types, hybrid-search, pgvector]

# Dependency graph
requires: []
provides:
  - SDK upgraded to ^1.29.0 (security fix, cross-client data leakage patch)
  - canvas moved to optionalDependencies (Railway deploy unblocked)
  - FindSpecClauseResponse flattened: corpus_miss and max_score at top level, no _debug
  - QueryLog interface extended with max_score field for recalibration telemetry
  - hybridFuse range guard: Math.max(range, 0.01) prevents silent score collapse
  - suggestion field emitted only when corpus_miss is true
affects: [01-02, 01-03, 01-04, 01-05]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Flatten diagnostic fields to response top level (no _debug nesting)"
    - "Math.max(range, 0.01) guard for min-max normalization to prevent silent zero collapse"
    - "Optional field pattern: suggestion only emitted when corpus_miss is true"

key-files:
  created: []
  modified:
    - package.json
    - package-lock.json
    - src/shared/types.ts
    - src/server/tools/findSpecClause.ts
    - src/server/tools/findSpecClause.test.ts

key-decisions:
  - "Flatten corpus_miss/max_score to FindSpecClauseResponse top level — MCP clients cannot access nested _debug fields reliably; top-level fields are stable, additive, and schema-compatible"
  - "Math.max(rangeVec, 0.01) guard chosen over rangeVec===0 check — prevents silent score collapse on spec-specific queries where all vector scores are identical"
  - "suggestion emitted only on corpus_miss:true — avoids noise in high-confidence results while preserving actionable guidance for low-confidence queries"

patterns-established:
  - "Response shape: corpus_miss and max_score always present; suggestion conditional on corpus_miss"
  - "Range guard pattern: Math.max(range, 0.01) for min-max normalization stability"

requirements-completed: [VAL-01, VAL-02, SRCH-03]

# Metrics
duration: 8min
completed: 2026-04-24
---

# Phase 01 Plan 01: Dependency + Type Contract Fixes Summary

**SDK upgraded to ^1.29.0, canvas moved to optionalDependencies, FindSpecClauseResponse flattened with corpus_miss/max_score at top level and hybridFuse range guard applied**

## Performance

- **Duration:** ~8 min
- **Started:** 2026-04-24T21:55:00Z
- **Completed:** 2026-04-24T22:02:52Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- Upgraded @modelcontextprotocol/sdk from ^1.12.1 to ^1.29.0 (security fix for cross-client data leakage, mandatory for Phase 1)
- Moved canvas from dependencies to optionalDependencies, unblocking Railway deploy attempts
- Flattened FindSpecClauseResponse: corpus_miss and max_score are now always-present top-level fields; _debug block removed entirely
- Added max_score: number | null to QueryLog interface to enable corpus_miss threshold recalibration from real query data
- Applied Math.max(rangeVec, 0.01) and Math.max(rangeKw, 0.01) range guards in hybridFuse to prevent silent score collapse on spec-specific queries
- Updated all 13 findSpecClause tests; added new high-confidence test; full suite of 41 tests passes

## Task Commits

Each task was committed atomically:

1. **Task 1: Update package.json + type contracts** - `e03afba` (chore)
2. **Task 2: Refactor findSpecClause response shape + range guard + update tests** - `dd8fc56` (feat)

**Plan metadata:** _(pending docs commit)_

## Files Created/Modified
- `package.json` - SDK pin updated to ^1.29.0; canvas moved to optionalDependencies
- `package-lock.json` - Lockfile regenerated with updated resolution
- `src/shared/types.ts` - FindSpecClauseResponse flattened (corpus_miss, max_score, suggestion? at top level; _debug removed); QueryLog gains max_score: number | null
- `src/server/tools/findSpecClause.ts` - hybridFuse range guard applied; response construction restructured to always emit corpus_miss/max_score; suggestion conditional on corpus_miss
- `src/server/tools/findSpecClause.test.ts` - Corpus miss test updated to assert top-level fields; new high-confidence test added; citation test extended to verify corpus_miss and max_score always present

## Decisions Made
- Flattened corpus_miss/max_score to response top level: MCP clients cannot reliably access nested _debug fields; additive top-level fields are schema-stable and MCP-compatible
- Math.max(range, 0.01) guard: more robust than the rangeVec===0 branch — prevents silent collapse for any near-identical score cluster, not just exact equality
- suggestion only on corpus_miss:true: reduces noise in high-confidence results while preserving actionable guidance when confidence is low

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- `npm install` reported "up to date" on first run; investigation confirmed lockfile already resolved SDK to 1.29.0 (pre-existing), so no actual issue — just a misleading status message.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Type contracts are stable and downstream plans (01-02 through 01-05) can import from src/shared/types.ts without breakage
- SDK upgrade is complete; server startup in 01-02 will use 1.29.0 APIs
- Railway deploy unblocked by canvas optionalDependencies move (01-04)
- query_logs table will need a max_score column migration before the QueryLog interface is fully honored (tracked for 01-03 or 01-04)

---
*Phase: 01-validation*
*Completed: 2026-04-24*

## Self-Check: PASSED

- package.json: FOUND
- src/shared/types.ts: FOUND
- src/server/tools/findSpecClause.ts: FOUND
- src/server/tools/findSpecClause.test.ts: FOUND
- .planning/phases/01-validation/01-01-SUMMARY.md: FOUND
- Commit e03afba: FOUND
- Commit dd8fc56: FOUND
