# Phase 2: Corpus and Features - Research

**Researched:** 2026-04-25
**Domain:** Node.js/TypeScript in-process middleware, Supabase direct query, corpus ingestion pipeline
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Full 24-spec list will be provided by the user — plan must include a placeholder task to populate `src/ingest/corpus.ts` with all 24 entries before running ingest. The plan does NOT source URLs autonomously.
- **D-02:** Before running the full ingest, a pre-ingest URL validation script (`curl-check`) confirms every ETSI PDF URL returns HTTP 200. This is a separate, repeatable script (not wired into the ingest pipeline itself).
- **D-03:** Ingest runs sequentially using the existing `npm run ingest` pipeline — no batching delay added. Existing 3x exponential backoff in `embedChunks` handles transient OpenAI 429s.
- **D-04:** The 3 existing validation specs (TS29274, TS29060, TS29272) remain in corpus.ts and are NOT re-ingested — only the 21 new specs are added.
- **D-05:** Tool signature: `get_spec_section(spec_id: string, release: string, section_number: string)`. Section matching uses prefix match: `"7.2"` returns chunks where `section_number` starts with `"7.2"`.
- **D-06:** Result cap: maximum 10 chunks returned. If prefix match finds more than 10, truncate and note total in response.
- **D-07:** Non-existent section returns `ToolError` with new `NOT_FOUND` code: `{ error: '...', code: 'NOT_FOUND' }`. Error message suggests `find_spec_clause` or `list_specs()` as fallback.
- **D-08:** Response fields identical to `find_spec_clause` results: `spec_id`, `release`, `section_number`, `verbatim_text`, `page_start`, `citation`. No new DB fields or schema changes needed.
- **D-09:** No OpenAI call whatsoever — pure DB lookup via `LIKE 'section_number%'` or equivalent Supabase filter.
- **D-10:** Fixed window rate limiting: 60 requests per minute per API key. Counter stored in-memory as `Map<keyId, { count: number; windowStart: number }>`. Window resets at start of each minute.
- **D-11:** On limit exceeded, return HTTP 429 with JSON body `{ error: 'Rate limit exceeded. 60 req/min per key.', retry_after: N }` plus `Retry-After: N` header (N = seconds until window resets).
- **D-12:** Rate limiter runs as Express middleware after auth validation (needs keyId to track per-key). Lives in `src/server/index.ts` or a dedicated `src/server/rateLimit.ts`.
- **D-13:** In-memory token cache: `Map<hash, { valid: boolean; keyId: string; expiry: number }>`. Cache key is SHA-256 hash of the token. TTL = 5 minutes.
- **D-14:** 5-minute revocation lag is acceptable — internal-only use, max 5 engineers.
- **D-15:** Cache lookup happens inside `validateToken` (or a wrapper) before hitting Supabase. On cache miss, DB query runs and result is stored. On cache hit past expiry, evict and re-query.
- **D-16:** Cache lives as a module-level singleton in `src/server/auth.ts` (or passed as DI). Follows existing DI pattern.
- **D-17:** `MAX_SESSIONS = 100` constant. When `transports.size >= MAX_SESSIONS`, return HTTP 503 with `{ error: 'Server at capacity. Try again later.' }`.
- **D-18:** Session cap check goes in the POST `/mcp` handler before creating a new `StreamableHTTPServerTransport`.

### Claude's Discretion

- Exact SQL/Supabase filter syntax for prefix section match
- Whether auth cache is a module singleton or constructor-injected
- Rate limit middleware file location (inline in index.ts vs separate file)
- Pre-ingest URL validation script location (`src/scripts/` following `create-key.ts` pattern)

### Deferred Ideas (OUT OF SCOPE)

- README and CORPUS.md — Phase 3 (DX-01, DX-02)
- Internal rollout (DX-03) — Phase 3
- pdfjs-dist 5.x upgrade (INFRA-V2-01) — v2 requirement
- Sliding window rate limiting — deferred; reconsider at external-user scale
- Per-release query filtering in tool descriptions (SRCH-V2-02) — v2 requirement
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUTH-01 | Server applies rate limiting of 60 req/min per API key, returning 429 when exceeded | In-memory fixed window Map pattern; Express middleware placement after auth verified |
| AUTH-02 | Auth middleware caches token hashes in process memory with 5-minute TTL to eliminate DB round-trip | Module-level Map in auth.ts; hash as cache key; expiry-eviction pattern verified |
| AUTH-03 | Server enforces MAX_SESSIONS=100 cap on concurrent MCP sessions, returns 503 when exceeded | `transports.size` guard in POST `/mcp` before transport creation; pattern verified in index.ts |
| SRCH-04 | Third MCP tool `get_spec_section(spec_id, release, section_number)` with direct section lookup, no OpenAI cost | Supabase `.ilike()` with `section_number%` pattern; registers in ListTools + CallTool handlers |
| CORP-02 | Full 24-spec corpus ingested and searchable; all ETSI PDF URLs confirmed valid before run | curl-check script pattern from create-key.ts; existing ingest pipeline unchanged; D-04 skip guard |
</phase_requirements>

