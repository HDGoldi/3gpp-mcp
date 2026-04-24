# Phase 1: Validation - Research

**Researched:** 2026-04-24
**Domain:** MCP server validation — SDK upgrade, schema migration, test infrastructure, Railway deployment
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Upgrade `@modelcontextprotocol/sdk` from 1.12.1 → 1.29.0 and validate in one pass — do not treat them as separate tasks. Apply the `.reject()` → `.decline()` rename, fix any other breaking changes, and run tests together.
- **D-02:** Move `canvas` from `dependencies` to `optionalDependencies` only (VAL-02). Keep `pdfjs-dist` at 4.10.38. Do not upgrade `pdfjs-dist` to 5.x in this phase.
- **D-03:** Ship both unit tests (mocks) and integration tests (real infra). Unit tests are the existing vitest suite. Integration tests live in the same vitest suite, gated by env vars — they skip automatically when `SUPABASE_URL` is absent (checked in `beforeAll`).
- **D-04:** Integration test coverage required: ingestion pipeline end-to-end (run ingest on a real PDF, verify chunk counts in Supabase), `find_spec_clause` live query (verify verbatim result with `spec_id`, `section_number`, `corpus_miss`, `max_score`), `GET /health` endpoint (assert `{ ok: true, sessions: 0 }`), and `query_logs` DB write (OBS-03 startup health check).
- **D-05:** Phase 1 is done when both `npm test` (unit, no creds) and the env-gated integration tests pass with real credentials.
- **D-06:** Schema changes are applied via a migration runner script at `src/scripts/migrate.ts`. It reads and applies `.sql` files from `src/db/migrations/` in numeric-prefix order (e.g., `001-add-max-score.sql`).
- **D-07:** Migration files live at `src/db/migrations/` with numeric prefix naming. `schema.sql` remains the source-of-truth baseline; migration files represent changes on top of it.
- **D-08:** Remove the `_debug` wrapper entirely from `FindSpecClauseResponse`. Surface `corpus_miss` (boolean), `max_score` (float), and `suggestion` (string, only when `corpus_miss: true`) directly at the top level of the response alongside `results`. Both `corpus_miss` and `max_score` are always present on every response (not conditional on a miss). `_warn` stays as-is.
- **D-09:** When `corpus_miss: true`, include a `suggestion` string with actionable guidance (e.g., "Try list_specs() to check coverage..."). When `corpus_miss: false`, omit `suggestion`.
- **D-10:** Add a minimum-range guard to `hybridFuse`: `Math.max(rangeVec, 0.01)` before dividing, to prevent silent score collapse on spec-specific single-result queries.
- **D-11:** Server sends SSE keep-alive comments every 30 seconds on persistent GET /mcp connections (CORP-03) to prevent Railway's 60-second proxy timeout from dropping idle clients.

### Claude's Discretion

