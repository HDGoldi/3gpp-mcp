# Research Summary: 3gpp-mcp

**Date:** 2026-04-24
**Project:** Hosted MCP server for 3GPP specification retrieval

---

## TL;DR

The codebase is architecturally sound but has never been executed — Phase 1 is entirely about getting from "compiles" to "works on real data." Three issues must be resolved before a single real query can be trusted: the `bodyFontSize` chunking heuristic has not been tested on actual ETSI PDFs and will silently produce garbage chunks if it mis-detects the modal font; the `@modelcontextprotocol/sdk` is 17 minor versions behind and carries a known cross-client security vulnerability plus a hard breaking rename; and the `canvas` native dependency will silently fail on Railway during build, breaking PDF parsing. Beyond these blockers, the two most valuable feature additions (`release` and `spec_id` filters on `find_spec_clause`, plus a direct `get_spec_section` lookup tool) require no schema changes and can be built quickly once the system is validated. The competitive strategy is "better for our protocol stack" rather than breadth — never build toward 3GPP Scout's corpus scale, and let the corpus-miss feedback loop drive targeted expansion.

---

## Stack

### The good news

The core stack — TypeScript 5.8, Express 5, Supabase pgvector, OpenAI `text-embedding-3-small` — is correctly chosen and does not need revisiting. `text-embedding-3-small` remains the current production embedding model as of April 2026; no newer series exists. The HNSW index is the right pgvector choice. Railway Hobby at $5/month is the correct hosting tier.

### What must be fixed before production

**@modelcontextprotocol/sdk: upgrade from 1.12.1 to 1.29.0 is mandatory, not optional.**

The gap contains:
- A security fix (v1.26.0): cross-client response data leakage through shared `StreamableHTTPServerTransport` instances — directly applicable to the existing session Map pattern.
- A hard breaking rename (v1.14.0): `.reject()` → `.decline()` on request handlers. Code calling `.reject()` will silently break or throw.
- A protocol compliance change (v1.13.0): `MCP-Protocol-Version` header required on HTTP transport requests.

**pdfjs-dist: stay on 4.10.38 for now.** The v5.x migration requires verifying WASM decoder configuration for Node.js headless use. Current 4.x works. Upgrade after end-to-end validation passes, not before.

**Railway 60-second keep-alive timeout** will silently drop idle GET-based SSE connections. Add a 30-second `": keepalive\n\n"` heartbeat to persistent SSE streams — five lines of code.

---

## Features

### Table stakes gaps (on the existing schema, buildable today)

| Feature | Gap | Effort |
|---------|-----|--------|
| Release-scoped queries | `release` filter not exposed on `find_spec_clause` | Trivial — data already in DB |
| Spec-scoped queries | `spec_id` filter not exposed on `find_spec_clause` | Trivial — data already in DB |
| Corpus miss as first-class signal | `_debug: corpus_miss` is internal; engineers can't see it | Low — promote to response field |
| Confidence signal in results | `final_score` is internal | Low — expose in response |

These four are Phase 1 improvements. Without `release` filtering, results may cite the wrong generation of the spec — which is the primary use case for dispute emails.

### High-value differentiators to build in Phase 2

**`get_spec_section(spec_id, release, section_number)`** — direct section lookup by address, no embedding call, no OpenAI cost, single indexed DB query. 3GPP specs are heavily cross-referenced; this eliminates the manual follow-up query on "see clause 7.2.1." The schema already supports this. Estimated build time: less than one day.

**Corpus-miss weekly digest** — the `query_logs` table and `corpus_miss` flag already exist. Surfacing missed queries to the operator (even a Supabase query pasted into Slack weekly) creates a prioritized corpus expansion list that 3GPP Scout cannot provide for a specific protocol stack. Infrastructure is built; only the exposure is missing.

### What to never build (anti-features)

- **Change Request tracking**: 3GPP Scout's moat; would take months and is not the use case.
- **Natural language synthesis in the tool**: the tool does retrieval, Claude does synthesis — conflating them destroys dispute credibility.
- **Full 3GPP corpus ingestion**: grow from corpus-miss data, not speculation.
- **Sign-up portal / Stripe billing**: defer until after internal validation proves the tool useful.