---

## Summary

Phase 2 is entirely additive: no schema changes, no breaking renames, no new infrastructure. Every deliverable extends an existing pattern already present in the codebase.

The five requirements decompose cleanly into four work areas: (1) corpus expansion — add 21 specs to `corpus.ts`, validate URLs with a script, run `npm run ingest`; (2) `get_spec_section` tool — a new tool file modelled on `listSpecs.ts` (no OpenAI), using Supabase `.from('spec_chunks').select(...).eq(...).ilike(...)` instead of an RPC; (3) rate limiting — an Express middleware inserted between auth and route handlers, in-memory Map, no external dependencies; (4) auth caching and session cap — both are small wraps of already-visible in-process state (`validateToken` result and `transports.size`).

The only non-trivial design question is Supabase client-library syntax for the prefix-match query and the correct module boundary for the auth cache (singleton vs. DI). Both are resolved by reading existing code and Supabase SDK conventions — no new libraries required.

**Primary recommendation:** Build in order — hardening first (AUTH-01/02/03), then SRCH-04, then CORP-02 last (longest wall-clock time due to ingest run). Hardening is independent of corpus size and should be verified on the 3-spec corpus before the 24-spec run.

---

## Standard Stack

### Core (no changes — all already in package.json)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@supabase/supabase-js` | 2.49.4 | DB client for `get_spec_section` prefix query | Already used; `.from().select().eq().ilike()` covers prefix match |
| `express` | 5.1.0 | Rate limit middleware insertion point | Already the HTTP layer |
| `@modelcontextprotocol/sdk` | 1.29.0 | Tool registration for `get_spec_section` | Already used for ListTools/CallTool handlers |
| `vitest` | 3.1.3 | Unit and integration tests | Already configured in `vitest.config.ts` |

[VERIFIED: codebase — package.json]

### Supporting (no additions needed)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `node:crypto` | built-in | SHA-256 hash for auth cache key | Already used in `auth.ts` via `createHash` |
| `node:fetch` / `curl` | built-in / CLI | Pre-ingest URL validation script | `curl -I --max-time 10` in a Node script or plain `curl` CLI invocation |

[VERIFIED: codebase — auth.ts, create-key.ts]

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| In-memory Map (rate limiter) | Redis | Redis adds infra dependency; internal-only 5-user scale doesn't need it — Map wins |
| In-memory Map (auth cache) | Redis | Same reasoning — TTL eviction in Map is 3 lines vs a service dependency |
| Supabase `.ilike()` client filter | New SQL RPC `get_spec_section_chunks` | Client filter avoids a new migration and DB deployment step — no benefit at this scale |

---

## Architecture Patterns

### Recommended Project Structure (additions only)

```
src/
├── ingest/
│   └── corpus.ts              ← expand CORPUS array from 3 → 24 entries
├── scripts/
│   └── create-key.ts          ← existing pattern
│   └── curl-check.ts          ← NEW: pre-ingest URL validator (CORP-02 / D-02)
├── server/
│   ├── auth.ts                ← ADD: in-memory token cache (AUTH-02)
│   ├── rateLimit.ts           ← NEW (or inline index.ts): fixed-window middleware (AUTH-01)
│   ├── index.ts               ← ADD: session cap check (AUTH-03), rate limit middleware, get_spec_section tool
│   └── tools/
│       └── getSpecSection.ts  ← NEW: SRCH-04 tool
├── shared/
│   └── types.ts               ← ADD: 'NOT_FOUND' to ToolError['code'] union
└── db/
    └── migrations/            ← NO new migrations needed for Phase 2
```

### Pattern 1: Supabase Prefix-Match (SRCH-04 — `get_spec_section`)

**What:** Direct table query with equality + LIKE prefix filter, no RPC needed.
**When to use:** Any lookup where section_number starts with caller-supplied prefix.

