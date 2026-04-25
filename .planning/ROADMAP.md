# Roadmap: 3gpp-mcp

## Overview

3 phases | 20 v1 requirements

This is a brownfield project. The core implementation is complete but has never been executed. Phase 1 is entirely about transitioning from "compiles" to "works on real data." Every subsequent phase is gated on the previous phase completing cleanly.

## Phases

- [x] **Phase 1: Validation** — Get the server running end-to-end on real 3GPP data with a deployed Railway instance
- [ ] **Phase 2: Corpus and Features** — Expand to the full 24-spec corpus and add the `get_spec_section` tool with security hardening
- [ ] **Phase 3: Internal Rollout** — Get 3+ engineers actively using the tool with documentation and a stable public URL

---

## Phase Details

### Phase 1: Validation
**Goal**: The server runs on real 3GPP data, passes all tests, and at least one engineer can make a live query against the deployed Railway instance
**Depends on**: Nothing (first phase)
**Requirements**: VAL-01, VAL-02, VAL-03, VAL-04, CORP-01, CORP-03, SRCH-01, SRCH-02, SRCH-03, OBS-01, OBS-02, OBS-03
**Success Criteria** (what must be TRUE):
  1. Running `npm test` returns green with no failures, and `npm run start` brings up a server that responds to `GET /health` with `{ ok: true, sessions: 0 }`
  2. The three validation specs (TS29274, TS29060, TS29272) are ingested with chunk counts between 50 and 1000 each, verified by the outlier SQL query
  3. A natural-language query for a known clause (e.g., "S-GW behavior on Delete Session Request with missing TEID") returns verbatim spec text with `spec_id`, `release`, `section_number`, `page`, and a visible `corpus_miss` field in the response
  4. The deployed Railway instance stays connected through a 90-second idle period without the client disconnecting
  5. The `query_logs` table receives an entry for each query, containing both the `corpus_miss` boolean and the raw `max_score` float
**Plans:** 6 plans

Plans:
- [x] 01-01-PLAN.md — Package fixes + type contracts + search core refactor
- [x] 01-02-PLAN.md — Schema migrations + automated migration runner (pg) + DB apply
- [x] 01-03-PLAN.md — Server features: health, SSE, search params, queryLog, OBS-03
- [x] 01-04-PLAN.md — Ingestion pipeline hardening: retry + chunk assertion
- [x] 01-05-PLAN.md — Integration tests + live credential verification
- [x] 01-06-PLAN.md — Railway deployment + 90s idle SSE validation

### Phase 2: Corpus and Features
**Goal**: All 24 specs are indexed and searchable, the `get_spec_section` tool is available, and the server handles abuse cases without crashing
**Depends on**: Phase 1
**Requirements**: AUTH-01, AUTH-02, AUTH-03, SRCH-04, CORP-02
**Success Criteria** (what must be TRUE):
  1. `list_specs()` returns all 24 specs with nonzero chunk counts, and a representative query across GTPv2-C, MAP, Diameter, and 5G NAS each returns at least one relevant result
  2. `get_spec_section("TS29274", "16", "7.2.3")` returns the verbatim section text with no OpenAI call made (verified by cost dashboard)
  3. A script that fires 70 requests per minute against the server with a valid API key receives 429 responses after the 60th request, and the server process remains stable
  4. A misconfigured MCP client that re-initializes on every call receives a 503 after opening 100 concurrent sessions, and the server does not accumulate memory beyond that cap
**Plans:** 3/4 plans executed

Plans:
- [x] 02-01-PLAN.md — Server hardening: rate limiting, auth token cache, session cap
- [x] 02-02-PLAN.md — get_spec_section tool with prefix match and NOT_FOUND error
- [x] 02-03-PLAN.md — Corpus preparation: URL validation script + 24-spec corpus.ts
- [ ] 02-04-PLAN.md — Full corpus ingest + Railway deployment

### Phase 3: Internal Rollout
**Goal**: At least 3 internal 1NCE engineers have the tool configured in Claude Code or Kiro and are sending real queries
**Depends on**: Phase 2
**Requirements**: DX-01, DX-02, DX-03
**Success Criteria** (what must be TRUE):
  1. An engineer with no prior context on this project can read the README, paste the config JSON snippet, and make a successful query within 2 minutes of receiving their API key
  2. `CORPUS.md` at repo root lists all indexed specs with spec ID, title, release, and indexed date — an engineer can confirm which specs are available without asking Slack
  3. At least 3 internal 1NCE engineers have the server URL configured in their MCP settings and have sent at least one real query each, confirmed by `query_logs`
**Plans**: TBD

---

## Requirement Coverage

| Requirement | Phase | Status |
|-------------|-------|--------|
| VAL-01 | Phase 1 | Pending |
| VAL-02 | Phase 1 | Pending |
| VAL-03 | Phase 1 | Pending |
| VAL-04 | Phase 1 | Pending |
| CORP-01 | Phase 1 | Pending |
| CORP-03 | Phase 1 | Pending |
| SRCH-01 | Phase 1 | Pending |
| SRCH-02 | Phase 1 | Pending |
| SRCH-03 | Phase 1 | Pending |
| OBS-01 | Phase 1 | Pending |
| OBS-02 | Phase 1 | Pending |
| OBS-03 | Phase 1 | Pending |
| AUTH-01 | Phase 2 | Pending |
| AUTH-02 | Phase 2 | Pending |
| AUTH-03 | Phase 2 | Pending |
| SRCH-04 | Phase 2 | Pending |
| CORP-02 | Phase 2 | Pending |
| DX-01 | Phase 3 | Pending |
| DX-02 | Phase 3 | Pending |
| DX-03 | Phase 3 | Pending |

**Coverage: 20/20 v1 requirements mapped. No orphans.**

---

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Validation | 6/6 | Complete | 2026-04-25 |
| 2. Corpus and Features | 3/4 | In Progress|  |
| 3. Internal Rollout | 0/? | Not started | - |

---

*Created: 2026-04-24*
*Granularity: standard*