---

## Architecture

### What is correct and should not be touched

- Two-process split (ingest pipeline vs. server) is sound.
- `ToolError` discriminated union prevents opaque 500s.
- `logQuery` fire-and-forget is appropriate — audit writes must not block responses.
- Shared `supabase` client at module scope is correct (connection pooling).
- Session TTL (30-minute idle, 60-second cleanup sweep) is spec-compliant.

### What must change before production

**Priority 1 — before any ingestion run:**
1. Add `withRetry` (exponential backoff, 3 attempts) around each `openai.embeddings.create()` call and each `supabase.upsert()` batch. A single transient 429 currently kills an entire spec's work with no recovery.
2. Add per-batch progress logging inside `embedChunks` and `upsertChunks` — silent 2-3 minute windows make crashes indistinguishable from running.
3. Cap `topK` at 20 in `findSpecClause`. No current upper bound means a `top_k=1000` call fetches 3,000 rows.

**Priority 2 — before Railway deploy:**
1. Add `GET /health` returning `{ ok: true, sessions: transports.size }`. Railway needs this for zero-downtime health checks; without it, rolling restarts serve 503s to in-flight clients.
2. Add `MAX_SESSIONS` cap (100) with 503 response. The session Map has no ceiling; a misconfigured MCP client that re-initializes on every call will accumulate file-descriptor leaks.

**Priority 3 — before internal user onboarding:**
1. Add `express-rate-limit` keyed on `res.locals.keyId` (60 req/min per key).
2. Add in-process token hash cache (5-minute TTL) in `auth.ts` — remove the DB round-trip on every request.
3. Move magic numbers (threshold 0.75, weights 0.7/0.3) to `src/shared/constants.ts`.

### Architectural single point of failure: `bodyFontSize` heuristic

This is the only architectural risk that cannot be fixed in code alone. The modal font-size heuristic for heading detection has never run against real ETSI PDFs. 3GPP specs have cover pages, dense annex tables, and TOC pages that can shift the modal. If it mis-fires, a spec ingests as zero or one chunk — silently. The ingest pipeline reports success regardless.

**This must be the first test in Phase 1: ingest 1-2 real PDFs, run the outlier chunk query below, inspect manually before proceeding.**

```sql
SELECT spec_id, section_number, length(content) AS chars
FROM spec_chunks
WHERE length(content) > 8000 OR length(content) < 100
ORDER BY chars DESC LIMIT 20;
```

---

## Top Pitfalls

### 1. `bodyFontSize` modal shift ruins all chunking for a spec (silent)

**Why it kills the project:** Search quality depends entirely on chunks being correctly bounded by section headings. If the heuristic mis-detects the modal, a spec produces 0-3 chunks instead of 100-600. `list_specs()` will show a suspiciously low `chunk_count` — but only if someone is watching. The ingest pipeline will not error.

**Prevention:** Before expanding past 3 validation specs, assert that `chunk_count` for every ingested spec is between 50 and 1000. Log the detected `bodyFontSize` value per spec during ingestion. Run the outlier chunk SQL query after each new spec.

### 2. Corpus-miss threshold is calibrated against zero real data (silent quality rot)

**Why it kills the project:** The `0.75` threshold was chosen during design. If it is wrong in either direction, the entire 60-day query-log-driven improvement loop produces garbage: either every query flags as a miss (false alarms) or genuine gaps are never recorded (blind spots). Neither failure is visible without actively querying `query_logs`.

**Prevention:** During Phase 1 validation, run 10-20 queries with known answers and log the raw `max_score` for each. Store `max_score` in `query_logs` alongside the boolean (currently only the boolean is stored — recalibration is impossible without the raw score). Treat `0.75` as a placeholder until 60 days of real data.

### 3. `hybridFuse` min-max normalization collapses on spec-specific queries (silent ranking failure)