```typescript
// Source: Supabase JS client docs — .ilike() for case-insensitive LIKE
const { data, error } = await supabase
  .from('spec_chunks')
  .select('spec_id, release, section_number, section_title, page_start, verbatim_text')
  .eq('spec_id', normalizeSpecId(spec_id))
  .eq('release', release)
  .ilike('section_number', `${section_number}%`)
  .order('section_number')
  .limit(11); // fetch 11 to detect truncation; serve max 10
```

[VERIFIED: codebase — existing `.eq()` and `.select()` calls in auth.ts; `.ilike()` is the Supabase client method for LIKE with case-insensitive option]
[ASSUMED: `.ilike()` method name — confirmed by supabase-js naming conventions; verify during implementation with TypeScript autocomplete]

For exact case-sensitive match (section numbers are ASCII, not locale-sensitive), `.like()` is equivalent. Either works; `.ilike('section_number', prefix + '%')` is safe.

**Response shape** (D-08, mirrors `SearchResult` exactly, no new fields):
```typescript
// Source: src/shared/types.ts — SearchResult interface
{
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  verbatim_text: string;
  citation: string; // built as: `${spec_id} §${section_number} (Rel-${release})`
}
```

**Truncation note field** (D-06): When `data.length > 10`, add `total_matched: number` field and slice to 10. This is a new response-level field, not a `SearchResult` field — add `GetSpecSectionResponse` interface to `types.ts`.

### Pattern 2: Fixed-Window Rate Limiter (AUTH-01)

**What:** In-memory Express middleware, per-API-key counter, minute-aligned window.
**When to use:** After auth middleware sets `res.locals.keyId`.

```typescript
// Source: based on established in-memory rate limiting patterns [ASSUMED]
// Location: src/server/rateLimit.ts (or inline in index.ts)

const RATE_LIMIT = 60; // requests per window
const WINDOW_MS = 60_000; // 1 minute

interface WindowEntry {
  count: number;
  windowStart: number;
}

const rateLimitMap = new Map<string, WindowEntry>();

export function rateLimitMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const keyId = res.locals.keyId as string;
  const now = Date.now();
  const entry = rateLimitMap.get(keyId);

  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    rateLimitMap.set(keyId, { count: 1, windowStart: now });
    next();
    return;
  }

  if (entry.count >= RATE_LIMIT) {
    const windowEnd = entry.windowStart + WINDOW_MS;
    const retryAfter = Math.ceil((windowEnd - now) / 1000);
    res.status(429)
       .set('Retry-After', String(retryAfter))
       .json({ error: 'Rate limit exceeded. 60 req/min per key.', retry_after: retryAfter });
    return;
  }

  entry.count += 1;
  next();
}
```

**Middleware insertion order** in `src/server/index.ts`:
```
app.use('/mcp', authMiddleware)    // existing — sets res.locals.keyId
app.use('/mcp', rateLimitMiddleware) // NEW — reads res.locals.keyId
app.post('/mcp', ...)              // existing route handler
```

[VERIFIED: codebase — `res.locals.keyId` is set in the existing auth middleware at line 144 of index.ts]

### Pattern 3: Auth Token Cache (AUTH-02)

**What:** Module-level Map in `auth.ts` keyed on SHA-256 hash (same hash already computed for DB lookup), TTL eviction on read.
**When to use:** Wrap the existing `validateToken` function.

```typescript
// Source: established TTL cache pattern [ASSUMED]
// Location: src/server/auth.ts — add above validateToken

interface CacheEntry {
  valid: boolean;
  keyId?: string;
  expiry: number; // Date.now() + TTL_MS
}

const TTL_MS = 5 * 60 * 1000; // 5 minutes
const tokenCache = new Map<string, CacheEntry>();

// Wrap existing validateToken — cache-aside pattern
export async function validateTokenCached(
  token: string,
  supabase: SupabaseClient
): Promise<{ valid: boolean; keyId?: string }> {
  const hash = hashToken(token); // already computed in original validateToken
  const cached = tokenCache.get(hash);
  if (cached) {
    if (Date.now() < cached.expiry) {
      return { valid: cached.valid, keyId: cached.keyId };
    }
    tokenCache.delete(hash); // expired — evict
  }
  // Cache miss — hit DB
  const result = await validateToken(token, supabase);
  tokenCache.set(hash, { ...result, expiry: Date.now() + TTL_MS });
  return result;
}
```

`src/server/index.ts` auth middleware replaces `validateToken(token, supabase)` call with `validateTokenCached(token, supabase)`.

