# Pitfalls Research

**Date:** 2026-04-24
**Domain:** MCP server for 3GPP spec retrieval

---

## Critical Pitfalls

Pitfalls that cause silent data loss, invisible failures, or require full re-ingestion to fix.

---

### C1: `bodyFontSize` modal shift ruins all chunking for a spec

**What goes wrong:**
`bodyFontSize()` in `src/ingest/chunker.ts` lines 15-31 computes the modal font size across every text item on every page and uses it as the threshold below which text is "body" and above which it is a "heading". Real 3GPP PDFs have cover pages, tables of contents, annexes, figure captions, header/footer stamps, and tables with small-font cell text — all of which can shift the modal. If the modal lands on a heading font size instead of a body font size, the entire heading detection collapses: no headings are detected, no chunks are produced, and the spec ingests as zero or one chunk. This failure is silent — the ingest pipeline reports success and moves on.

**Why it is uniquely risky here:**
All 3 validation specs were chosen by the author. The other 21 specs in the 24-spec corpus have not been run. Some ETSI specs have dense annex sections with hundreds of small-text table rows, which are much more numerous than body paragraphs and will dominate the frequency map.

**Warning signs:**
- A spec ingests with fewer chunks than expected (e.g., 3 instead of 300)
- `list_specs()` returns a very low `chunk_count` for one spec
- Searching for well-known section numbers from that spec returns no results
- The ingestion `console.log` summary shows a spec completing with 0 chunks discarded (nothing to discard if nothing chunked correctly)

**Prevention strategy:**
1. After running ingest on any new spec, immediately query `list_specs()` and assert that `chunk_count` is within a sane range (3GPP TSs typically have 100–600 sections). Flag any spec with fewer than 50 chunks for manual inspection.
2. Add a real-PDF fixture test against at least one full 3GPP PDF before expanding the corpus. Run `chunkBySection` against the fixture and assert on section count, not content.
3. Consider logging the detected `bodyFontSize` and the total number of heading-detected items per spec during ingestion. This makes miscalibration visible immediately.
4. Longer term: compute `bodyFontSize` per page rather than globally, which is more robust to heavy-annex specs.

**Which phase:** Validation (phase 1) — must run real PDFs before corpus expansion.

---

### C2: Corpus miss threshold is calibrated against zero real data

**What goes wrong:**
The `corpus_miss` flag fires when `max_score < 0.75` (`src/server/tools/findSpecClause.ts` line 99). This threshold was chosen during design, not from observed score distributions. With `text-embedding-3-small`, the raw cosine similarity scores between a natural-language query and a spec chunk vary by how domain-specific both are. Telecom engineers asking about "S-GW behavior on missing TEID" will produce cosine similarities in a very different range than general English queries. If the threshold is too high, `corpus_miss` fires on every good retrieval (all results look "low confidence"). If it is too low, genuine misses are never flagged, and the query log never accumulates useful signal for corpus gaps.

Either direction causes the entire query-log-driven corpus improvement loop to produce wrong data.

**Warning signs:**
- In query logs, `corpus_miss` is true for nearly every query, including queries that return high-scoring known-covered sections.
- Or: `corpus_miss` is never true even for queries about specs not in the corpus.
- `max_score` values in logs cluster tightly in a narrow band (e.g., 0.70–0.80) that straddles the threshold.

**Prevention strategy:**
1. During validation, run 10–20 representative queries (known-good and known-out-of-corpus) and log the raw `max_score` for each. Compute the natural score distribution.
2. Treat `0.75` as a placeholder, not a setting. After the first 60 days of real query logs (per PROJECT.md), recalibrate based on observed score distributions for hits vs. misses.
3. Store `max_score` in `query_logs` alongside the `corpus_miss` boolean. Currently, only the boolean is stored. Without the raw score, recalibration is impossible.

**Which phase:** Validation (phase 1) to baseline; recalibration after 60 days of internal use.

---

### C3: Min-max normalization in `hybridFuse` collapses when all candidates are near-identical