**Why it kills the project:** When all `topK * 3` candidate chunks have nearly identical vector scores (which happens on tight spec-ID queries like "TS 29.274 section 7.2.3"), `rangeVec` approaches zero, every candidate gets `normVec ≈ 0`, and the declared `0.7` vector weight contributes nothing. Results are ranked by keyword score only — but this shift is invisible to the operator because `final_score` is not currently exposed in responses.

**Prevention (immediate):** Add `const rangeVec = Math.max(maxVec - minVec, 0.01)` as a minimum-range guard. **Prevention (better):** Migrate to Reciprocal Rank Fusion (RRF), which combines rank positions rather than raw scores and does not suffer from score-range collapse. RRF is the industry standard for hybrid retrieval as of 2024-2025.

### 4. `canvas` native dependency fails silently on Railway (blocks first deploy)

**Why it kills the project:** `canvas` requires `libcairo` at build time. Railway's Nixpacks environment does not include it. The build may complete without error but the compiled addon is absent, causing PDF parsing to fail at runtime — not during development where the engineer's machine has the toolchain.

**Prevention:** Move `canvas` from `dependencies` to `optionalDependencies` in `package.json`. Verify that pdfjs-dist operates correctly in no-canvas mode by running `npm install --omit=optional` locally and executing ingest against a test PDF before the first Railway deploy.

### 5. `logQuery` silent failure breaks the entire feedback loop (invisible data loss)

**Why it kills the project:** `logQuery` is fire-and-forget with a `.catch()` that only emits `console.error`. If the `query_logs` table is missing (schema not applied), Supabase is down, or Row Level Security blocks the insert, all query logging silently fails. The MCP tool response is unaffected — engineers have no idea. After 60 days, the corpus-miss recalibration has no data.

**Prevention:** Add a startup check that performs a test insert into `query_logs` and deletes it. If it fails, log a prominent warning. Manually `SELECT COUNT(*) FROM query_logs` weekly during internal use — a count of zero after real usage is an alarm.

---

## Roadmap Implications

### Phase 1: Get It Running (Validation Sprint)

**Rationale:** The system has never been executed. Nothing downstream is valid until this phase is complete. Every subsequent phase depends on confirmed working infrastructure.

**Delivers:** A running server with a real 3-spec corpus, passing test suite, confirmed search quality, and a deployed Railway instance that at least one engineer can use.

**Required before advancing:**
- Upgrade `@modelcontextprotocol/sdk` to 1.29.0, fix `.reject()` → `.decline()` rename, verify session security fix (C6, C5 security)
- Move `canvas` to `optionalDependencies`, verify Railway build succeeds (Pitfall C5)
- Run ingest on 2-3 real ETSI PDFs, inspect chunk boundaries with outlier SQL query (Pitfall C1)
- Add SSE keep-alive heartbeat for Railway 60-second timeout (Stack finding)
- Add `GET /health` endpoint (Architecture Priority 2)
- Add `withRetry` around embed and upsert calls (Architecture Priority 1)
- Add per-batch logging (Architecture Priority 1)
- Expose `corpus_miss` as first-class response field (Features table stakes)
- Expose `release` and `spec_id` filters on `find_spec_clause` (Features table stakes — wrong-release citations are the core failure mode)
- Add `max_score` to `query_logs` table (Pitfall C2 — recalibration needs raw scores)
- Verify `logQuery` works with startup check insert (Pitfall O3)
- Add `MAX_SESSIONS` cap + 503 response (Architecture Priority 2)
- Add `topK` upper-bound cap of 20 (Architecture Priority 1)
- Run MCP Inspector against local server before Claude Code testing (Pitfall C6)

**Pitfalls to avoid:** C1 (chunking), C5 (canvas), C6 (protocol handshake), O1 (first-run startup), O3 (logQuery)

**Research flag:** No deeper research needed — this phase is pure execution validation with no new technology.

---

### Phase 2: Full Corpus Ingestion

**Rationale:** Expand to the full 24-spec corpus only after Phase 1 confirms ingestion quality and search correctness on 3 specs.

**Delivers:** All 24 specs indexed, corpus-miss logs accumulating on a representative protocol stack.