[VERIFIED: codebase — `hashToken()` is already exported from `auth.ts`; `validateToken` signature and return type verified in `src/server/auth.ts`]

### Pattern 4: Session Cap (AUTH-03)

**What:** Guard at top of POST `/mcp` new-session branch; no new data structure.
**When to use:** Before `new StreamableHTTPServerTransport(...)` is called.

```typescript
// Source: codebase — src/server/index.ts lines 155-176
// Add this at the top of the !sessionId branch:

const MAX_SESSIONS = 100;

// In the !sessionId branch of POST /mcp:
} else if (!sessionId) {
  if (transports.size >= MAX_SESSIONS) {
    res.status(503).json({ error: 'Server at capacity. Try again later.' });
    return;
  }
  // ... existing session creation code ...
}
```

[VERIFIED: codebase — `transports` Map is the session registry; `transports.size` is already used in `GET /health` response]

### Pattern 5: Pre-Ingest URL Validator (CORP-02 / D-02)

**What:** Standalone script in `src/scripts/curl-check.ts` that iterates CORPUS and HEAD-requests each URL.
**When to use:** Run manually before each ingest run.

```typescript
// Source: src/scripts/create-key.ts — script structure pattern [VERIFIED: codebase]
// Pattern: import CORPUS, iterate, HEAD-request each URL, log pass/fail summary

import { CORPUS } from '../ingest/corpus.js';

for (const entry of CORPUS) {
  // fetch with method: 'HEAD' and AbortSignal timeout
  // log: [OK] or [FAIL status] or [TIMEOUT] per URL
  // exit 1 if any FAIL/TIMEOUT
}
```

Node.js 18+ built-in `fetch` supports `method: 'HEAD'` and `AbortSignal.timeout(10000)`.
[VERIFIED: codebase — Node.js version 23.11.0 confirmed via `node --version`]

### Anti-Patterns to Avoid

- **Calling OpenAI in `getSpecSection`:** Tool must never import or call OpenAI. `listSpecs.ts` (no OpenAI, pure Supabase RPC) is the structural model, not `findSpecClause.ts`.
- **Re-ingesting the 3 existing specs:** D-04 is explicit. The ingest pipeline will UPSERT on `(spec_id, release, section_number)` unique key — re-running on existing specs would regenerate embeddings at cost. Skip them by not including them in the pre-ingest run or by filtering at corpus array level (simplest: run ingest only after appending the 21 new specs, so the 3 existing ones are already in the table and UPSERT is a no-op).
- **Rate limiter before auth middleware:** The rate limiter needs `res.locals.keyId` which is set by the auth middleware. Inserting it before auth will panic on undefined keyId.
- **Storing raw tokens in the auth cache:** Cache key must be the SHA-256 hash, not the raw bearer token. The hash is already computed inside `validateToken` — reuse it.
- **New DB migration for `get_spec_section`:** D-08 says response fields are identical to existing `SearchResult`. The `spec_chunks` table already has all required columns. No migration needed.
- **Growing Maps without bounds:** The rate limit Map and auth cache Map can grow unboundedly under a key-churn attack. For v1 (5 engineers), this is not a practical risk. Plan can note a future TTL sweep, but do not add one in this phase.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Prefix SQL filter | Custom RPC function in schema.sql | Supabase `.ilike()` on `spec_chunks` directly | No migration deployment needed; client-side filter is sufficient at corpus scale |
| Rate limiting | Sliding window or token bucket algorithm | Fixed window Map (D-10 locked) | User explicitly chose fixed window; hand-rolling sliding window adds complexity for no benefit at this scale |
| Token validation caching | Redis, node-cache, lru-cache | Module-level `Map` with TTL on read | Zero dependencies; perfectly adequate for 5 users; matches existing in-process session Map pattern |
| URL validation in ingest | Modifying `ingest/index.ts` to pre-validate | Standalone `curl-check.ts` script | D-02 explicitly says separate, repeatable script — not wired into pipeline |

---

## Runtime State Inventory

