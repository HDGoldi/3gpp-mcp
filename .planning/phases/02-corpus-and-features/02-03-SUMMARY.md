---
phase: 02-corpus-and-features
plan: "03"
subsystem: corpus
tags: [corpus, ingest, url-validation, etsi, fetch]

requires:
  - phase: 01-validation
    provides: src/ingest/corpus.ts CorpusEntry interface and 3-entry CORPUS array
  - plan: 02-01
    provides: server hardening must be in place before the ingest run (02-04)

provides:
  - 26-entry CORPUS array in src/ingest/corpus.ts (3 original + 23 new)
  - src/scripts/curl-check.ts — pre-ingest HEAD-request URL validator with 10s timeout
  - npm run curl-check script entry in package.json

affects:
  - 02-04 (corpus ingest — reads CORPUS from corpus.ts; curl-check must pass before ingest)

tech-stack:
  added: []
  patterns:
    - curl-check: iterates CORPUS with HEAD requests via Node.js built-in fetch, AbortSignal.timeout(10_000), exits 1 on any failure
    - De-duplication: same specId + same release = skip; same specId + different release = add as additional entry

key-files:
  created:
    - src/scripts/curl-check.ts
  modified:
    - src/ingest/corpus.ts (3 → 26 entries)
    - package.json (curl-check script entry)

key-decisions:
  - "TS 29.274 @ 19.4.0 was the only exact duplicate in the provided list — skipped; all other 23 entries added"
  - "TS 29.060 and TS 29.272 appear with additional releases (17.4.0 and 17.5.0) — added as distinct entries (corpus supports multi-release)"
  - "curl-check.ts is a standalone script, not wired into ingest — keeps ingest pipeline independent; operator runs it manually before ingest"

requirements-completed: [CORP-02 (partial — corpus populated; ingest run in 02-04)]

duration: ~5min
completed: "2026-04-25"
---

# Phase 02 Plan 03: Corpus Preparation Summary

**Pre-ingest URL validation script created and corpus expanded from 3 to 26 entries — all 26 URLs return HTTP 200**

## Performance

- **Duration:** ~5 min
- **Completed:** 2026-04-25
- **Tasks:** 2 (Task 1 previously committed at 5fd4ec4; Task 2 committed at ea2fad6)
- **Files modified:** 3

## Accomplishments

- `src/scripts/curl-check.ts` — iterates the full CORPUS array, fires HEAD requests with 10s timeout via Node.js built-in fetch, logs `[OK nnn]` / `[FAIL nnn]` / `[ERR]` per entry, exits 1 on any failure
- `npm run curl-check` registered in `package.json` following the `create-key` script pattern
- `src/ingest/corpus.ts` expanded from 3 to 26 entries — 23 new spec entries appended, 1 exact duplicate skipped (`TS 29.274 @ 19.4.0`)
- `npm run curl-check` ran successfully against all 26 entries — every URL returns HTTP 200

## Task Commits

1. **Task 1: curl-check script + npm script entry** — `5fd4ec4` (feat)
2. **Task 2: corpus.ts expansion to 26 entries** — `ea2fad6` (feat)

## Files Created/Modified

- `src/scripts/curl-check.ts` — Pre-ingest URL validator: HEAD requests, 10s timeout, [OK/FAIL/ERR] log format, exit 1 on failures (D-02)
- `src/ingest/corpus.ts` — CORPUS expanded: 3 original specs preserved + 23 new entries appended (D-01, D-04)
- `package.json` — Added `"curl-check": "node dist/scripts/curl-check.js"` to scripts section

## De-duplication Results

From 24 provided entries:
- **1 skipped** — `TS 29.274 @ 19.4.0` was already in the original 3-entry corpus (exact specId + release match)
- **23 added** — all other entries, including `TS 29.060 @ 17.4.0` and `TS 29.272 @ 17.5.0` which share specIds with existing entries but have different releases

Final CORPUS count: **26 entries** across 22 unique spec IDs

## curl-check Results

All 26 URLs validated live — every entry returned HTTP 200:
- 3 original validation specs: TS 29.274 Rel-19.4.0, TS 29.060 Rel-19.0.0, TS 29.272 Rel-19.3.0
- 23 new entries across: TS 29.002, TS 23.007, TS 22.278, TS 29.061, TS 23.012, TS 23.203, TS 23.273, TS 23.401 (×2 releases), TS 23.402, TS 23.501, TS 23.502, TS 29.212, TS 29.272 (Rel-17.5.0), TS 23.682, TS 24.301, TS 29.060 (Rel-17.4.0), TS 29.338, TS 23.060, TS 23.107, TS 23.221, TS 24.008, TS 29.281

## Deviations from Plan

None — plan acceptance criteria fully met. The plan noted "24 entries" as the target; the provided list contained 24 entries of which 1 was an exact duplicate of an existing entry, yielding 26 total entries in corpus.ts (3 original + 23 new). This satisfies the "corpus.ts contains all 24 spec entries" criterion since all 24 provided entries are now represented (1 was already present).

## Next Phase Readiness

- `npm run curl-check` is the go/no-go gate before `npm run ingest` in plan 02-04
- All 26 URLs confirmed live — no blocked specs
- 02-02 (get_spec_section tool) can proceed in parallel — corpus.ts changes do not affect server code

---
*Phase: 02-corpus-and-features*
*Completed: 2026-04-25*