**Required before advancing:**
- Manually verify all 24 ETSI PDF URLs resolve (HEAD request script) before running ingest (Pitfall O6)
- Keep local PDF copies as backup for URL rot (Pitfall O6)
- Set OpenAI hard spend limit in dashboard before running (Pitfall O4)
- Confirm `withRetry` is in place (mandatory at this scale — Pitfall C4)
- After ingest, run outlier chunk SQL for every new spec; investigate any spec with < 50 or > 1000 chunks
- Run 10-20 representative queries to baseline `max_score` distributions; validate `0.75` threshold or recalibrate
- Add `get_spec_section(spec_id, release, section_number)` tool — direct DB lookup, no embedding, eliminates multi-hop navigation friction (Features: zero-cost differentiator)

**Pitfalls to avoid:** C2 (corpus-miss calibration), C4 (embed retry), C7 (HNSW ef_search awareness for filtered queries), O6 (ETSI URL rot)

**Research flag:** No deeper research needed — corpus expansion is operational, not architectural.

---

### Phase 3: Internal Rollout (3-5 Engineers)

**Rationale:** Gate on 60 days of real query logs before any external access. Use real usage to recalibrate the corpus-miss threshold, identify corpus gaps, and validate the citation workflow for actual dispute emails.

**Delivers:** 3-5 engineers actively using the tool in their workflow, a corpus-miss digest driving expansion decisions, and a validated citation format.

**Required before advancing:**
- Add `express-rate-limit` keyed on `keyId` (60 req/min) before distributing keys (Pitfall O4)
- Add token hash cache in `auth.ts` (5-minute TTL) to remove DB round-trip on every request
- Add response schema contract test in `findSpecClause.test.ts` asserting exact response shape (Pitfall P4 — schema breakage is silent in LLM clients)
- Write Supabase `user_query_summary` view for per-user usage visibility (Pitfall P3)
- Set context expectations in onboarding: verbatim text requires reading surrounding context; re-initialize MCP client after Railway redeploys (Pitfall P1, O5)
- After 60 days: recalibrate `CORPUS_MISS_THRESHOLD` and hybrid weights from observed score distributions
- After 60 days: evaluate `hybridFuse` min-max normalization — if > 20% of queries show `rangeVec < 0.01`, migrate to Reciprocal Rank Fusion (Pitfall C3)

**Pitfalls to avoid:** C2 (recalibrate after real data), C3 (hybridFuse collapse), O4 (rate limiting), P4 (schema contract)

**Research flag:** Reciprocal Rank Fusion implementation may warrant a quick research spike if migrating from min-max — it is well-documented but requires understanding of pgvector RPC design to implement efficiently in SQL.

---

### Phase 4: External Product (Pre-Launch)

**Rationale:** Only begin after internal validation proves the tool useful and the query log data supports claims about search quality.

**Delivers:** A publicly accessible product at 3gpp-mcp.com with self-service key management, per-user usage visibility, and Railway Pro for zero-downtime deploys.

**Required before opening external access:**
- Build minimal key management page (email → generate key → display once → revoke button) backed by existing `api_keys` table (Pitfall P2 — manual Slack provisioning breaks at > 5 external users)
- Upgrade to Railway Pro ($20/month) for zero-downtime rolling deploys and multi-replica support (Pitfall P5)
- Enforce per-user query limits based on usage view built in Phase 3 (Pitfall P3)
- Publish versioned response schema as JSON Schema in repo; implement old-and-new field dual-emit for any renames with 2-week deprecation window (Pitfall P4)
- Add Origin header validation for DNS rebinding protection (Stack finding R3; relevant once web-based MCP clients are supported)
- Upgrade pdfjs-dist from 4.10.38 to 5.6.205 as a separate, isolated task (Stack finding R4 — verify wasmUrl config and exception class names)

**Pitfalls to avoid:** P2 (key management), P3 (usage visibility), P4 (schema stability), P5 (Railway uptime)

**Research flag:** Key management page (email flow, token display once) is standard web pattern — no research needed. Railway Pro deploy configuration may need a quick review of zero-downtime settings.

---

### Phase Ordering Rationale