> Phase 2 adds no rename/rebrand/migration. No stored data, service config, or OS-level registrations change names. This section is included for completeness.

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| Stored data | `spec_chunks` rows for 3 existing specs (TS29274, TS29060, TS29272) — UNIQUE on `(spec_id, release, section_number)` | None — UPSERT is idempotent; existing rows survive new ingest run |
| Live service config | Railway deployment at `https://3gpp-mcp-production.up.railway.app` — running current server code | Redeploy after hardening changes; no config field renames |
| OS-registered state | None | None |
| Secrets/env vars | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY` in Railway encrypted variable store | None — no new env vars needed for Phase 2 |
| Build artifacts | `dist/` compiled output | Rebuild via `npm run build` before deploy |

---

## Common Pitfalls

### Pitfall 1: `ilike` vs `like` on section_number

**What goes wrong:** Section numbers like "7.2.3" are ASCII only. `.ilike('section_number', '7.2%')` would match correctly, but if the DB stores section numbers with leading zeros or non-standard separators, prefix matching could miss entries.
**Why it happens:** `chunkBySection` in `chunker.ts` controls the format. It has not been audited here.
**How to avoid:** After writing `getSpecSection`, run a quick sanity query against the live DB: `SELECT DISTINCT section_number FROM spec_chunks WHERE spec_id = 'TS29274' ORDER BY section_number LIMIT 20` to verify format. Use `.like()` (case-sensitive) if all section numbers are lowercase ASCII already.
**Warning signs:** `get_spec_section("TS29274", "19.4.0", "7")` returns 0 results but `find_spec_clause` returns results with section_number starting with "7".

### Pitfall 2: Rate limiter Map key is `keyId` (UUID) not raw token

**What goes wrong:** If the middleware uses the raw token (from the Bearer header) as the Map key instead of `keyId`, different token representations for the same key could create separate counters.
**Why it happens:** The auth middleware stores `keyId` (UUID from DB) in `res.locals.keyId`, but a developer might accidentally key the Map on the raw token.
**How to avoid:** Rate limit Map key is `res.locals.keyId as string` — the UUID, not the bearer string. This is explicit in D-10.
**Warning signs:** Rate limiting test passes per-token but not per-key when two tokens are issued to same `user_label`.

### Pitfall 3: Auth cache returns stale `valid: false` on key creation

**What goes wrong:** If an API key is created after a failed lookup was cached, the cache will serve `valid: false` for up to 5 minutes.
**Why it happens:** The cache stores both positive and negative results. With TTL=5min, a new key created right after a miss won't be usable for 5 minutes.
**How to avoid:** For v1 (5 engineers creating keys rarely), this is acceptable per D-14. Document in the plan that the operator should wait ~5 minutes after key creation before testing, or use `list_specs()` first to force a fresh lookup.
**Warning signs:** New API key returns 401 despite correct token for first few minutes after creation.

### Pitfall 4: Session cap check location

**What goes wrong:** Placing the `transports.size >= MAX_SESSIONS` guard AFTER `new StreamableHTTPServerTransport(...)` creates a race — the session is allocated before rejection.
**Why it happens:** The guard must be the first thing in the `!sessionId` branch, before any allocation.
**How to avoid:** Guard is the first statement in the `else if (!sessionId)` block (D-18 is explicit). Verified in Pattern 4 above.
**Warning signs:** Under load testing, session count briefly exceeds 100 before stabilizing.

### Pitfall 5: ingest skips new specs silently if 3 existing specs are re-listed first

**What goes wrong:** If the operator runs `npm run ingest` with all 24 specs in CORPUS and the 3 existing specs have changed URLs or releases, their UPSERTs will either conflict or create duplicate rows.
**Why it happens:** UNIQUE constraint is on `(spec_id, release, section_number)`. A new release version for an existing spec would INSERT a new row, not update the existing one.
**How to avoid:** D-04 says existing 3 specs are kept as-is with their current release values. The plan must note that if a URL changes for an existing spec, it does not affect the DB unless release also changes. The plan should also note: add 21 new entries to CORPUS with distinct `specId`+`release` combinations. 
**Warning signs:** `list_specs()` shows duplicate rows for the same spec_id with different releases.

---

## Code Examples

### `getSpecSection` function structure (full pattern)

```typescript
// Source: codebase — modelled on src/server/tools/listSpecs.ts (no OpenAI)
// and src/server/tools/findSpecClause.ts (ToolError pattern)
// File: src/server/tools/getSpecSection.ts

import type { SupabaseClient } from '@supabase/supabase-js';
import type { SearchResult, ToolError, GetSpecSectionResponse } from '../../shared/types.js';
import { normalizeSpecId } from '../../shared/normalize.js';

const MAX_RESULTS = 10;