- Exact retry backoff parameters for VAL-03 (3 attempts, exponential — implementation details are Claude's call)
- OBS-02 chunk count assertion format (log level, prefix string)
- OBS-03 startup health check placement (middleware vs. app.listen callback)
- Exact integration test file structure within the vitest suite

### Deferred Ideas (OUT OF SCOPE)

- pdfjs-dist upgrade to 5.x — Phase 2 or standalone v2 requirement (INFRA-V2-01)
- `get_spec_section` tool (SRCH-04) — Phase 2
- Rate limiting (AUTH-01), auth caching (AUTH-02), session cap (AUTH-03) — Phase 2
- Full 24-spec corpus ingestion (CORP-02) — Phase 2
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| VAL-01 | MCP SDK upgrade 1.12.1 → 1.29.0 with `.reject()` → `.decline()` rename | SDK 1.29.0 already resolves via `^1.12.1` in npm; `package.json` pin must be updated to `^1.29.0`; no `.reject()` usage found in source — rename is a no-op in this codebase |
| VAL-02 | Move `canvas` to `optionalDependencies` | Single `package.json` field change; no code changes needed |
| VAL-03 | Retry logic (3 attempts, exponential) in `embedChunks` and `upsertChunks` | Neither has retry today; `fetchPdf` provides the reference retry pattern (delays array + loop) |
| VAL-04 | `GET /health` endpoint returning `{ ok: true, sessions: number }` | Express 5 route added before auth middleware; `transports.size` provides session count |
| CORP-01 | 3 validation specs ingested, chunk counts 50–1000 per spec | CORPUS array already has all 3 entries; ingest pipeline ready; OBS-02 assertion verifies range |
| CORP-03 | SSE keep-alive comments every 30 seconds on GET /mcp | SDK does not send keep-alives natively; must implement with `setInterval` + `res.write(': keep-alive\n\n')` before `transport.handleRequest` resolves |
| SRCH-01 | Optional `release` filter on `find_spec_clause` | `match_chunks` SQL function needs optional `filter_release text DEFAULT NULL` param + `WHERE` clause; migration required |
| SRCH-02 | Optional `spec_id` filter on `find_spec_clause` | Same migration as SRCH-01; add `filter_spec_id text DEFAULT NULL`; normalize input via `normalizeSpecId` before passing |
| SRCH-03 | `corpus_miss` as first-class response field (not in `_debug`) | D-08/D-09 changes to `FindSpecClauseResponse` type, `findSpecClause.ts` logic, `index.ts` dispatcher, and existing tests |
| OBS-01 | `max_score` float stored in `query_logs` | DB migration adds `max_score float` column; `logQuery` signature updated; `QueryLog` interface updated |
| OBS-02 | Ingestion asserts chunk count 50–1000 per spec | Add assertion in `src/ingest/index.ts` after `chunkBySection`; log prominent warning if outside range |
| OBS-03 | Startup health check: test insert-and-delete into `query_logs` | Run in `app.listen` callback; `console.warn` on failure; does not throw (server continues) |
</phase_requirements>

---

## Summary

This phase transitions a code-complete-but-never-run server to a validated, deployed Railway instance. All source files compile cleanly (`tsc` exits 0), all 40 existing unit tests pass (`npm test` green), and the SDK is already resolved to 1.29.0 by npm's semver range. The `package.json` pin needs updating to `^1.29.0` as the primary SDK upgrade action; no `.reject()` → `.decline()` rename is needed because that method is not used anywhere in the codebase.

The most impactful changes are concentrated in four areas: (1) the `FindSpecClauseResponse` type and all its call sites (D-08/D-09), (2) the `match_chunks` PostgreSQL function plus `findSpecClause.ts` parameters (SRCH-01/SRCH-02), (3) the `query_logs` table schema and `logQuery` function (OBS-01), and (4) the migration runner script and associated SQL files (D-06/D-07). The SSE keep-alive (CORP-03) is a self-contained Express GET handler change. Retry logic (VAL-03) follows the existing `fetchPdf` pattern already established in `src/ingest/pdf.ts`.

Integration tests require real credentials (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`) and must auto-skip when those are absent. Vitest 3.2.4 (installed) provides `describe.skipIf` and `test.skipIf` for this purpose.

**Primary recommendation:** Work in dependency order — schema migration first (OBS-01 migration enables `logQuery` update), then type changes (D-08 enables test updates), then feature additions (SRCH-01/02, CORP-03, VAL-04), then integration tests last.

---

## Standard Stack

### Core (already installed)

| Library | Installed Version | Purpose | Notes |
|---------|-------------------|---------|-------|
| `@modelcontextprotocol/sdk` | 1.29.0 | MCP protocol — `Server`, `StreamableHTTPServerTransport` | Resolved by npm from `^1.12.1`; pin to `^1.29.0` in package.json |
| `express` | 5.1.0 | HTTP server | No changes needed |
| `@supabase/supabase-js` | 2.49.4 | DB client | No changes needed |
| `openai` | 4.96.0 | Embedding generation | No changes needed |
| `pdfjs-dist` | 4.10.38 | PDF parsing | No changes needed (upgrade deferred) |
| `canvas` | 3.1.0 | pdfjs-dist native peer dep | Move to `optionalDependencies` only |
| `vitest` | 3.2.4 | Test runner | Already installed; `describe.skipIf` available |

**Version verification:** [VERIFIED: npm registry + node_modules]
```bash
npm view @modelcontextprotocol/sdk version   # → 1.29.0
```

### No new packages required

All Phase 1 requirements are implementable with the existing installed dependencies. No `npm install` needed.

---

## Architecture Patterns

### SDK Upgrade — What Actually Changed (D-01)

**Finding:** The installed `@modelcontextprotocol/sdk` is already 1.29.0 (npm resolved `^1.12.1` → latest 1.x). [VERIFIED: node_modules/@modelcontextprotocol/sdk/package.json]

**The `.reject()` rename:** Searched all `src/` files — `.reject()` is not called anywhere in the codebase. The rename is a no-op. [VERIFIED: grep of src/]

**Actual SDK upgrade action required:** Update `package.json` `dependencies` key from `"^1.12.1"` to `"^1.29.0"` so the lockfile reflects intent. No code changes needed for the rename.

**Breaking change to watch:** The 1.29.0 SDK added `@hono/node-server` as a peer dependency to wrap Node.js HTTP inside `StreamableHTTPServerTransport`. This is already bundled — `node_modules/@hono/node-server` exists. The `handleRequest(req, res, body)` signature is unchanged. [VERIFIED: streamableHttp.d.ts]

---

### Schema Migration Pattern (D-06/D-07)

**Pattern from `src/scripts/create-key.ts`:** Scripts read env via `loadConfig()`, create Supabase client, execute operations, exit.

**Migration runner (`src/scripts/migrate.ts`) must:**
1. Read all `.sql` files from `src/db/migrations/` sorted by numeric prefix
2. Execute each via `supabase.rpc` or direct SQL (Supabase JS client does not expose `query()` — use `supabase.rpc` with a raw SQL RPC, or use the REST API)
3. Log each file applied with success/failure

**Supabase JS client limitation:** [VERIFIED: @supabase/supabase-js] The `supabase-js` client does not expose a `query(sql)` method directly. Options:
- `supabase.rpc('exec_sql', { sql })` — requires a `exec_sql` helper function pre-existing in the database
- Use Supabase Management API (requires a different service key)
- Apply migrations via the Supabase dashboard SQL editor (manual, but viable for a small migration set)

**Recommended approach for migrate.ts:** The script reads SQL files and executes each as a raw RPC call. Since `supabase-js` v2 does not have `supabase.sql()`, the migration runner should call `supabase.rpc` with a pre-created `exec_sql` helper, OR it should print instructions and a SQL block for manual application.

**Simpler alternative:** Given that there are only 2-3 migration files in Phase 1, `migrate.ts` can print the SQL to stdout for manual application in the Supabase SQL editor, rather than attempting automated execution. This avoids the `exec_sql` RPC complexity while still creating a reproducible artifact. [ASSUMED: This is a valid trade-off for this project's size — the planner should confirm with the user if full automation is required]

---

### Required Migration Files

**`src/db/migrations/001-add-max-score.sql`** (OBS-01):
```sql
ALTER TABLE query_logs ADD COLUMN IF NOT EXISTS max_score float;
```

**`src/db/migrations/002-match-chunks-filters.sql`** (SRCH-01, SRCH-02):
```sql
CREATE OR REPLACE FUNCTION match_chunks(
  query_embedding vector(1536),
  query_text text,
  match_count int DEFAULT 10,
  filter_spec_id text DEFAULT NULL,
  filter_release text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  spec_id text,
  release text,
  section_number text,
  section_title text,
  page_start int,
  verbatim_text text,
  vector_score float,
  kw_score float
)
LANGUAGE sql STABLE
AS $$
  SELECT
    sc.id,
    sc.spec_id,
    sc.release,
    sc.section_number,
    sc.section_title,
    sc.page_start,
    sc.verbatim_text,
    1 - (sc.embedding <=> query_embedding) AS vector_score,
    ts_rank_cd(sc.tsvector, plainto_tsquery('english', query_text), 32) AS kw_score
  FROM spec_chunks sc
  WHERE
    (filter_spec_id IS NULL OR sc.spec_id = filter_spec_id)
    AND (filter_release IS NULL OR sc.release = filter_release)
  ORDER BY sc.embedding <=> query_embedding
  LIMIT match_count;
$$;
```

`CREATE OR REPLACE FUNCTION` is non-destructive — it upgrades the function signature in place. [VERIFIED: PostgreSQL semantics, existing schema.sql uses this pattern]

---

### `FindSpecClauseResponse` Type Change (D-08/D-09)

**Current shape** (`src/shared/types.ts`):
```typescript
interface FindSpecClauseResponse {
  results: SearchResult[];
  _warn?: string;
  _debug?: { corpus_miss: boolean; max_score: number; suggestion: string; };
}
```

**New shape** (D-08/D-09):
```typescript
interface FindSpecClauseResponse {
  results: SearchResult[];
  _warn?: string;
  corpus_miss: boolean;   // always present
  max_score: number;      // always present
  suggestion?: string;    // only when corpus_miss: true
}
```

**`QueryLog` interface** (OBS-01 — add `max_score`):
```typescript
interface QueryLog {
  id: string;
  ts: string;
  query_text: string;
  results: SearchResult[] | null;
  corpus_miss: boolean;
  api_key_id: string;
  max_score: number | null;   // null when logQuery called on error path
}
```

**Files changed by D-08/D-09:**
1. `src/shared/types.ts` — type definition
2. `src/server/tools/findSpecClause.ts` — response construction (always set `corpus_miss`/`max_score`, set `suggestion` conditionally)
3. `src/server/index.ts` — read `result.corpus_miss` directly (not `result._debug?.corpus_miss`); pass `result.max_score` to `logQuery`
4. `src/server/tools/queryLog.ts` — add `maxScore: number | null` parameter; include in insert payload
5. `src/server/tools/findSpecClause.test.ts` — update corpus miss test to check `result.corpus_miss` instead of `result._debug`

---

### `hybridFuse` Range Guard (D-10)

**Current code** (`src/server/tools/findSpecClause.ts`, line 26):
```typescript
const normVec = rangeVec === 0 ? 0 : (r.vector_score - minVec) / rangeVec;
```

**Required change:**
```typescript
const normVec = (r.vector_score - minVec) / Math.max(rangeVec, 0.01);
```

The `=== 0` guard becomes redundant after this change (but the existing test for `all vector scores identical` must still pass — verify `Math.max(0, 0.01) = 0.01`, so with two identical scores the normVec will be `0 / 0.01 = 0`, which is correct behavior). [VERIFIED: arithmetic]

**Note:** The existing test `single result → final_score = 0` expects `final_score = 0`. With the range guard: `rangeVec = 0`, `Math.max(0, 0.01) = 0.01`, `normVec = (score - score) / 0.01 = 0`. Test still passes. [VERIFIED: arithmetic]

---

### SSE Keep-Alive Pattern (CORP-03, D-11)

**Finding:** The MCP SDK 1.29.0 does NOT send SSE keep-alive comments natively. The `writeSSEEvent` method only writes `event: message\ndata: {...}\n\n` format. [VERIFIED: webStandardStreamableHttp.js source]

**Railway proxy timeout:** Railway's proxy drops idle connections after ~60 seconds. SSE comments every 30 seconds prevent this.

**Implementation in `src/server/index.ts`** — in the `GET /mcp` handler, before delegating to `transport.handleRequest`:

```typescript
app.get('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports.has(sessionId)) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  sessionLastActivity.set(sessionId, Date.now());

  // D-11: SSE keep-alive to prevent Railway 60s proxy timeout
  const keepAlive = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keep-alive\n\n');
    }
  }, 30_000);
  res.on('close', () => clearInterval(keepAlive));

  await transports.get(sessionId)!.handleRequest(req, res);
});
```

**Why this works:** `handleRequest` for GET sets `Content-Type: text/event-stream` headers and keeps the connection alive. The `res` object remains writable until the client disconnects. SSE comments (lines starting with `:`) are specified in the SSE protocol (RFC 8895) as ignored by clients. [CITED: https://html.spec.whatwg.org/multipage/server-sent-events.html#comments]

**Edge case:** `res.writableEnded` guard prevents writes after the connection closes naturally (e.g., client DELETE /mcp). [VERIFIED: Node.js ServerResponse API]

---

### Retry Logic Pattern (VAL-03)

**Reference implementation:** `src/ingest/pdf.ts` `fetchPdf` already implements the pattern:
```typescript
const delays = [1000, 2000, 4000];
for (let attempt = 0; attempt < 3; attempt++) {
  try { /* operation */ }
  catch (err) {
    if (attempt === 2) throw err;
    onRetry?.(attempt + 1, err as Error);
    await new Promise((r) => setTimeout(r, delays[attempt]));
  }
}
```

**Apply the same pattern to `embedChunks` and `upsertChunks`:**

`embedChunks` (`src/ingest/embed.ts`): Wrap each `client.embeddings.create()` call in a retry loop. Delays for exponential backoff: `[1000, 2000, 4000]` milliseconds (or `[2000, 4000, 8000]` for OpenAI 429s where retry-after is typically > 1s — Claude's discretion per D-03). The existing `throw new Error(...)` on final failure is unchanged.

`upsertChunks` (`src/ingest/upsert.ts`): Wrap each `supabase.from().upsert()` call in a retry loop. Same delays. The existing `throw new Error(...)` on final failure is unchanged.

---

### `GET /health` Endpoint (VAL-04)

**Placement:** Before the `/mcp` auth middleware in `src/server/index.ts`, so health checks don't require authentication.

```typescript
// VAL-04: Health check — before auth middleware
app.get('/health', (_req, res) => {
  res.json({ ok: true, sessions: transports.size });
});
```

`transports.size` gives the current session count. [VERIFIED: Map.prototype.size]

---

### OBS-02: Chunk Count Assertion

**Placement:** In `src/ingest/index.ts`, after `chunkBySection` returns.

```typescript
const chunks = chunkBySection(pages, entry.specId, entry.release);
if (chunks.length < 50 || chunks.length > 1000) {
  console.warn(`[OBS-02] ${specId} chunk count ${chunks.length} outside expected 50–1000 range — check bodyFontSize heuristic`);
}
```

**Why `console.warn`:** Ingest continues (does not abort), but the warning is visible in logs. This is a detection mechanism, not a hard stop.

---

### OBS-03: Startup Query Log Health Check

**Placement:** In `app.listen` callback in `src/server/index.ts`.

```typescript
app.listen(config.port, async () => {
  console.log(`3gpp-mcp server listening on port ${config.port}`);
  // OBS-03: Verify query_logs write capability at startup
  try {
    const { data, error } = await supabase
      .from('query_logs')
      .insert({ query_text: '__startup_probe__', results: null, corpus_miss: false, api_key_id: null, max_score: null })
      .select('id')
      .single();
    if (error || !data) throw new Error(error?.message ?? 'no data returned');
    await supabase.from('query_logs').delete().eq('id', data.id);
    console.log('[OBS-03] query_logs write check: OK');
  } catch (err) {
    console.warn(`[OBS-03] WARNING: query_logs write check FAILED — query logging may be broken: ${err instanceof Error ? err.message : err}`);
  }
});
```

**Why `api_key_id: null`:** The foreign key constraint is `REFERENCES api_keys(id)` — nullable. A probe with null FK is valid SQL. [VERIFIED: schema.sql]

---

### Integration Test Pattern (D-03/D-04)

**Vitest env-gating API** (vitest 3.2.4): [VERIFIED: @vitest/runner dist/tasks.d.ts]
```typescript
// describe.skipIf — skips entire suite when condition is true
describe.skipIf(!process.env.SUPABASE_URL)('Integration: findSpecClause', () => { ... });

