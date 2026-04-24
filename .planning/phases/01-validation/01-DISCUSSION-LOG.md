# Phase 1: Validation - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-04-24
**Phase:** 01-validation
**Areas discussed:** MCP SDK upgrade order, Test strategy, Schema migration approach, corpus_miss response shape

---

## MCP SDK Upgrade Order

| Option | Description | Selected |
|--------|-------------|----------|
| Upgrade first | Fix .reject() → .decline() rename before anything else | |
| Validate existing code first | Get tests green on 1.12.1, then upgrade | |
| Upgrade and validate in one pass | Do both together — upgrade SDK, fix renames, run tests | ✓ |

**User's choice:** Upgrade and validate in one pass

---

| Option | Description | Selected |
|--------|-------------|----------|
| Only move canvas to optional | Keep pdfjs-dist at 4.10.38, change canvas dep type only | ✓ |
| Also validate pdfjs WASM in Node | Confirm pdfjs-dist works headless before committing | |
| Upgrade pdfjs-dist to 5.x too | Higher risk, unvalidated v5 WASM config in Node | |

**User's choice:** Only move canvas to optional — minimum change to unblock Railway build.

---

## Test Strategy

| Option | Description | Selected |
|--------|-------------|----------|
| Unit tests with mocks | Mock Supabase/OpenAI, fast, no creds in CI | |
| Integration tests only | Hit real infra, full stack confidence | |
| Both: unit + integration | Unit in CI, integration locally before deploy | ✓ |

**User's choice:** Both — maximum coverage.

---

Integration test coverage (multiselect):

| Area | Selected |
|------|----------|
| Ingestion pipeline end-to-end | ✓ |
| find_spec_clause live query | ✓ |
| GET /health endpoint | ✓ |
| query_logs DB write (OBS-03) | ✓ |

**User's choice:** All four areas.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Separate npm script | npm run test:integration, separate from npm test | |
| Same vitest suite, env-gated | Skip when SUPABASE_URL absent | ✓ |
| Manual verification checklist | VALIDATION.md human checklist | |

**User's choice:** Same vitest suite, env-gated — skip gracefully when credentials absent.

---

## Schema Migration Approach

| Option | Description | Selected |
|--------|-------------|----------|
| SQL files + manual apply | Keep SQL in src/db/, apply in Supabase editor | |
| Add a migration runner script | src/scripts/migrate.ts reads and applies .sql files | ✓ |
| Inline in schema.sql only | Update schema.sql in place, manual apply | |

**User's choice:** Migration runner script — reproducible and scriptable.

---

| Option | Description | Selected |
|--------|-------------|----------|
| src/db/migrations/ with numeric prefix | e.g. 001-add-max-score.sql | ✓ |
| migrations/ at repo root | Top-level, more visible | |
| supabase/migrations/ | Supabase CLI convention with timestamp prefix | |

**User's choice:** src/db/migrations/ with numeric prefix.

---

## corpus_miss Response Shape

| Option | Description | Selected |
|--------|-------------|----------|
| Top-level field on every response | { results, corpus_miss, _debug: { max_score } } | |
| corpus_miss replaces _debug entirely | { results, corpus_miss, max_score } — no _debug wrapper | ✓ |
| Keep _debug but always populate it | _debug always present, corpus_miss + max_score inside | |

**User's choice:** Remove _debug entirely. corpus_miss and max_score at top level, always present on every response.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, include suggestion field | suggestion string when corpus_miss: true | ✓ |
| corpus_miss + max_score only | Minimal, no suggestion text | |

**User's choice:** Include suggestion when corpus_miss: true.

---

## Claude's Discretion

- Retry backoff parameters (VAL-03)
- OBS-02 chunk count assertion format
- OBS-03 startup health check placement
- Integration test file structure within vitest suite

## Deferred Ideas

- pdfjs-dist upgrade to 5.x — v2 requirement
- get_spec_section tool — Phase 2
- Rate limiting, auth caching, session cap — Phase 2
- Full 24-spec corpus — Phase 2