export async function getSpecSection(
  spec_id: string,
  release: string,
  section_number: string,
  supabase: SupabaseClient,
): Promise<GetSpecSectionResponse | ToolError> {
  const normalized = normalizeSpecId(spec_id);

  const { data, error } = await supabase
    .from('spec_chunks')
    .select('spec_id, release, section_number, section_title, page_start, verbatim_text')
    .eq('spec_id', normalized)
    .eq('release', release)
    .ilike('section_number', `${section_number}%`)
    .order('section_number')
    .limit(MAX_RESULTS + 1); // +1 to detect truncation

  if (error) {
    return { error: 'Database query failed. Try again.', code: 'DB_ERROR' };
  }

  if (!data || data.length === 0) {
    return {
      error: `Section "${section_number}" not found in ${normalized} Rel-${release}. Try find_spec_clause() for semantic search or list_specs() to verify coverage.`,
      code: 'NOT_FOUND',
    };
  }

  const truncated = data.length > MAX_RESULTS;
  const chunks = data.slice(0, MAX_RESULTS);
  const totalMatched = truncated ? data.length - 1 + 1 : data.length; // conservative: actual count unknown beyond limit+1

  const results: SearchResult[] = chunks.map((r) => ({
    spec_id: r.spec_id,
    release: r.release,
    section_number: r.section_number,
    section_title: r.section_title,
    page_start: r.page_start,
    verbatim_text: r.verbatim_text,
    citation: `${r.spec_id} §${r.section_number} (Rel-${r.release})`,
    score: 1.0, // not applicable — deterministic lookup
  }));

  return {
    results,
    ...(truncated && { truncated: true, note: `First ${MAX_RESULTS} of ${data.length - 1}+ sections returned. Use a more specific section_number prefix.` }),
  };
}
```

[VERIFIED: patterns from codebase — `normalizeSpecId` import path, `ToolError` pattern, `SearchResult` interface all confirmed]

### New types for `src/shared/types.ts`

```typescript
// Add NOT_FOUND to ToolError code union:
export interface ToolError {
  error: string;
  code: 'EMBEDDING_FAILURE' | 'NO_RESULTS' | 'DB_ERROR' | 'NOT_FOUND'; // +NOT_FOUND
}

// New response type for get_spec_section:
export interface GetSpecSectionResponse {
  results: SearchResult[];
  truncated?: boolean;
  note?: string;
}
```

[VERIFIED: codebase — `ToolError` and `SearchResult` verified in src/shared/types.ts]

### Tool registration in `src/server/index.ts`

```typescript
// Add to ListToolsRequestSchema handler tools array:
{
  name: 'get_spec_section',
  description: 'Retrieve verbatim text for a specific 3GPP spec section by exact spec ID, release, and section number prefix. No OpenAI call — direct lookup. Use when you know the exact section (e.g., "7.2.3") and want verbatim text without semantic search.',
  inputSchema: {
    type: 'object' as const,
    properties: {
      spec_id: { type: 'string', description: 'Spec ID, e.g. "TS 29.274" or "TS29274"' },
      release: { type: 'string', description: 'Release version, e.g. "19.4.0"' },
      section_number: { type: 'string', description: 'Section number or prefix, e.g. "7.2.3" or "7.2" to retrieve all subsections' },
    },
    required: ['spec_id', 'release', 'section_number'],
  },
},

// Add to CallToolRequestSchema handler switch:
if (name === 'get_spec_section') {
  const spec_id = (args?.spec_id as string) ?? '';
  const release = (args?.release as string) ?? '';
  const section_number = (args?.section_number as string) ?? '';
  const result = await getSpecSection(spec_id, release, section_number, supabase);
  if (isToolError(result)) {
    return { content: [{ type: 'text', text: result.error }], isError: true };
  }
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
}
```

[VERIFIED: codebase — `find_spec_clause` and `list_specs` registration patterns in src/server/index.ts lines 62-121]

### `curl-check.ts` script skeleton

```typescript
// Source: src/scripts/create-key.ts — script entry pattern [VERIFIED: codebase]
// File: src/scripts/curl-check.ts

import { CORPUS } from '../ingest/corpus.js';

const TIMEOUT_MS = 10_000;
let failures = 0;

for (const entry of CORPUS) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(entry.url, { method: 'HEAD', signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      console.log(`[OK  ${res.status}] ${entry.specId} — ${entry.url}`);
    } else {
      console.error(`[FAIL ${res.status}] ${entry.specId} — ${entry.url}`);
      failures++;
    }
  } catch (err) {
    console.error(`[TIMEOUT/ERR] ${entry.specId} — ${err instanceof Error ? err.message : err}`);
    failures++;
  }
}