// Or beforeAll guard (D-03 mentions this alternative)
describe('Integration: findSpecClause', () => {
  beforeAll(() => {
    if (!process.env.SUPABASE_URL) return;
  });
});
```

**Recommended: `describe.skipIf`** — produces a clear "skipped" output in `npm test`, not a silent pass. [ASSUMED: prefer skipIf over beforeAll guard for clarity]

**Integration test file location:** Co-locate with the unit test files per project conventions. Since the project uses `src/.../module.test.ts` co-location, integration tests live in the same files in a separate `describe.skipIf` block, or in new `*.integration.test.ts` files in the same directories. [ASSUMED: planner should choose one convention]

**Integration test for CORP-01 (ingest end-to-end):**
- Calls `fetchPdf` on one validation spec URL (e.g., TS29274 — smallest of the three), parses, chunks, embeds, upserts
- Queries Supabase to assert chunk count is in [50, 1000]
- Requires all 3 env vars

**Integration test for SRCH-01 (live `find_spec_clause` query):**
- Calls `findSpecClause` with a known query and real credentials
- Asserts `results.length > 0`, result has `spec_id`, `section_number`, `corpus_miss` (boolean), `max_score` (number)

---

### SRCH-01/02: `find_spec_clause` Parameter Extensions

**`findSpecClause` function signature** update:
```typescript
export async function findSpecClause(
  query: string,
  topK: number,
  supabase: SupabaseClient,
  openaiApiKey: string,
  options?: { release?: string; spec_id?: string },
): Promise<FindSpecClauseResponse | ToolError>
```

**`supabase.rpc` call** update:
```typescript
const { data, error } = await supabase.rpc('match_chunks', {
  query_embedding: embedding,
  query_text: query,
  match_count: topK * 3,
  filter_spec_id: normalizeSpecId(options?.spec_id ?? '') || null,
  filter_release: options?.release ?? null,
});
```

**Tool input schema** update (in `src/server/index.ts`):
```typescript
inputSchema: {
  type: 'object' as const,
  properties: {
    query: { type: 'string', description: PARAM_DESCRIPTIONS.query },
    top_k: { type: 'number', description: PARAM_DESCRIPTIONS.top_k },
    release: { type: 'string', description: 'Optional: scope to a specific release, e.g. "19.4.0"' },
    spec_id: { type: 'string', description: 'Optional: scope to a specific spec, e.g. "TS 29.274" or "TS29274"' },
  },
  required: ['query'],
},
```

**`normalizeSpecId` usage:** Pass `spec_id` through `normalizeSpecId` before sending to DB. If the result is empty string (user passed undefined), pass `null` to the RPC. [VERIFIED: normalizeSpecId exists in src/shared/normalize.ts]

---

### Recommended Project Structure (no changes needed)

The existing structure is correct and complete for Phase 1. New files are:

```
src/
├── db/
│   ├── schema.sql          (unchanged baseline)
│   └── migrations/         (NEW directory)
│       ├── 001-add-max-score.sql
│       └── 002-match-chunks-filters.sql
├── scripts/
│   ├── create-key.ts       (unchanged)
│   └── migrate.ts          (NEW)
└── server/
    └── tools/
        └── (integration tests added)
