---
phase: 02-corpus-and-features
plan: 02
subsystem: api
tags: [typescript, supabase, mcp, tools, search]

# Dependency graph
requires:
  - phase: 02-corpus-and-features/02-01
    provides: rate limiting, auth cache, session cap — server hardening complete

provides:
  - get_spec_section MCP tool — prefix-matched section lookup with no OpenAI call
  - NOT_FOUND error code in ToolError union
  - GetSpecSectionResponse interface in types.ts
  - 8 unit tests covering all get_spec_section behaviors

affects: [02-04, phase-3-rollout]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Zero-cost retrieval path: direct Supabase .from().select().eq().like() query bypasses OpenAI entirely"
    - "Prefix match pattern: .like('section_number', prefix + '%') returns all subsections under a given prefix"
    - "Structural no-OpenAI test: readFileSync check on source file guarantees no import drift"

key-files:
  created:
    - src/server/tools/getSpecSection.ts
    - src/server/tools/getSpecSection.test.ts
  modified:
    - src/shared/types.ts
    - src/server/tools/findSpecClause.ts
    - src/server/index.ts

key-decisions:
  - "Use .like() (case-sensitive) over .ilike() for section_number prefix match — section numbers are ASCII-only decimals, no case sensitivity needed"
  - "ERROR_MESSAGES record in findSpecClause.ts must remain exhaustive over ToolError code union — NOT_FOUND entry added with appropriate fallback message"
  - "Dynamic import inside each test body defers module resolution to test-time — consistent with existing test patterns in this codebase"

patterns-established:
  - "No-OpenAI tool pattern: import only SupabaseClient + types + normalizeSpecId; structural test enforces constraint"
  - "Truncation pattern: fetch limit+1, slice to limit, set truncated:true + note when overflow detected"

requirements-completed: [SRCH-04]

# Metrics
duration: 2min
completed: 2026-04-25
---

# Phase 02 Plan 02: get_spec_section Tool Summary

**Third MCP tool `get_spec_section` added — pure Supabase prefix-match lookup returning verbatim spec sections with zero OpenAI cost, truncation at 10 results, and NOT_FOUND error with fallback suggestions**

## Performance

- **Duration:** 2 min
- **Started:** 2026-04-25T15:15:17Z
- **Completed:** 2026-04-25T15:17:30Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- `getSpecSection` tool with prefix-match Supabase query, no OpenAI dependency, normalizeSpecId normalization, and result truncation at 10
- `NOT_FOUND` and `GetSpecSectionResponse` added to `src/shared/types.ts`; 8 unit tests cover all behaviors including structural no-OpenAI check
- Tool registered in ListTools (3 required params) and CallTool handler in `src/server/index.ts`; full test suite passes with no regressions

## Task Commits

Each task was committed atomically:

1. **Task 1: Create getSpecSection tool, update types, and write tests** - `3092c9a` (feat)
2. **Task 2: Register get_spec_section in server ListTools and CallTool handlers** - `65908dd` (feat)

**Plan metadata:** (docs commit follows)

_Note: Task 1 used TDD — failing tests written first, then implementation to green._

## Files Created/Modified

- `src/server/tools/getSpecSection.ts` - get_spec_section tool: Supabase prefix match, normalizeSpecId, truncation at 10, NOT_FOUND and DB_ERROR returns
- `src/server/tools/getSpecSection.test.ts` - 8 unit tests: match, NOT_FOUND, DB_ERROR, truncation, normalizeSpecId call, citation format, no-OpenAI structural check
- `src/shared/types.ts` - Added NOT_FOUND to ToolError code union; added GetSpecSectionResponse interface
- `src/server/tools/findSpecClause.ts` - Added NOT_FOUND entry to ERROR_MESSAGES Record to keep it exhaustive over updated union
- `src/server/index.ts` - Import, TOOL_DESCRIPTIONS entry, ListTools registration, CallTool handler for get_spec_section

## Decisions Made

- Used `.like()` (case-sensitive LIKE) instead of `.ilike()` for section_number prefix match — section numbers are pure ASCII decimal notation, no locale sensitivity needed, and `.like()` is the more precise choice
- Added `NOT_FOUND` message to `findSpecClause.ts` ERROR_MESSAGES to satisfy TypeScript's `Record<ToolError['code'], string>` exhaustiveness — the message is semantically appropriate as a fallback even though `findSpecClause` never emits `NOT_FOUND`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Added NOT_FOUND to ERROR_MESSAGES in findSpecClause.ts**
- **Found during:** Task 1 verification (`npx tsc --noEmit`)
- **Issue:** `findSpecClause.ts` declares `ERROR_MESSAGES: Record<ToolError['code'], string>`. Adding `NOT_FOUND` to the `ToolError` code union made the Record non-exhaustive — TypeScript error TS2741
- **Fix:** Added `NOT_FOUND: 'Section not found...'` entry to `ERROR_MESSAGES` in `findSpecClause.ts`
- **Files modified:** `src/server/tools/findSpecClause.ts`
- **Verification:** `npx tsc --noEmit` exits 0
- **Committed in:** `3092c9a` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - TypeScript exhaustiveness bug)
**Impact on plan:** Required for TypeScript compilation. No scope creep — one line added to maintain Record exhaustiveness.

## Issues Encountered

None — plan executed cleanly after the auto-fixed TypeScript exhaustiveness error.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `get_spec_section` is fully registered and callable via MCP; engineers can retrieve verbatim spec text by section number at zero OpenAI cost
- Phase 02 plans 02-01, 02-02, and 02-03 complete; only 02-04 (README + CORPUS.md) remains
- No blockers

## Threat Surface Scan

No new network endpoints, auth paths, file access patterns, or schema changes introduced beyond what was planned. The `get_spec_section` inputs (`spec_id`, `release`, `section_number`) all pass through Supabase JS parameterized queries — no injection vectors. T-02-08, T-02-09, T-02-10, T-02-11 all mitigated as designed.

## Self-Check: PASSED

- FOUND: src/server/tools/getSpecSection.ts
- FOUND: src/server/tools/getSpecSection.test.ts
- FOUND: src/shared/types.ts
- FOUND: src/server/index.ts
- FOUND: commit 3092c9a
- FOUND: commit 65908dd