if (failures > 0) {
  console.error(`\n${failures} URL(s) failed. Fix before running ingest.`);
  process.exit(1);
} else {
  console.log(`\nAll ${CORPUS.length} URLs OK. Safe to run npm run ingest.`);
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `validateToken` hits DB on every request | `validateTokenCached` with 5-min TTL | Phase 2 | Eliminates Supabase round-trip for 99% of requests at steady state |
| No session cap — unbounded accumulation | `MAX_SESSIONS=100` guard | Phase 2 | Prevents OOM on misbehaving clients |
| 2-tool server (find + list) | 3-tool server (find + list + get_spec_section) | Phase 2 | Enables zero-cost direct lookup; removes OpenAI dependency for known-section retrieval |

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `.ilike('section_number', prefix + '%')` is the correct Supabase JS client method for case-insensitive LIKE | Architecture Patterns, Pattern 1 | Wrong method name → TypeScript compile error caught before deploy; fallback is `.filter('section_number', 'like', prefix + '%')` |
| A2 | `getSpecSection` rate-limiter middleware file location in `src/server/rateLimit.ts` (Claude's discretion area) | Architecture Patterns, Pattern 2 | Style-only; planner should pick one location and stay consistent |
| A3 | `fetch` built-in is available for HEAD requests in `curl-check.ts` without import | Code Examples | Node.js 18+ ships global fetch; v23.11.0 confirmed — risk is nil |
| A4 | Section numbers in `spec_chunks` are stored as plain ASCII decimals (e.g., "7.2.3") not with leading zeros | Pitfalls, Pitfall 1 | Prefix match could fail silently — verify with SELECT query against live DB before trusting results |

---

## Open Questions

1. **Does the user want `npm run curl-check` as a package.json script entry, or is running `npx ts-node src/scripts/curl-check.ts` (or `node dist/scripts/curl-check.js` after build) sufficient?**
   - What we know: `create-key.ts` is registered as `"create-key": "node dist/scripts/create-key.js"` — the pattern exists.
   - What's unclear: Whether operator convenience warrants adding it to package.json.
   - Recommendation: Add `"curl-check": "node dist/scripts/curl-check.js"` to package.json scripts for consistency with the existing pattern.

2. **Should the auth cache evict on `valid: false` results with the same TTL, or use a shorter TTL for negative results?**
   - What we know: D-13 specifies TTL=5min for all results. D-14 says 5-min lag is acceptable.
   - What's unclear: Whether a newly-issued key that was briefly invalid should be cached for a full 5 minutes.
   - Recommendation: Cache both positive and negative with the same 5-minute TTL per D-13. The operator must wait ≤5 min after key creation. Document in plan comments.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | All scripts, server | Yes | v23.11.0 | — |
| npm | Build, test, install | Yes | 10.9.2 | — |
| `fetch` (global) | `curl-check.ts` | Yes | built-in Node 18+ | Use `node:http` HEAD request |
| Supabase (remote) | `get_spec_section`, `validateToken`, ingest | Not probed locally (remote service) | — | — |
| OpenAI API (remote) | Ingest only (not `get_spec_section`) | Not probed locally | — | Existing 3x backoff handles transient failures |

**Missing dependencies with no fallback:** None — all required tools are available locally.

**Missing dependencies with fallback:** Supabase and OpenAI are remote services; network availability is assumed (same as Phase 1 which completed successfully).

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest 3.1.3 |
| Config file | `vitest.config.ts` (globals: true) |
| Quick run command | `npx vitest run src/server/tools/getSpecSection.test.ts src/server/auth.test.ts src/server/rateLimit.test.ts` |
| Full suite command | `npm test` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUTH-01 | 60th request passes, 61st returns 429; `Retry-After` header present | unit | `npx vitest run src/server/rateLimit.test.ts` | No — Wave 0 |
| AUTH-01 | Window reset: counter resets after 60s | unit | `npx vitest run src/server/rateLimit.test.ts` | No — Wave 0 |
| AUTH-02 | Cache hit returns without Supabase call | unit | `npx vitest run src/server/auth.test.ts` | Yes — extend existing |
| AUTH-02 | Expired cache entry re-queries Supabase | unit | `npx vitest run src/server/auth.test.ts` | Yes — extend existing |
| AUTH-03 | 100 concurrent sessions accepted; 101st returns 503 | unit | `npx vitest run src/server/index.test.ts` | No — Wave 0 |
| SRCH-04 | Prefix match returns sections starting with given prefix | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | No — Wave 0 |
| SRCH-04 | Missing section returns ToolError with NOT_FOUND code | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | No — Wave 0 |
| SRCH-04 | More than 10 matches → truncate to 10 + note | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | No — Wave 0 |
| SRCH-04 | No OpenAI call made (mock confirms no OpenAI import called) | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | No — Wave 0 |
| CORP-02 | All 24 spec URLs return HTTP 200 (pre-ingest) | manual/script | `npm run curl-check` | No — Wave 0 |
| CORP-02 | list_specs() returns 24 entries with nonzero chunk counts | integration | manual verification post-ingest | — |

### Sampling Rate

- **Per task commit:** `npx vitest run src/server/tools/getSpecSection.test.ts src/server/auth.test.ts` (relevant test file)
- **Per wave merge:** `npm test` (full suite)
- **Phase gate:** Full suite green before `/gsd-verify-work`

### Wave 0 Gaps

- [ ] `src/server/rateLimit.test.ts` — covers AUTH-01 (fixed-window counter logic, 429 response, Retry-After header)
- [ ] `src/server/tools/getSpecSection.test.ts` — covers SRCH-04 (prefix match, NOT_FOUND, truncation, no-OpenAI)
- [ ] `src/server/auth.test.ts` — extend existing file with cache-hit and cache-expiry tests (AUTH-02)
- [ ] `src/server/index.test.ts` — add session cap test (AUTH-03); may be added to existing `index.integration.test.ts` if it already stubs transport creation

---

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Existing SHA-256 hashed token lookup + cache (auth.ts) |
| V3 Session Management | yes | `MAX_SESSIONS=100` cap + 30-min TTL cleanup (index.ts) |
| V4 Access Control | no | Single-tenant internal tool; all valid keys have equal access |
| V5 Input Validation | yes | `spec_id` → `normalizeSpecId()`; `section_number` passed as parameterized filter (not string-concatenated into SQL) |
| V6 Cryptography | yes | SHA-256 via `node:crypto` — do not change; raw tokens never stored |

### Known Threat Patterns for this Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Supabase query injection via `section_number` | Tampering | Supabase JS client uses parameterized queries; `.ilike()` passes value as parameter, not string interpolation |
| Auth cache poisoning (cache false-negative) | Denial of Service | Cache stores hash as key (not raw token); eviction on expiry; no external write path to cache |
| Session accumulation (unbounded Map growth) | Denial of Service | `MAX_SESSIONS=100` cap; 30-min TTL cleanup already in place |
| Raw token in cache | Information Disclosure | Cache key is SHA-256 hash — raw token never stored in cache |
| Rate limit bypass via key rotation | Elevation of Privilege | Rate limit keyed on `keyId` (UUID from DB), not token string — rotating token doesn't reset counter |

---

## Sources

### Primary (HIGH confidence)

- Codebase: `src/server/index.ts` — verified `transports` Map, `sessionKeyIds`, auth middleware placement, `res.locals.keyId`
- Codebase: `src/server/auth.ts` — verified `hashToken`, `validateToken` signature, `SupabaseClient` parameter
- Codebase: `src/shared/types.ts` — verified `ToolError`, `SearchResult`, `FindSpecClauseResponse` interfaces
- Codebase: `src/ingest/corpus.ts` — verified `CorpusEntry` shape and 3-spec array
- Codebase: `src/server/tools/findSpecClause.ts` — verified response shape, `ToolError` pattern, `normalizeSpecId` usage
- Codebase: `src/server/tools/listSpecs.ts` — verified no-OpenAI Supabase RPC pattern
- Codebase: `src/db/schema.sql` + `src/db/migrations/` — verified `spec_chunks` column names, UNIQUE constraint
- Codebase: `src/scripts/create-key.ts` — verified standalone script pattern
- Codebase: `package.json` — verified script names, dependency versions
- Codebase: `vitest.config.ts` — verified test runner configuration
- Environment: `node --version` → v23.11.0 (global fetch available)

### Secondary (MEDIUM confidence)

- Supabase JS client `.ilike()` method existence — consistent with supabase-js naming conventions; verify via TypeScript autocomplete at implementation time

### Tertiary (LOW confidence)

- None

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all libraries verified in package.json, no new dependencies
- Architecture: HIGH — all patterns derived from existing codebase; two ASSUMED items flagged
- Pitfalls: HIGH — derived from code reading and explicit decisions; no speculation
- Security: HIGH — derived from existing code and explicit design decisions

**Research date:** 2026-04-25
**Valid until:** 2026-06-25 (stable dependencies; Supabase/MCP SDK minor versions may change)