```

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| SSE comment format | Custom SSE frame builder | Plain `res.write(': keep-alive\n\n')` | SSE comment is literally `: text\n\n` — no library needed |
| Exponential backoff | Custom backoff scheduler | Inline delays array `[1000, 2000, 4000]` | Already established in fetchPdf; consistent, no extra dep |
| Schema migration execution | Full migration framework (Flyway, knex migrate) | `migrate.ts` prints SQL for manual apply | 2 migration files; automation not worth the complexity |
| Env-gated test skip | Custom beforeAll guard | `describe.skipIf(!process.env.SUPABASE_URL)` | Vitest built-in; produces correct "skipped" output |

**Key insight:** The codebase has no ORM, no migration framework, and no test utility library. All Phase 1 additions should follow the same pattern — lean, inline, using only what's already installed.

---

## Common Pitfalls

### Pitfall 1: `canvas` Move Breaks Railway Build in a Different Way

**What goes wrong:** Moving `canvas` to `optionalDependencies` stops Railway from trying to build the native module. But if `pdfjs-dist` imports `canvas` unconditionally at module load time (not dynamically), the server still crashes at startup with `Cannot find module 'canvas'`.

**Why it happens:** `pdfjs-dist/legacy/build/pdf.mjs` uses a try/catch dynamic import for `canvas` in Node.js environments. [ASSUMED: based on pdfjs-dist 4.x behavior — verify by checking if server starts without canvas on Railway]

**How to avoid:** After moving canvas to `optionalDependencies`, run `npm install --ignore-scripts` (to skip native build) and then `npm run start` locally to confirm startup succeeds. If it crashes with a canvas import error, add a `try/catch` import guard in `src/ingest/pdf.ts`.

**Warning signs:** Railway build succeeds but deploy container crashes immediately on startup.

---

### Pitfall 2: `supabase.rpc` with New `match_chunks` Parameters Before Migration

**What goes wrong:** If `find_spec_clause` code is deployed with `filter_spec_id`/`filter_release` params before the SQL migration runs, the RPC call fails with "function match_chunks(vector, text, integer, text, text) does not exist".

**Why it happens:** PostgreSQL function overloading — the new parameter signature is treated as a different function.

**How to avoid:** Apply the DB migration BEFORE deploying the updated TypeScript code. Migration → Deploy order must be enforced in the release plan.

---

### Pitfall 3: `hybridFuse` Range Guard Changes Test Expectations

**What goes wrong:** The existing test `all vector scores identical → no division-by-zero` expects `final_score = 0.3` when all vector scores are identical and kw scores are `[0.5, 0.2]`. With the range guard, `rangeVec = 0`, `Math.max(0, 0.01) = 0.01`, and `normVec = 0` for both results. The existing test assertion `expect(fused[0].final_score).toBeCloseTo(0.3, 5)` still holds: `0.7 * 0 + 0.3 * 1 = 0.3`. [VERIFIED: arithmetic] No test changes needed for D-10.

---

### Pitfall 4: `logQuery` Call Sites After D-08 Type Change

**What goes wrong:** `index.ts` calls `logQuery(supabase, query, null, false, keyId)` on the error path (when `isToolError(result)` is true). After adding `maxScore` parameter, this call must pass `null` as max_score.

**Current error-path call (line 93):**
```typescript
logQuery(supabase, query, null, false, keyId);
```

**After D-08 + OBS-01 changes:**
```typescript
logQuery(supabase, query, null, false, keyId, null);  // null max_score on error path
```

**Warning signs:** TypeScript error "Expected 6 arguments, but got 5" after updating `logQuery` signature.

---

### Pitfall 5: `describe.skipIf` Requires Non-Inverted Condition

**What goes wrong:** Writing `describe.skipIf(process.env.SUPABASE_URL)` (without `!`) skips the test when the env var IS set — the opposite of intended behavior.

**Correct usage:**
```typescript
describe.skipIf(!process.env.SUPABASE_URL)('Integration tests', () => { ... });
```

---

### Pitfall 6: OBS-03 Startup Probe Inserts with `api_key_id: null`

**What goes wrong:** The `query_logs.api_key_id` column is `uuid REFERENCES api_keys(id)` — a nullable FK. Inserting with `null` is valid. However, after the migration adds `max_score float`, the insert must also include `max_score: null` to avoid a not-null constraint violation if `max_score` was accidentally created with `NOT NULL`.

**How to avoid:** Define `001-add-max-score.sql` as `ADD COLUMN IF NOT EXISTS max_score float` (without `NOT NULL`). The probe insert passes `max_score: null`.

---

## Code Examples

### SSE Keep-Alive (CORP-03, D-11)

```typescript
// Source: Node.js ServerResponse + SSE spec
// In GET /mcp handler, before transport.handleRequest
const keepAlive = setInterval(() => {
  if (!res.writableEnded) {
    res.write(': keep-alive\n\n');
  }
}, 30_000);
res.on('close', () => clearInterval(keepAlive));
await transports.get(sessionId)!.handleRequest(req, res);
```

### Retry Wrapper (VAL-03)

```typescript
// Pattern from src/ingest/pdf.ts fetchPdf
const delays = [1000, 2000, 4000];
for (let attempt = 0; attempt < 3; attempt++) {
  try {
    // operation
    break;  // success — exit loop
  } catch (err) {
    if (attempt === 2) throw new Error(`operation failed after 3 attempts: ${err instanceof Error ? err.message : err}`);
    await new Promise((r) => setTimeout(r, delays[attempt]));
  }
}
```

### `describe.skipIf` Integration Test Gate (D-03)

```typescript
// Source: vitest 3.2.4 @vitest/runner tasks.d.ts
const hasCredentials = Boolean(process.env.SUPABASE_URL);