**What goes wrong:**
`hybridFuse()` (`src/server/tools/findSpecClause.ts` lines 17-31) min-max normalizes vector scores across the candidate set before fusing. If all `topK * 3` candidates have nearly identical vector scores (as happens when a query targets a very specific protocol ID and the corpus contains many chunks from the same spec), `rangeVec` approaches zero and every candidate gets `normVec ≈ 0` (because the guard returns 0 on zero range). The entire ranking collapses to keyword score only, the `0.7` vector weight contributes nothing, and the top result is determined entirely by `ts_rank_cd`. This is not a bug per se — it is a mathematical property of min-max normalization — but it means the effective weights shift away from the declared `0.7 / 0.3` ratio in ways that are invisible to operators.

**Warning signs:**
- Results for very specific spec-ID queries (e.g., "TS 29.274 section 7.2.3") are unexpectedly ranked lower than for broader natural-language queries.
- Inspecting fused results shows `final_score` values clustered near `0.0` for the vector component despite all candidates being vector-close.

**Prevention strategy:**
1. Log `rangeVec` and `rangeKw` in a debug field for the first few weeks of real queries. If `rangeVec < 0.01` on more than 20% of queries, the normalization is collapsing regularly.
2. Consider Reciprocal Rank Fusion (RRF) instead of min-max normalization. RRF combines rank positions, not raw scores, and does not suffer from this collapse. It is the standard approach for hybrid retrieval fusion as of 2024-2025.
3. Short-term: add a minimum-range guard (`const rangeVec = Math.max(maxVec - minVec, 0.01)`) so that close-score candidates still receive proportional differentiation rather than collapsing to zero.

**Which phase:** Validation (phase 1). Tune before corpus expansion.

---

### C4: OpenAI embedding API failure aborts the entire spec's ingestion permanently

**What goes wrong:**
`embedChunks()` in `src/ingest/embed.ts` throws immediately on any OpenAI API error (rate limit, transient 5xx). The ingest orchestrator in `src/ingest/index.ts` catches this at the spec level and calls `continue`, so the spec's ingestion is abandoned after embedding succeeds for `N` of `M` batches. Crucially, `upsertChunks` is only called after all batches complete — so any partial embedding work is discarded entirely. Re-running the ingest re-embeds from the start, incurring the full OpenAI cost again and risking the same abort if the rate-limit condition persists.

With a 24-spec corpus at ~200 chunks/spec averaging ~300 tokens each: 24 × 200 = ~4800 chunks. A rate-limit hit on batch 47 of 48 (batch 4) for the last spec forces re-embedding all ~4700 chunks that were in that spec's run. At $0.02/1M tokens for text-embedding-3-small, this is negligible in cost but non-negligible in time (5–15 minutes).

**Warning signs:**
- Ingest log shows `[ingest] TS29XXX failed` for a spec followed by other specs completing normally.
- `list_specs()` shows the failed spec absent from the corpus entirely.
- Re-running ingest completes for that spec but the process takes as long as the first run.

**Prevention strategy:**
1. Add exponential-backoff retry with 3 attempts and delays of [1s, 4s, 16s] around each `client.embeddings.create()` call in `embed.ts`. The OpenAI Node SDK has its own retry but it has a maximum of 2 retries by default and does not handle 429s with proper backoff.
2. Move `upsertChunks` into the batch loop so that successfully embedded batches are persisted before moving to the next batch. On re-run, chunks with existing embeddings skip embedding.
3. As a quick mitigation before the full fix: add a per-batch console.log that records which batch completed, so an operator knows the restart point.

**Which phase:** Validation (phase 1) if you hit a rate limit during the 3-spec run; mandatory fix before corpus expansion to 24 specs.

---

### C5: `canvas` native dependency fails silently on Railway / CI

**What goes wrong:**
`canvas` (`^3.1.0`) is listed as a production dependency in `package.json`. It is a native Node.js addon that requires Python, `node-gyp`, `libcairo`, `libpango`, and `pkg-config` at build time. Railway's default Nixpacks build environment does not include `libcairo`. If `npm install` silently skips the native build (because `canvas` is in `dependencies`, not `optionalDependencies`), the resulting `node_modules` does not contain the compiled addon. When `pdfjs-dist` attempts to use it at parse time, it will either fall back to a software renderer (producing degraded text extraction) or throw an import error that crashes the ingestion process at startup.

