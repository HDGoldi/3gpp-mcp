# Phase 2: Corpus and Features - Context

**Gathered:** 2026-04-25
**Status:** Ready for planning

<domain>
## Phase Boundary

Expand the corpus from 3 validation specs to the full 24-spec corpus, add the `get_spec_section` direct lookup tool (no OpenAI call), and harden the server against abuse: rate limiting (AUTH-01), auth token caching (AUTH-02), and session cap (AUTH-03). Does not include README, CORPUS.md, or internal rollout — those are Phase 3.

</domain>

<decisions>
## Implementation Decisions

### Corpus Expansion
- **D-01:** Full 24-spec list will be provided by the user (in head / Slack) — the plan must include a placeholder task to populate `src/ingest/corpus.ts` with all 24 entries before running ingest. The plan does NOT need to source URLs autonomously.
- **D-02:** Before running the full ingest, a pre-ingest URL validation script (`curl-check`) confirms every ETSI PDF URL returns HTTP 200. This is a separate, repeatable script (not wired into the ingest pipeline itself).
- **D-03:** Ingest runs sequentially using the existing `npm run ingest` pipeline — no batching delay added. Existing 3x exponential backoff in `embedChunks` handles transient OpenAI 429s.
- **D-04:** The 3 existing validation specs (TS29274, TS29060, TS29272) remain in corpus.ts and are NOT re-ingested — only the 21 new specs are added.

### get_spec_section Tool (SRCH-04)
- **D-05:** Tool signature: `get_spec_section(spec_id: string, release: string, section_number: string)`. Section matching uses **prefix match**: `"7.2"` returns chunks where `section_number` starts with `"7.2"` (i.e., 7.2, 7.2.1, 7.2.2, 7.2.3, etc.).
- **D-06:** Result cap: maximum 10 chunks returned (same default as `find_spec_clause`). If prefix match finds more than 10, truncate and note total in response.
- **D-07:** Non-existent section returns `ToolError` with a new `NOT_FOUND` code: `{ error: '...', code: 'NOT_FOUND' }`. Error message should suggest `find_spec_clause` or `list_specs()` as fallback.
- **D-08:** Response fields identical to `find_spec_clause` results: `spec_id`, `release`, `section_number`, `verbatim_text`, `page_start`, `citation`. No new DB fields or schema changes needed.
- **D-09:** No OpenAI call whatsoever — pure DB lookup via `LIKE 'section_number%'` or equivalent Supabase filter. Verified by success criteria (cost dashboard shows no OpenAI calls).

### Rate Limiting (AUTH-01)
- **D-10:** Fixed window rate limiting: 60 requests per minute per API key. Counter stored in-memory as `Map<keyId, { count: number; windowStart: number }>`. Window resets at the start of each minute.
- **D-11:** On limit exceeded, return HTTP 429 with JSON body `{ error: 'Rate limit exceeded. 60 req/min per key.', retry_after: N }` plus `Retry-After: N` header (N = seconds until window resets).
- **D-12:** Rate limiter runs as Express middleware after auth validation (needs keyId to track per-key). Lives in `src/server/index.ts` or a dedicated `src/server/rateLimit.ts`.

### Auth Token Caching (AUTH-02)
- **D-13:** In-memory token cache: `Map<hash, { valid: boolean; keyId: string; expiry: number }>`. Cache key is the SHA-256 hash of the token (never the raw token). TTL = 5 minutes.
- **D-14:** 5-minute revocation lag is acceptable — internal-only use, maximum 5 engineers, acceptable security trade-off.
- **D-15:** Cache lookup happens inside `validateToken` (or a wrapper) before hitting Supabase. On cache miss, DB query runs and result is stored. On cache hit past expiry, evict and re-query.
- **D-16:** Cache lives as a module-level singleton in `src/server/auth.ts` (or passed as DI). Follows existing DI pattern — `validateToken` signature may accept an optional cache parameter.

### Session Cap (AUTH-03)
- **D-17:** `MAX_SESSIONS = 100` constant. When a new session is requested and `transports.size >= MAX_SESSIONS`, return HTTP 503 with `{ error: 'Server at capacity. Try again later.' }`.
- **D-18:** Session cap check goes in the POST `/mcp` handler before creating a new `StreamableHTTPServerTransport`.