describe.skipIf(!hasCredentials)('Integration: find_spec_clause', () => {
  test('returns verbatim result with required fields', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
    const result = await findSpecClause(
      'S-GW behavior on Delete Session Request missing TEID',
      3,
      supabase,
      process.env.OPENAI_API_KEY!,
    );
    expect('error' in result).toBe(false);
    const r = result as FindSpecClauseResponse;
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.corpus_miss).toBeDefined();
    expect(typeof r.max_score).toBe('number');
    expect(r.results[0]).toMatchObject({
      spec_id: expect.any(String),
      section_number: expect.any(String),
      verbatim_text: expect.any(String),
    });
  });
});
```

---

## State of the Art

| Old Approach | Current Approach | Notes |
|--------------|------------------|-------|
| `corpus_miss` buried in `_debug` | Top-level `corpus_miss` + `max_score` (D-08) | D-08 changes this in Phase 1 |
| `match_chunks` — no filter params | Optional `filter_spec_id`, `filter_release` | Migrations in Phase 1 |
| No retry in embed/upsert | 3-attempt exponential retry | VAL-03 adds this |
| `canvas` in hard dependencies | `canvas` in `optionalDependencies` | VAL-02 |

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `pdfjs-dist` 4.x uses dynamic try/catch for canvas import in Node.js — server starts without canvas installed | Pitfall 1 | If pdfjs-dist imports canvas unconditionally, `optionalDependencies` move alone is insufficient; need an import guard in `pdf.ts` |
| A2 | `migrate.ts` can print SQL for manual application rather than executing it programmatically | Schema Migration Pattern | If the team requires fully automated migration, the `supabase-js` limitation requires a different approach (Management API, pg client, or exec_sql helper RPC) |
| A3 | `describe.skipIf` is preferable to `beforeAll` guard for integration test gating | Integration Test Pattern | If vitest's skip semantics cause issues (e.g., skipped tests count as failures in CI), `beforeAll` guard may be needed instead |

---

## Open Questions (RESOLVED)

1. **migrate.ts execution approach** -- RESOLVED
   - What we know: `supabase-js` v2 has no `query(sql)` method; executing raw SQL requires either the Management API or a pre-existing `exec_sql` RPC
   - What was unclear: Does the team need automated migration execution, or is manual SQL editor application acceptable for Phase 1?
   - **Resolution (D-06 clarification):** Use the `pg` npm package with a `DATABASE_URL` env var. `migrate.ts` connects to Postgres via `pg.Client`, reads SQL files in order, and executes each with `client.query(sql)`. Fully automated -- not a printer. Plan 01-02 implements this.

2. **Railway deployment** -- RESOLVED
   - What we know: Railway CLI not installed locally; no `railway.toml` exists in the repo
   - What was unclear: Is there an existing Railway project linked to this repo, or does setup need to start from scratch?
   - **Resolution:** Plan 01-06 created to cover Railway deployment. Includes `railway.toml` creation, Railway CLI setup as a checkpoint:human-action, env var configuration, and 90-second idle SSE connection validation.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | All | Yes | v22.12.0 | — |
| npm | Package management | Yes | 10.9.0 | — |
| TypeScript (`tsc`) | Build | Yes | 5.8.3 (devDep) | — |
| Vitest | Unit tests | Yes | 3.2.4 (devDep) | — |
| Railway CLI | Deploy to Railway | No | — | Deploy via Railway web dashboard |
| `SUPABASE_URL` | Integration tests, ingest, server | Not set in shell | — | Skip integration tests; unit tests still run |
| `SUPABASE_SERVICE_ROLE_KEY` | Integration tests, ingest, server | Not set in shell | — | Same as above |
| `OPENAI_API_KEY` | Integration tests, embed, server | Not set in shell | — | Same as above |

**Missing dependencies with no fallback:** None that block code changes. Railway CLI absence blocks the deployment task, but not the code implementation tasks.

**Missing dependencies with fallback:**
- Railway CLI: Use Railway web dashboard for initial deploy setup. CLI can be installed when needed (`npm install -g @railway/cli`).
- Env vars: Integration tests auto-skip via `describe.skipIf`; unit tests run without credentials.

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest 3.2.4 |
| Config file | `vitest.config.ts` (exists; `globals: true`) |
| Quick run command | `npm test` |
| Full suite command | `npm test` (same runner; integration tests gate on env vars) |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| VAL-01 | SDK 1.29.0 installed and server starts | smoke | `npm run build && node dist/server/index.js` (requires env) | n/a (build test) |
| VAL-02 | Server starts without native canvas | smoke | `npm install --ignore-scripts && npm run build` | n/a |
| VAL-03 | embedChunks retries on 429 | unit | `npm test` (embed.test.ts) | ❌ Wave 0 (add retry test) |
| VAL-04 | GET /health returns `{ ok: true, sessions: 0 }` | integration | `npm test` (integration, env-gated) | ❌ Wave 0 |
| CORP-01 | Chunk counts in [50, 1000] for 3 specs | integration | `npm test` (ingest integration, env-gated) | ❌ Wave 0 |
| CORP-03 | 90s idle connection stays alive | manual | Manual: connect MCP client, wait 90s, check connection | n/a (manual only) |
| SRCH-01 | release param scopes results | unit + integration | `npm test` (findSpecClause.test.ts + integration) | ❌ Wave 0 |
| SRCH-02 | spec_id param scopes results | unit + integration | `npm test` (findSpecClause.test.ts + integration) | ❌ Wave 0 |
| SRCH-03 | corpus_miss at top level always present | unit | `npm test` (findSpecClause.test.ts — update existing) | Partial (needs update) |
| OBS-01 | max_score stored in query_logs | integration | `npm test` (queryLog integration, env-gated) | ❌ Wave 0 |
| OBS-02 | Chunk count warning outside [50, 1000] | unit | `npm test` (ingest/index test) | ❌ Wave 0 |
| OBS-03 | Startup probe insert/delete succeeds | integration | `npm test` (server startup integration) | ❌ Wave 0 |

### Sampling Rate

- **Per task commit:** `npm test` (unit tests, no credentials needed; ~8s)
- **Per wave merge:** `npm test` (unit) + manual credential check if env vars available
- **Phase gate:** Full suite (unit + integration with real credentials) green before marking Phase 1 complete

### Wave 0 Gaps

- [ ] `src/ingest/embed.test.ts` — add retry behavior test (VAL-03)
- [ ] `src/server/tools/findSpecClause.test.ts` — update corpus_miss assertions (SRCH-03); add release/spec_id filter tests (SRCH-01/02)
- [ ] `src/server/tools/queryLog.test.ts` — update for max_score parameter (OBS-01)
- [ ] `src/server/index.integration.test.ts` — GET /health (VAL-04), OBS-03 startup probe
- [ ] `src/ingest/index.integration.test.ts` — ingest pipeline end-to-end, chunk count assertion (CORP-01, OBS-02)
- [ ] `src/server/tools/findSpecClause.integration.test.ts` — live query with corpus_miss/max_score (SRCH-01/02/03)

---

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (existing) | SHA-256 token hash; `validateToken` in `src/server/auth.ts` — unchanged in Phase 1 |
| V3 Session Management | yes (existing) | In-memory session map with 30-min TTL cleanup — unchanged in Phase 1 |
| V4 Access Control | no | Single-tier access; all authenticated users have equal access |
| V5 Input Validation | yes | `query` string passed to `plainto_tsquery` (SQL injection safe via parameterized RPC); `spec_id` normalized via `normalizeSpecId` before DB pass-through |
| V6 Cryptography | yes (existing) | SHA-256 for token storage via `node:crypto`; no key generation changes in Phase 1 |

**Threat pattern for SRCH-01/02 filter params:** User-supplied `spec_id` and `release` are passed as RPC parameters, not string-interpolated into SQL. Supabase JS client parameterizes RPC arguments. SQL injection risk: none. [VERIFIED: Supabase RPC parameter handling in existing `match_chunks` call]

---

## Sources

### Primary (HIGH confidence)
- `node_modules/@modelcontextprotocol/sdk` (1.29.0) — streamableHttp.d.ts, webStandardStreamableHttp.js, server/index.d.ts: SSE implementation, transport API, handleRequest signature
- `src/` codebase — full read of all 11 source files: confirmed current state, test coverage, missing retry logic, `_debug` usage
- `node_modules/@vitest/runner/dist/tasks.d-CkscK4of.d.ts` — `skipIf` API confirmed available in Vitest 3.x
- `npm view @modelcontextprotocol/sdk version` — 1.29.0 is current latest
- `npm test` run — all 40 tests pass, tsc clean

### Secondary (MEDIUM confidence)
- SSE comment format (`': text\n\n'`) — standard per WHATWG SSE spec; commonly implemented

### Tertiary (LOW confidence)
- pdfjs-dist canvas dynamic import behavior [ASSUMED A1] — not verified by reading pdfjs-dist source
- `supabase-js` v2 no raw `query()` method [VERIFIED: supabase-js API checked via npm view and existing code patterns that all use `.from()` or `.rpc()`]

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all packages verified in node_modules
- Architecture: HIGH — all source files read directly
- Pitfalls: MEDIUM — based on code analysis; Railway behavior (Pitfall 1) is ASSUMED

**Research date:** 2026-04-24
**Valid until:** 2026-05-24 (stable stack; 30-day window)
