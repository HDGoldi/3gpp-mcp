---
phase: 01-validation
plan: 02
subsystem: db
tags: [migrations, pg, sql, match_chunks, query_logs]

# Dependency graph
requires: [01-01]
provides:
  - pg and @types/pg installed as project dependencies
  - src/db/migrations/001-add-max-score.sql: ALTER TABLE query_logs ADD COLUMN IF NOT EXISTS max_score float
  - src/db/migrations/002-match-chunks-filters.sql: match_chunks updated with filter_spec_id and filter_release optional params
  - src/scripts/migrate.ts: automated migration runner using pg Client + DATABASE_URL
  - "migrate" npm script added
  - src/server/index.ts fixed: FindSpecClauseResponse _debug refs removed; corpus_miss/max_score surfaced at top level
  - logQuery updated to accept and persist max_score to query_logs
affects: [01-03, 01-04, 01-05]

# Tech tracking
tech-stack:
  added:
    - pg ^8.20.0 (runtime Postgres client for migration runner)
    - "@types/pg ^8.20.0 (devDep)"
  patterns:
    - "Migration runner: pg Client + DATABASE_URL, readdir migrations dir, sort numerically, execute each in order, stop on first failure"
    - "IF NOT EXISTS guard on ALTER TABLE ADD COLUMN for idempotent re-runs"

key-files:
  created:
    - src/db/migrations/001-add-max-score.sql
    - src/db/migrations/002-match-chunks-filters.sql
    - src/scripts/migrate.ts
  modified:
    - package.json
    - package-lock.json
    - src/server/index.ts
    - src/server/tools/queryLog.ts
    - src/server/tools/queryLog.test.ts

key-decisions:
  - "pg (not Supabase JS client) used for migration runner — Supabase JS client wraps PostgREST which cannot execute DDL; direct Postgres connection via DATABASE_URL is required for ALTER TABLE and CREATE OR REPLACE FUNCTION"
  - "IF NOT EXISTS guard on ADD COLUMN — makes migration idempotent so it can be re-run safely if the column already exists"
  - "Stop on first failure in migrate.ts — migrations must be applied in order; partial application leaves DB in inconsistent state"

patterns-established:
  - "Migration runner pattern: pg Client + DATABASE_URL, numeric sort, stop-on-failure"
  - "logQuery always receives max_score from caller; null on error path, float on success path"

requirements-completed: [OBS-01, SRCH-01, SRCH-02]

# Metrics
duration: 3min
completed: 2026-04-24
---

# Phase 01 Plan 02: Database Migrations + Migration Runner Summary

**pg installed, two SQL migrations created (max_score column + match_chunks filter params), automated migrate.ts runner wired to DATABASE_URL — awaiting human execution of `npm run migrate` against Supabase**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-04-24T22:05:17Z
- **Completed:** 2026-04-24T22:07:47Z
- **Tasks:** 1 of 2 complete (Task 2 is a blocking human-action checkpoint)
- **Files modified:** 8

## Accomplishments

- Installed pg ^8.20.0 (runtime) and @types/pg ^8.20.0 (devDep) for direct Postgres access from the migration runner
- Created `src/db/migrations/001-add-max-score.sql`: idempotent `ALTER TABLE query_logs ADD COLUMN IF NOT EXISTS max_score float`
- Created `src/db/migrations/002-match-chunks-filters.sql`: `CREATE OR REPLACE FUNCTION match_chunks(...)` with new `filter_spec_id text DEFAULT NULL` and `filter_release text DEFAULT NULL` params and WHERE clause guards
- Created `src/scripts/migrate.ts`: reads DATABASE_URL, lists SQL files from migrations dir in numeric order, executes each via `pg.Client`, stops on first failure
- Added `"migrate": "node dist/scripts/migrate.js"` npm script
- Built project: `dist/scripts/migrate.js` compiled and ready to run

## Task Commits

1. **Task 1: Install pg, create migration SQL files + migrate.ts runner** - `eac4ce4` (feat)

## Files Created/Modified