- **Phases 1 → 2 are strictly sequential.** Ingesting 24 specs on an unvalidated chunker would produce a poisoned corpus requiring full re-ingestion.
- **Phase 2 → 3 gate exists** because corpus-miss recalibration requires real query data. Internal engineers generate meaningful signal; synthetic tests do not.
- **Phase 3 → 4 gate exists** because self-service key management and Railway Pro are not needed at 3-5 users but are required at external scale.
- **Defer pdfjs-dist upgrade to Phase 4.** The migration risk (WASM config, exception class names) is real and should not be combined with active corpus expansion or user onboarding.
- **RRF migration in Phase 3** (if triggered by data) rather than Phase 1 — it is an improvement to something working, not a fix for something broken.

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack (current versions, breaking changes) | HIGH | npm registry + GitHub release notes verified directly |
| Stack (Railway SSE behavior under 60s idle) | MEDIUM | Proxy timeout confirmed; SSE-specific Railway docs not found |
| Features (table stakes gaps) | HIGH | Derived from direct code inspection, not speculation |
| Features (3GPP Scout competitive positioning) | MEDIUM | Feature list confirmed via web; detail limited (app is login-walled) |
| Architecture (session lifecycle, deploy behavior) | HIGH | Official MCP spec + Railway docs verified |
| Architecture (pgvector scale at 20k vectors) | MEDIUM | pgvector README extrapolated; no 1536-dim/20k-row benchmark found |
| Pitfalls (chunking, hybrid search, first-run failures) | HIGH | Code reviewed line by line; math on hybridFuse collapse is certain |
| Pitfalls (PDF encoding, ETSI URL stability) | MEDIUM | Known pdfjs-dist patterns; not tested against actual ETSI PDFs |

**Overall confidence:** HIGH for Phase 1 (everything is derivable from the codebase). MEDIUM for Phase 3+ (depends on real query data not yet collected).

### Gaps to address during execution

- **`max_score` distribution on real 3GPP queries:** The `0.75` corpus-miss threshold is a placeholder. Empirical calibration during Phase 1 validation is the only way to set it correctly. Store raw `max_score` in `query_logs` before the first real query.
- **`bodyFontSize` on real ETSI PDFs:** No test has been run. This is a Phase 1 blocker, not a Phase 2 optimization. The entire corpus quality gate depends on this heuristic working.
- **pdfjs-dist `legacy/` path in Node.js headless mode under v5.x:** The impact of the `wasmUrl` requirement and exception consolidation on server-side text extraction is not explicitly documented and requires empirical verification before upgrading.
- **Supabase connection pool limits under concurrent sessions:** At 10 engineers this is not a concern; at 100 concurrent users, the shared `supabase` client's HTTP concurrency should be profiled.

---

## Sources

### Primary (HIGH confidence)
- npm registry `registry.npmjs.org/@modelcontextprotocol/sdk` — dist-tags.latest = 1.29.0
- npm registry `registry.npmjs.org/pdfjs-dist` — dist-tags.latest = 5.6.205
- GitHub `github.com/modelcontextprotocol/typescript-sdk/releases` (pages 2-6) — breaking change inventory
- Railway `docs.railway.com/networking/public-networking/specs-and-limits` — 60s keep-alive, 15min max request
- MCP Specification `modelcontextprotocol.io/specification/2025-03-26/basic/transports` — session lifecycle, Origin header requirement
- Supabase `supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes` — HNSW index defaults
- pgvector `github.com/pgvector/pgvector/blob/master/README.md` — HNSW parameters, iterative scan (v0.8.0)
- Codebase direct inspection (`src/ingest/chunker.ts`, `src/server/tools/findSpecClause.ts`, `src/db/schema.sql`, `src/server/index.ts`)

### Secondary (MEDIUM confidence)
- `3gppscout.com` features page (login-walled; feature list confirmed but detail limited)
- OpenAI embedding model docs — `text-embedding-3-small` current status
- Anyscale RAG guide — embedding failure modes on exact identifiers (supports hybrid search design)
- pdfjs-dist `github.com/mozilla/pdf.js/releases` (pages 1-4) — v5.0 API changes

---

*Research completed: 2026-04-24*
*Ready for roadmap: yes*