The issue is that this fails at deploy time on Railway, not during local development where the engineer's machine likely has the build toolchain. The first Railway deployment will either fail to build or fail to parse PDFs.

**Warning signs:**
- Railway build log shows `canvas` install warnings: `gyp ERR! build error`, `npm warn install`, or the build completes but `canvas` is listed under `optional` fallbacks.
- The ingestion process crashes on first `parsePdf()` call with a `Cannot find module 'canvas'` or related error.
- Text extraction works locally but produces different (degraded) output on Railway.

**Prevention strategy:**
1. Move `canvas` from `dependencies` to `optionalDependencies` in `package.json`. This tells Railway/npm that the build can succeed without it.
2. In `src/ingest/pdf.ts`, explicitly pass `{ disableRange: true, isEvalSupported: false }` options to `getDocument()` and set `GlobalWorkerOptions.workerSrc = ''` (already done). Verify that pdfjs-dist operates in a no-canvas mode and produces equivalent text output.
3. Run `npm install --omit=optional` and execute the ingestion pipeline against a test PDF to confirm text extraction quality is unaffected.
4. Add a Railway `Dockerfile` or `nixpacks.toml` that explicitly installs `libcairo-dev` and `libpango1.0-dev` if canvas rendering is found to be necessary.

**Which phase:** Validation (phase 1) — will block the first Railway deployment.

---

### C6: MCP protocol version mismatch breaks client initialization silently

**What goes wrong:**
The MCP spec requires that the server respond to the `initialize` request with a `protocolVersion` field. If the client sends `2025-03-26` and the server's `@modelcontextprotocol/sdk` version declares a different version, the client may refuse to complete initialization. Claude Code and Kiro each ship their own MCP client library version, and the SDK version in `package.json` (`^1.12.1`) could pull a newer patch that bumps the declared protocol version. The client would then either disconnect immediately (correct behavior per spec) or fall back to an older transport and fail to send the `MCP-Protocol-Version` header (observed in older client versions).

Since the code has never been run, there is no baseline for whether the current SDK version produces a protocol version that Claude Code's current client accepts.

**Warning signs:**
- MCP client connects but immediately disconnects after the `InitializeRequest`.
- Server logs show no `CallToolRequestSchema` handler fires.
- Claude Code shows the server as "connected" but tool calls return "tool not found" or time out.
- The `Mcp-Session-Id` header is absent from subsequent requests (initialization never completed).

**Prevention strategy:**
1. During validation, run the MCP Inspector tool (`npx @modelcontextprotocol/inspector`) against the local server before testing with Claude Code. This makes the initialization handshake visible.
2. Pin `@modelcontextprotocol/sdk` to a minor version (`~1.12.1`) rather than a caret range to prevent silent protocol-version bumps.
3. Add a `/health` or `/` endpoint that returns the SDK version and declared protocol version so it is observable without MCP Inspector.

**Which phase:** Validation (phase 1) — must be confirmed before any user onboarding.

---

### C7: HNSW index query without `ef_search` tuning misses relevant chunks at scale

**What goes wrong:**
The schema in `src/db/schema.sql` creates an HNSW index with `ef_construction=128, m=16`. At query time, the `match_chunks` function performs `ORDER BY sc.embedding <=> query_embedding LIMIT match_count`. The HNSW index uses `ef_search` (default: 40 in pgvector) to bound the search graph traversal. When `match_count` is large (e.g., `topK=10` → `match_count=30`) or when filtering is added in the future, `ef_search=40` may not explore enough of the graph to find the true nearest neighbors, producing lower recall than a sequential scan. This is the "fewer results than expected" problem documented by pgvector: the index returns fewer than `match_count` rows that pass filters.

With the current corpus size (24 specs × ~200 chunks = ~4800 chunks), the index is small enough that this is unlikely to matter — a sequential scan would be faster. But as the corpus grows (3GPP has hundreds of specs), and especially once per-release or per-spec filtering is added to `match_chunks`, recall degradation becomes real.