- `package.json` — pg added to dependencies; @types/pg to devDependencies; migrate npm script added
- `package-lock.json` — lockfile updated
- `src/db/migrations/001-add-max-score.sql` — ADD COLUMN IF NOT EXISTS max_score float on query_logs
- `src/db/migrations/002-match-chunks-filters.sql` — match_chunks with filter_spec_id and filter_release params
- `src/scripts/migrate.ts` — automated pg Client migration runner
- `src/server/index.ts` — fixed _debug refs; uses result.corpus_miss, result.max_score, result.suggestion
- `src/server/tools/queryLog.ts` — logQuery accepts maxScore: number | null; inserts max_score to DB
- `src/server/tools/queryLog.test.ts` — updated both test calls to pass max_score argument

## Decisions Made

- pg (not Supabase JS client) for migrations: Supabase JS wraps PostgREST — cannot execute DDL. Direct Postgres via DATABASE_URL is required for `ALTER TABLE` and `CREATE OR REPLACE FUNCTION`.
- IF NOT EXISTS guard makes migration idempotent — safe to re-run if column already exists
- Stop on first failure: migrations depend on each other; partial application would leave the DB in an inconsistent state

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed stale `_debug` references in `src/server/index.ts`**
- **Found during:** Task 1 — `npx tsc --noEmit` reported TS2339 errors on `result._debug`
- **Issue:** Plan 01-01 removed `_debug` from `FindSpecClauseResponse` and flattened `corpus_miss`/`max_score`/`suggestion` to top level, but `src/server/index.ts` still referenced `result._debug?.corpus_miss` and `result._debug` in the payload builder
- **Fix:** Updated `find_spec_clause` handler in `index.ts` to read `result.corpus_miss`, `result.max_score`, `result.suggestion` directly; payload now includes these top-level fields
- **Files modified:** `src/server/index.ts`
- **Commit:** eac4ce4

**2. [Rule 2 - Missing critical functionality] Updated `logQuery` to persist `max_score`**
- **Found during:** Task 1 — Rule 1 fix revealed `logQuery` did not accept or write `max_score` even though the migration adds the column and `QueryLog` interface already has `max_score: number | null`
- **Fix:** Added `maxScore: number | null` parameter to `logQuery`; inserted `max_score` into the Supabase row; updated both call sites in `index.ts`; updated both tests in `queryLog.test.ts`
- **Files modified:** `src/server/tools/queryLog.ts`, `src/server/tools/queryLog.test.ts`, `src/server/index.ts`
- **Commit:** eac4ce4

## User Action Required (Task 2 Checkpoint)

The migration script is built and ready. To apply the migrations to the live Supabase database:

1. Get your connection string: **Supabase Dashboard -> Settings -> Database -> Connection string -> URI**
   - Looks like: `postgresql://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:5432/postgres`

2. Run:
   ```bash
   DATABASE_URL="your-connection-string-here" npm run migrate
   ```

3. Expected output:
   ```
   Found 2 migration file(s) in .../src/db/migrations

   Connected to database.

   Applying: 001-add-max-score.sql...
     OK: 001-add-max-score.sql
   Applying: 002-match-chunks-filters.sql...
     OK: 002-match-chunks-filters.sql

   All 2 migration(s) applied successfully.
   ```

4. Resume signal: type **"migrations applied"** once the script reports success.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: injection | src/db/migrations/002-match-chunks-filters.sql | filter_spec_id and filter_release are new parameters passed to match_chunks; callers use supabase.rpc() which parameterizes arguments — no string interpolation risk |
| threat_flag: credential-exposure | src/scripts/migrate.ts | DATABASE_URL contains Postgres password; script reads from env var only, never logged, pg Client connection closed in finally block |

---
*Phase: 01-validation*
*Completed: 2026-04-24 (Task 1 complete; Task 2 awaiting human action)*

## Self-Check: PASSED

- src/db/migrations/001-add-max-score.sql: FOUND
- src/db/migrations/002-match-chunks-filters.sql: FOUND
- src/scripts/migrate.ts: FOUND
- package.json contains "pg": FOUND
- package.json contains "migrate" script: FOUND
- Commit eac4ce4: FOUND
- npx tsc --noEmit: PASSED
- 41/41 tests: PASSED
