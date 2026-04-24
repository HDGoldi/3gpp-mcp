# Phase 1: Validation - Context

**Gathered:** 2026-04-24
**Status:** Ready for planning

<domain>
## Phase Boundary

Transition a code-complete-but-never-run stack to a validated, deployed Railway instance returning real 3GPP spec text on live queries. Covers: MCP SDK upgrade, dependency fixes, schema migrations, ingestion of 3 validation specs, test suite passing, server deployed to Railway, and at least one live query confirmed end-to-end.

Corpus expansion beyond 3 validation specs, `get_spec_section` tool, rate limiting, session caps, and auth caching are Phase 2.

</domain>

<decisions>
## Implementation Decisions

### MCP SDK Upgrade
- **D-01:** Upgrade `@modelcontextprotocol/sdk` from 1.12.1 → 1.29.0 and validate in one pass — do not treat them as separate tasks. Apply the `.reject()` → `.decline()` rename, fix any other breaking changes, and run tests together.
- **D-02:** Move `canvas` from `dependencies` to `optionalDependencies` only (VAL-02). Keep `pdfjs-dist` at 4.10.38. Do not upgrade `pdfjs-dist` to 5.x in this phase.

### Test Strategy
- **D-03:** Ship both unit tests (mocks) and integration tests (real infra). Unit tests are the existing vitest suite. Integration tests live in the same vitest suite, gated by env vars — they skip automatically when `SUPABASE_URL` is absent (checked in `beforeAll`).
- **D-04:** Integration test coverage required: ingestion pipeline end-to-end (run ingest on a real PDF, verify chunk counts in Supabase), `find_spec_clause` live query (verify verbatim result with `spec_id`, `section_number`, `corpus_miss`, `max_score`), `GET /health` endpoint (assert `{ ok: true, sessions: 0 }`), and `query_logs` DB write (OBS-03 startup health check).
- **D-05:** Phase 1 is done when both `npm test` (unit, no creds) and the env-gated integration tests pass with real credentials.

### Schema Migration Approach
- **D-06:** Schema changes are applied via a migration runner script at `src/scripts/migrate.ts`. It reads and applies `.sql` files from `src/db/migrations/` in numeric-prefix order (e.g., `001-add-max-score.sql`).
- **D-07:** Migration files live at `src/db/migrations/` with numeric prefix naming. `schema.sql` remains the source-of-truth baseline; migration files represent changes on top of it.

### corpus_miss Response Shape
- **D-08:** Remove the `_debug` wrapper entirely from `FindSpecClauseResponse`. Surface `corpus_miss` (boolean), `max_score` (float), and `suggestion` (string, only when `corpus_miss: true`) directly at the top level of the response alongside `results`. Both `corpus_miss` and `max_score` are always present on every response (not conditional on a miss). `_warn` stays as-is.
- **D-09:** When `corpus_miss: true`, include a `suggestion` string with actionable guidance (e.g., "Try list_specs() to check coverage..."). When `corpus_miss: false`, omit `suggestion`.

### hybridFuse Range Guard
- **D-10:** Add a minimum-range guard to `hybridFuse`: `Math.max(rangeVec, 0.01)` before dividing, to prevent silent score collapse on spec-specific single-result queries (flagged in STATE.md).

### SSE Keep-alive
- **D-11:** Server sends SSE keep-alive comments every 30 seconds on persistent GET /mcp connections (CORP-03) to prevent Railway's 60-second proxy timeout from dropping idle clients.

### Claude's Discretion
- Exact retry backoff parameters for VAL-03 (3 attempts, exponential — implementation details are Claude's call)
- OBS-02 chunk count assertion format (log level, prefix string)
- OBS-03 startup health check placement (middleware vs. app.listen callback)
- Exact integration test file structure within the vitest suite

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Requirements
- `.planning/REQUIREMENTS.md` — Full v1 requirements; Phase 1 requirements are VAL-01 through VAL-04, CORP-01, CORP-03, SRCH-01 through SRCH-03, OBS-01 through OBS-03

### Existing Implementation
- `src/server/index.ts` — Express + MCP session lifecycle; where GET /health and SSE keep-alive go
- `src/server/tools/findSpecClause.ts` — hybridFuse and corpus_miss logic; D-08, D-09, D-10 apply here
- `src/shared/types.ts` — FindSpecClauseResponse type; D-08 requires updating this interface
- `src/ingest/corpus.ts` — 3 validation specs (TS29274, TS29060, TS29272) already defined
- `src/db/schema.sql` — Current schema baseline; migration files extend this
- `package.json` — canvas in dependencies; VAL-02 moves it to optionalDependencies

### No external specs — requirements are fully captured in decisions above.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/server/auth.ts` — `validateToken`, `extractBearerToken`: auth middleware already complete, no changes needed in Phase 1
- `src/ingest/corpus.ts` — `CORPUS` array: 3 validation specs already defined, ingest pipeline just needs to run
- `src/server/tools/queryLog.ts` — `logQuery`: fire-and-forget query logging; needs updating to pass `max_score` once OBS-01 column exists
- Existing test files (`chunker.test.ts`, `embed.test.ts`, `auth.test.ts`, `findSpecClause.test.ts`, `queryLog.test.ts`) — extend these rather than creating new test structure

### Established Patterns
- Error handling: tool functions return `ToolError | SuccessType` union — never throw across module boundaries. D-08 change must keep this pattern.
- Dependency injection: `supabase` and `openaiApiKey` are always passed as parameters. Integration tests create their own clients from env vars.
- Fire-and-forget async: `logQuery` uses `.then().catch()` — don't `await` it in the request path.
- env var validation: `src/shared/config.ts` `loadConfig()` throws on missing vars at startup. Integration test `beforeAll` can import this or check env directly.

### Integration Points
- `GET /health` goes in `src/server/index.ts` before the auth middleware (health checks don't need auth)
- SSE keep-alive goes in the `GET /mcp` handler in `src/server/index.ts`
- `src/scripts/migrate.ts` follows the pattern of `src/scripts/create-key.ts` (reads env, talks to Supabase, exits)
- `max_score` must be stored in `query_logs` via `logQuery` — update the function signature and the DB call

</code_context>

<specifics>
## Specific Ideas

- corpus_miss and max_score should always be in the response (not only on misses) so engineers never have to check for field presence
- Integration tests should skip gracefully (not fail) when SUPABASE_URL is absent — `describe.skipIf` or `beforeAll` guard
- hybridFuse range guard should use `Math.max(rangeVec, 0.01)` specifically (per STATE.md)

</specifics>

<deferred>
## Deferred Ideas

- pdfjs-dist upgrade to 5.x — Phase 2 or standalone v2 requirement (INFRA-V2-01)
- `get_spec_section` tool (SRCH-04) — Phase 2
- Rate limiting (AUTH-01), auth caching (AUTH-02), session cap (AUTH-03) — Phase 2
- Full 24-spec corpus ingestion (CORP-02) — Phase 2

</deferred>

---

*Phase: 01-validation*
*Context gathered: 2026-04-24*