### Claude's Discretion
- Exact SQL/Supabase filter syntax for prefix section match
- Whether auth cache is a module singleton or constructor-injected
- Rate limit middleware file location (inline in index.ts vs separate file)
- Pre-ingest URL validation script location (src/scripts/ following create-key.ts pattern)

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Requirements
- `.planning/REQUIREMENTS.md` — Phase 2 requirements: AUTH-01, AUTH-02, AUTH-03, SRCH-04, CORP-02

### Existing Implementation
- `src/ingest/corpus.ts` — Current 3-spec CORPUS array; Phase 2 expands this to 24 entries
- `src/server/tools/findSpecClause.ts` — `hybridFuse`, `findSpecClause`, `ToolError` pattern to follow for `getSpecSection`
- `src/server/tools/listSpecs.ts` — Simpler tool pattern (no OpenAI) — `getSpecSection` is closer to this
- `src/server/index.ts` — Where rate limiter middleware and session cap go; `MAX_SESSIONS` cap check in POST `/mcp`
- `src/server/auth.ts` — `validateToken`; AUTH-02 cache wraps this function
- `src/shared/types.ts` — `ToolError` type and `SearchResult` fields; `NOT_FOUND` code needs to be added to `ToolError['code']` union
- `src/db/schema.sql` — `spec_chunks` table; `section_number` column is the filter target for `get_spec_section`

### No additional external specs — requirements fully captured in decisions above.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `findSpecClause.ts` — Response shape, `ToolError` pattern, and error messages are the template for `getSpecSection`
- `listSpecs.ts` — No-embedding tool pattern; `getSpecSection` is structurally similar (direct DB query, no OpenAI)
- `src/scripts/create-key.ts` — Pattern for standalone scripts; pre-ingest URL validator follows this structure
- `transports: Map<string, StreamableHTTPServerTransport>` in `index.ts` — `transports.size` is the session count for AUTH-03 cap check
- `sessionKeyIds: Map<string, string>` in `index.ts` — `keyId` is available after auth; rate limiter reads from this

### Established Patterns
- Tool functions return `ToolError | SuccessType` — never throw across module boundaries. `getSpecSection` must follow this.
- Dependency injection: `supabase` passed as parameter. Rate limit cache and auth cache follow same pattern (no globals or use module-level Map if justified by simplicity).
- Error code discriminant: `ToolError['code']` union — `NOT_FOUND` must be added to this union in `src/shared/types.ts`.
- `normalizeSpecId` in `src/shared/normalize.ts` — already handles spec ID normalization; `getSpecSection` should call this on `spec_id` input.

### Integration Points
- `get_spec_section` registers as a new tool in `server.setRequestHandler(ListToolsRequestSchema)` and the `CallToolRequestSchema` switch in `src/server/index.ts`
- Rate limiter middleware goes between auth middleware and route handlers in `src/server/index.ts`
- Auth cache lives in `src/server/auth.ts` — wraps the existing `validateToken` function

</code_context>

<specifics>
## Specific Ideas

- `get_spec_section` with prefix match: `"7.2.3"` is exact (still matches via prefix), `"7.2"` returns subsections — both behaviors come from a single `LIKE 'section_number%'` filter
- Fixed window rate limit is chosen deliberately over sliding window — internal-only use, boundary burst not a concern
- The auth cache stores hashes (not raw tokens) — consistent with the existing security model where raw tokens are never stored

</specifics>

<deferred>
## Deferred Ideas

- README and CORPUS.md — Phase 3 (DX-01, DX-02)
- Internal rollout (DX-03) — Phase 3
- pdfjs-dist 5.x upgrade (INFRA-V2-01) — v2 requirement, not Phase 2
- Sliding window rate limiting — deferred in favor of fixed window; reconsider at external-user scale
- Per-release query filtering in tool descriptions (SRCH-V2-02) — v2 requirement

</deferred>

---

*Phase: 02-corpus-and-features*
*Context gathered: 2026-04-25*
