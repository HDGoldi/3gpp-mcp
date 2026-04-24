# Project State

## Status
Phase: Pre-Phase 1
Started: 2026-04-24

## Project Reference
See: .planning/PROJECT.md

**Core value:** Engineers can retrieve a verbatim, citable 3GPP spec clause from inside their AI coding tool in under 3 seconds — without leaving, without guessing, and without paraphrasing.

**Current focus:** Pre-Phase 1 — roadmap initialized, ready to start Phase 1 (Validation)

## Phase Progress

| Phase | Name | Status | Completed |
|-------|------|--------|-----------|
| 1 | Validation | Not started | - |
| 2 | Corpus and Features | Not started | - |
| 3 | Internal Rollout | Not started | - |

## Current Position

- **Active phase:** None (pre-Phase 1)
- **Active plan:** None
- **Blocking issues:** None — Phase 1 planning is the next action

## Performance Metrics

- Requirements mapped: 20/20
- Phases defined: 3
- Plans created: 0

## Accumulated Context

### Key Decisions Logged
- Phase 1 must complete before any corpus expansion — chunking heuristic (`bodyFontSize`) has never run against real ETSI PDFs; a poisoned corpus requires full re-ingestion
- `max_score` must be stored in `query_logs` before the first real query — the 0.75 threshold is a placeholder and recalibration requires raw float data
- `canvas` moved to `optionalDependencies` is a Railway deploy blocker; must be resolved in Phase 1 before any deploy attempt
- `@modelcontextprotocol/sdk` upgrade from 1.12.1 → 1.29.0 is a security fix (cross-client data leakage) and a hard breaking rename (`.reject()` → `.decline()`); mandatory in Phase 1

### Known Risks
- `bodyFontSize` modal heuristic is the single largest quality risk — must be empirically validated on real ETSI PDFs in Phase 1 before expanding to full corpus
- `hybridFuse` min-max normalization can silently collapse on spec-specific queries; minimum-range guard (`Math.max(rangeVec, 0.01)`) must be added before the first production query

### Todos
- None yet — awaiting Phase 1 plan

## Session Continuity

**Last updated:** 2026-04-24 — roadmap created
**Next action:** `/gsd-plan-phase 1` to decompose Phase 1 into executable plans