**Warning signs:**
- `match_chunks` returns fewer rows than `match_count` even when that many rows exist.
- Adding `SET hnsw.ef_search = 200` before queries noticeably improves result quality on hard queries.

**Prevention strategy:**
1. In `src/db/schema.sql`, add a comment noting that `hnsw.ef_search` should be set to at least `2 × match_count` for production use. Document this as a Supabase session variable: `SET hnsw.ef_search = 100`.
2. Once the corpus reaches 20K+ chunks (well beyond current scope), re-evaluate whether HNSW `m=16` and `ef_construction=128` are sufficient. Increasing `m` to 32 improves recall at higher memory cost.
3. For the current scale (5K chunks), a sequential scan (`SET enable_indexscan = off`) may outperform the HNSW index. Run `EXPLAIN ANALYZE` after first corpus load.

**Which phase:** Corpus expansion (phase 2) for awareness; must address before going to 100K+ chunks.

---

## Operational Pitfalls

Pitfalls that cause pain during day-to-day operation but can be diagnosed and recovered from.

---

### O1: "Never been run" startup failures — the classic first-run checklist

**What goes wrong:**
TypeScript projects that compile cleanly but have never been executed commonly fail at runtime in several specific ways:

**ESM / `.js` extension errors:** The project uses `"type": "module"` and TypeScript with `"module": "NodeNext"` or similar. All internal imports in compiled output must use `.js` extensions, even though the source files are `.ts`. If any import in `src/` uses a bare path without `.js` (e.g., `import { loadConfig } from '../shared/config'`), the compiled output will fail with `ERR_MODULE_NOT_FOUND` at runtime. TypeScript does not catch this — it is a runtime-only error.

**Environment variable names mistyped:** `loadConfig()` checks for `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `OPENAI_API_KEY`. If the `.env` file or Railway service variables use different casing or underscores (e.g., `SUPABASE_SERVICE_KEY` instead of `SUPABASE_SERVICE_ROLE_KEY`), the server crashes at startup with "Missing required env vars" — before accepting any connections.

**Supabase RPC functions not applied:** The schema in `src/db/schema.sql` must be applied to the Supabase project manually. If `match_chunks` or `list_specs` RPCs are not present, the first tool call returns a Supabase error that surfaces as `DB_ERROR` to the client — with no indication that the schema is missing.

**`dist/` directory absent:** The start command is `node dist/server/index.js`. If `npm run build` has not been run, this fails immediately with `Cannot find module`. Railway's build process should run `npm run build` automatically via Nixpacks, but a missing `build` script or TypeScript errors that prevent compilation will leave `dist/` empty.

**Warning signs:**
- Server exits immediately after `npm run start` with a module or env-var error.
- First `POST /mcp` returns `500` or `DB_ERROR` despite correct auth.
- Claude Code shows the server as unreachable.

**Prevention strategy:**
1. Create a startup checklist for first-run: (a) `.env` set with all 3 vars, (b) schema SQL applied to Supabase, (c) `npm run build` completed without errors, (d) at least one API key in `api_keys` table.
2. Add a `GET /health` endpoint that returns `{ ok: true, env: { supabase: !!url, openai: !!key }, dbConnected: bool }`. Run it against Railway before testing with MCP.
3. Run `npm run build && node dist/server/index.js` locally with real env vars before the first Railway deployment.

**Which phase:** Validation (phase 1) — this is the literal first thing that must work.

---

### O2: PDF text encoding — garbled text and Unicode normalization failures

**What goes wrong:**
ETSI 3GPP PDFs are typeset documents, not digitally native text. Several encoding issues commonly affect pdfjs-dist text extraction:

- **Ligatures and special characters:** Technical specs use characters like `→`, `≤`, `≥`, `⊆`, `Ø` (null bearer), and Greek letters (`α`, `β`). pdfjs-dist extracts these correctly in most cases, but some ETSI PDFs use custom font encodings or Type 3 fonts that map code points to private-use Unicode ranges. The extracted text looks like random symbols: `f`, `æ`, `¬` instead of legitimate characters.
- **Hyphenation at line breaks:** PDFs break words across lines with a soft hyphen that pdfjs-dist preserves as two separate text items. The chunker joins `item.text` values with spaces, so "mes-\nsage" becomes "mes- sage" in the database. Queries for "message" will not match "mes- sage" in full-text search.
- **Table cell text ordering:** Tables in 3GPP specs (which are extensive) have text items that pdfjs-dist returns in visual scan order, not logical reading order. A table row might become "Value | IE | Condition | 5 | Create Session Request | Mandatory" in the extracted text, which looks grammatically incoherent to the embedding model.

**Warning signs:**
- Searching for a known phrase from a spec returns no results.
- Inspecting a stored `verbatim_text` chunk in Supabase shows symbols or character sequences that do not appear in the source PDF.
- `ts_rank_cd` returns 0 for queries that should obviously match (keyword search completely fails for that section).

**Prevention strategy:**
1. After ingesting each new spec, run a spot-check query: take a known 5-word phrase from a section heading of that spec and search for it. If `find_spec_clause` returns that section as a top result, encoding is likely correct.
2. Add a post-parse sanitization pass in `pdf.ts` that: (a) collapses `- \n` soft hyphens (join "mes-" + "sage" → "message"), (b) strips or replaces non-printing characters (Unicode ranges U+E000–U+F8FF private use area).
3. Consider logging the first 100 characters of extracted text for each page during ingestion and writing it to a debug file. A 5-second scan of this file reveals encoding corruption immediately.

**Which phase:** Validation (phase 1) when running real PDFs; systematic prevention before corpus expansion.

---

### O3: `logQuery` silent failure means the corpus-gap feedback loop breaks

**What goes wrong:**
`logQuery()` in `src/server/tools/queryLog.ts` is fire-and-forget. If Supabase is unavailable, the `query_logs` table is missing (schema not applied), or Row Level Security blocks the service-role key from inserting, the `.catch()` handler emits `console.error` and moves on. There is no alert, no metric, and no retry. The entire 60-day corpus-improvement plan described in PROJECT.md depends on accumulating query logs. If logging has been silently broken since deployment, there is no data to recalibrate the corpus-miss threshold or identify corpus gaps.

This is particularly treacherous because the MCP tool response is unaffected — an engineer querying the server has no idea that their query was never logged.

**Warning signs:**
- `query_logs` table in Supabase shows 0 rows after days of real usage.
- Railway logs contain `[queryLog] insert failed: ...` lines that no one has been watching.

**Prevention strategy:**
1. Add a startup check that performs a test insert into `query_logs` and deletes it immediately. If this fails, log a prominent warning and optionally refuse to start (or at least set a flag that disables the corpus-miss loop).
2. Add a weekly `SELECT COUNT(*) FROM query_logs` query that someone on the team runs manually before the 60-day recalibration. A count of zero is a clear alarm.
3. Longer-term: emit a Railway metric (via stdout log in a structured format that Railway can scrape) for each failed `logQuery` call. This makes silent log failure observable without external tooling.

**Which phase:** Validation (phase 1) to verify it works; monitor continuously during internal use.

---

### O4: No rate limiting — leaked key causes runaway OpenAI spend

**What goes wrong:**
As documented in CONCERNS.md, there is no per-key or global rate limit on `POST /mcp`. Each tool call makes one OpenAI embedding API call. A leaked API key (shared in a Slack message, committed to a public repo, or obtained by a confused AI that decides to call the tool in a loop) can generate hundreds of OpenAI calls per minute. At $0.02/1M tokens for `text-embedding-3-small`, individual calls are cheap (~$0.000006 per 300-token query), but at 1000 requests/minute that is $0.36/minute or ~$500/day. The Supabase side is more constrained (free tier has connection limits), but the OpenAI bill has no ceiling until a hard spend limit is set in the OpenAI dashboard.

**Warning signs:**
- OpenAI usage dashboard shows a spike not correlated with expected user activity.
- Railway request logs show many requests per second from a single IP or session ID.

**Prevention strategy:**
1. Set a hard spend limit in the OpenAI API dashboard immediately. $10/month is reasonable for internal validation; raise it when you have real usage data.
2. Add `express-rate-limit` keyed on `res.locals.keyId` before corpus expansion or external access. 60 requests/minute per key is a sensible starting point for interactive use.
3. Add the `top_k` upper-bound cap (`if (topK > 20) topK = 20`) documented in CONCERNS.md before any external users.

**Which phase:** Set OpenAI spend limit in validation (phase 1); implement rate limiting before internal rollout (phase 3).

---

### O5: Session store memory leak on Railway restart cycle

**What goes wrong:**
The session `transports`, `sessionKeyIds`, and `sessionLastActivity` Maps are held in process memory. Railway Hobby tier restarts services on redeploy (zero-downtime deployments are not available on Hobby). On restart, all sessions are lost. Any MCP client with a stored `Mcp-Session-Id` will receive `404 Session not found` on all subsequent requests until it re-initializes. Claude Code handles this by re-sending `InitializeRequest` (per the MCP spec, a 404 on a session-bearing request MUST trigger re-initialization). But if the client does not comply with this requirement, tools silently stop working after a Railway deployment.

Separately, the cleanup interval starts at process boot. If a client opens sessions rapidly (possible during MCP client reconnect storms after a restart), 60 seconds of session accumulation before the first cleanup tick can hold many orphaned sessions.

**Warning signs:**
- After a Railway deployment, tool calls return "Session not found" or produce no response.
- Users report that the tool "stopped working" after a deployment with no error message.

**Prevention strategy:**
1. Document in the README that the server is stateless across restarts and that clients must re-initialize after a Railway deployment. Include in the internal rollout Slack announcement.
2. Test the session-not-found → re-initialize flow explicitly with MCP Inspector before the internal rollout.
3. The 30-minute TTL and 60-second cleanup tick are already implemented. No code changes needed for basic protection; just validate it works.

**Which phase:** Validation (phase 1) — test the re-init flow before rollout.

---

### O6: ETSI PDF URL format changes break corpus re-ingestion

**What goes wrong:**
The three existing `CORPUS` entries in `src/ingest/corpus.ts` use ETSI CDN URLs with a specific pattern:
```
https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf
```
The path encodes both the spec number range (`129200_129299`), the spec number (`129274`), and the version in two formats (`19.04.00_60` and `v190400`). When a spec is updated to a new release, the URL changes completely. When ETSI reorganizes its CDN (which it has done historically), all URLs break simultaneously.

The 24-spec corpus will have at least 24 URL dependencies on ETSI CDN availability and URL stability. During a corpus re-ingestion run (e.g., after a spec release update), broken URLs will cause the spec to fail with `HTTP 404` after 3 retry attempts, and that spec silently falls out of the corpus.

**Warning signs:**
- Running ingest on a previously working spec fails with `HTTP 404` or `HTTP 403`.
- `list_specs()` shows the spec is missing after a re-ingest run.

**Prevention strategy:**
1. Before expanding to 24 specs, manually verify all 24 URLs resolve to downloadable PDFs. Record the last-verified date in `CORPUS.md`.
2. Keep local PDF copies of all ingested specs. If a URL breaks, the PDF backup allows immediate re-ingestion from disk without waiting for ETSI to fix the CDN.
3. Add a `npm run verify-corpus` script that does a `HEAD` request to each URL in `CORPUS` and reports 404s before running the full ingest. This is a 5-minute script that prevents wasted embedding API calls.

**Which phase:** Before corpus expansion (phase 2).

---

## Product Transition Pitfalls

Pitfalls that emerge specifically when moving from internal tool to external product.

---

### P1: Verbatim text display without context causes misinterpretation

**What goes wrong:**
The tool is designed to return verbatim spec text with no paraphrasing. This is correct for the primary use case: generating a citable clause. But spec text is written with the assumption that the reader knows the surrounding context — defined terms (e.g., "IE" = Information Element, "APN" = Access Point Name), cross-references to other sections ("as defined in clause 7.1"), and conditional prose ("shall" vs. "should" vs. "may" as defined in RFC 2119 but sometimes overridden by the spec itself).

External users without deep 3GPP knowledge may take returned verbatim text out of context, misread a conditional as an absolute, or miss that the governing definition is in a section not returned. When they use this as a compliance argument and it is wrong, they will blame the tool.

**Warning signs:**
- External users report that "the spec says X" where X is a returned chunk, but engineers who read the surrounding context see that X is conditional.
- Users ask questions about definitions that are not in any returned chunk.

**Prevention strategy:**
1. In the MCP tool description, add explicit language: "Returns verbatim text. Always verify the full section context in the original spec before use in formal compliance disputes."
2. Return the `page_start` field prominently in the citation output (already done), and remind users to cross-reference the original PDF.
3. When building the productized version, add a "surrounding context" feature that returns adjacent section chunks. This is a phase 4+ feature.

**Which phase:** Internal rollout (phase 3) — set expectations in onboarding; formal address in product (phase 4+).

---

### P2: API key management becomes a support burden at external scale

**What goes wrong:**
The current key provisioning flow is: run `npm run create-key -- <user_label>` locally, copy the printed token, send it to the user via Slack. This is acceptable for 3 internal users and intolerable for 30+ external users. There is no web interface, no self-service, no email delivery, no key rotation, and no way for a user to revoke their own key. A user who suspects their key is leaked must contact the operator.

External users expect a minimum viable self-service experience. The absence of it creates a support burden that scales linearly with user count and erodes trust if a key is leaked and cannot be rotated quickly.

**Warning signs:**
- More than 5 external users onboarded using the manual Slack flow.
- Any user reports a suspected key leak and cannot self-revoke.

**Prevention strategy:**
1. Before opening external access, build a minimal key management page: email → generate key → display once → revoke button. This does not need Stripe. Even a single-page Next.js app backed by the existing Supabase `api_keys` table is sufficient.
2. Set a clear policy: keys are issued on request; users email a specific address; keys are revoked within 24 hours of a reported leak. Document this in `README.md` for external users.

**Which phase:** Pre-launch (phase 4) — must exist before any external users receive keys.

---

### P3: No per-user usage visibility makes billing and abuse detection impossible

**What goes wrong:**
The `query_logs` table has `api_key_id` for attribution, but there is no dashboard, export, or aggregation query that makes per-user usage visible. When building pricing (e.g., 500 queries/month free then $X/query), there is no way to tell a user how many queries they have used, no way to enforce a limit, and no way to detect a single user generating 90% of all queries.

This is not a problem during internal validation (10 known users, no billing). It becomes a hard blocker for external monetization.

**Warning signs:**
- Preparing a pricing page without being able to tell users their usage.
- A single user's key generating unexpectedly large OpenAI costs and no way to identify it quickly.

**Prevention strategy:**
1. Write a SQL view in Supabase: `CREATE VIEW user_query_summary AS SELECT api_key_id, user_label, COUNT(*) AS queries_total, MAX(ts) AS last_seen FROM query_logs JOIN api_keys ... GROUP BY api_key_id, user_label`. This takes 10 minutes and makes usage visible immediately.
2. Before launching billing, hook this view into a minimal admin page or a daily Slack report.
3. Rate limiting (O4) provides a per-key ceiling; the view provides the visibility to set that ceiling correctly per user tier.

**Which phase:** Internal use (phase 3) for the view; enforce limits before external billing (phase 4).

---

### P4: Schema field changes break all existing clients silently

**What goes wrong:**
PROJECT.md states: "`find_spec_clause` and `list_specs` response fields are additive-only; existing fields never renamed/removed without 2-week deprecation window." This constraint is correct and important, but it is currently enforced only by team discipline — there is no test that asserts the response shape.

If `citation` is renamed to `citation_string` for consistency, or `score` is renamed to `final_score`, every Claude Code/Kiro client that has cached the tool description will start producing malformed citation strings or failing to extract scores. These failures are silent in the client — the LLM will improvise and produce a different (wrong) output format.

**Warning signs:**
- After a server update, the LLM-generated citation strings change format without a tool update.
- Users report that citations no longer include the section number or release.

**Prevention strategy:**
1. Add a contract test to `findSpecClause.test.ts` that asserts the exact shape of the success response: `expect(result).toMatchObject({ results: [{ verbatim_text: ..., citation: ..., spec_id: ..., release: ..., section_number: ..., section_title: ..., page_start: ..., score: ... }] })`. This test fails immediately on any rename.
2. Before the external launch, publish a versioned schema document (even a simple JSON Schema file in the repo) that clients can validate against.
3. Implement the deprecation window policy in code: return both the old and new field name for 2 weeks during any rename, then remove the old name.

**Which phase:** Internal rollout (phase 3) — add the contract test before external users depend on the schema.

---

### P5: Railway Hobby tier restart behavior causes user-visible downtime

**What goes wrong:**
Railway Hobby tier does not support zero-downtime deployments. Each redeploy causes a brief service interruption (typically 2–10 seconds) during which all in-flight MCP connections are dropped and the health check must pass before traffic is restored. For an internal tool with a small team, this is a minor nuisance. For an external product where users are paying for reliability, this is a contractual risk.

Additionally, Railway Hobby has no SLA. The `3gpp-mcp.com` domain implies a professional product expectation. External users will not know or care that the downtime is a hosting tier limitation.

**Warning signs:**
- Users report disconnections or "tool not available" errors during the deployment window.
- The MCP client needs to re-initialize after every Railway deployment (confirmed by O5 above).

**Prevention strategy:**
1. Upgrade to Railway Pro ($20/month) when preparing for external access. Pro supports multiple replicas and zero-downtime deployments.
2. During internal validation and rollout, communicate deploy windows to the team on Slack and advise them to re-initialize their MCP client if they see connection errors.
3. Add a `/health` endpoint for Railway health checks to minimize the downtime window.

**Which phase:** Internal use on Hobby is acceptable; upgrade to Pro before any external launch (phase 4).

---

## Phase Mapping

| Phase | Key Pitfalls to Address | Priority |
|-------|------------------------|----------|
| Phase 1: Validation | C1 (bodyFontSize on real PDFs), C5 (canvas on Railway), C6 (MCP protocol handshake), O1 (first-run startup checklist), O2 (PDF encoding spot check), O3 (verify logQuery works), O5 (session re-init after restart) | Blockers — do not advance without |
| Phase 1: Validation | C2 (baseline corpus_miss distribution), C3 (observe hybridFuse score collapse), C4 (embedding retry on rate limit) | Measure now, fix before phase 2 |
| Phase 2: Corpus Expansion | C4 (embed retry — mandatory at 24-spec scale), C7 (HNSW ef_search awareness), O6 (verify all 24 ETSI URLs), O4 (set OpenAI spend limit) | Required before running 24-spec ingest |
| Phase 3: Internal Rollout | O4 (rate limiting per key), O3 (monitor log continuity), P4 (add response schema contract test), P1 (set context expectations in onboarding), P3 (user usage SQL view) | Before giving keys to 3+ users |
| Phase 4: External Product | P2 (self-service key management), P3 (enforce usage limits and billing), P4 (versioned schema contract), P5 (Railway Pro for zero-downtime) | Blockers before any public access |
| Ongoing | C2 (recalibrate corpus_miss after 60 days of real data), O6 (re-verify ETSI URLs on each re-ingest) | Recurring maintenance |

---

## Confidence Assessment

| Area | Confidence | Basis |
|------|------------|-------|
| Chunking / PDF extraction pitfalls | HIGH | Code reviewed directly; bodyFontSize and pdf.ts analyzed line by line |
| Hybrid search scoring pitfalls | HIGH | hybridFuse and schema.sql reviewed directly; min-max collapse is a mathematical certainty, not an estimate |
| MCP protocol / session pitfalls | HIGH | MCP spec docs verified (modelcontextprotocol.io); server code reviewed |
| "Never been run" failure modes | HIGH | Established patterns from TypeScript/ESM projects; config.ts and package.json reviewed |
| PDF encoding issues | MEDIUM | pdfjs-dist docs and ETSI PDF characteristics; not tested against actual ETSI PDFs yet |
| Product transition pitfalls | MEDIUM | Based on standard SaaS productization patterns; not specific to MCP or 3GPP |
| HNSW tuning pitfalls | MEDIUM | pgvector docs verified; specific impact at current corpus size is LOW but grows with scale |

---

*Research: 2026-04-24*
