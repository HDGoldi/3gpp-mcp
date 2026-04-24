# Stack Research

**Date:** 2026-04-24
**Domain:** Hosted MCP server for 3GPP spec retrieval

---

## Current Stack Assessment

The existing stack is fundamentally sound. TypeScript 5.8, Express 5, Supabase pgvector, and OpenAI text-embedding-3-small are all appropriate choices for this domain. The architecture is correctly structured for a hosted Streamable HTTP MCP server.

However, there is meaningful version drift in two dependencies that should be addressed before expanding the system:

- `@modelcontextprotocol/sdk` 1.12.1 is 17 minor versions behind the current stable 1.29.0. The gap includes a security fix (cross-client response data leakage, v1.26.0), a breaking rename in v1.14.0, a `MCP-Protocol-Version` header requirement added in v1.13.0, and DNS rebinding protections added in v1.13.3.
- `pdfjs-dist` 4.10.38 is one major version behind the current stable 5.6.205. v5.0 introduced API-major changes (WASM decoder, exception consolidation). The legacy build path used by the project (`pdfjs-dist/legacy/build/pdf.mjs`) needs verification against v5.x.

Everything else — the OpenAI embedding choice, Supabase/pgvector configuration, Railway deployment model — is either current or requires only minor tuning rather than changes.

---

## Key Findings

### 1. @modelcontextprotocol/sdk: 1.12.1 is significantly behind current stable (1.29.0)

**Current installed:** 1.12.1
**Current stable:** 1.29.0 (released 2025-03-30; npm `latest` tag confirmed)
**Pre-release:** 2.0.0-alpha.2 (do not use; unstable)

Notable changes between 1.12.1 and 1.29.0:

- **v1.13.0** — `MCP-Protocol-Version` header is now required on HTTP transport requests. The SDK's `StreamableHTTPServerTransport` handles this automatically on the server side, but clients connecting without it may fail. This is a protocol spec change (MCP 2025-03-26), not just an SDK change. The SDK also added `ResourceTemplateReference` (renamed from `ResourceReference`) and elicitation support.
- **v1.13.3** — DNS rebinding protections added. Servers now validate the `Origin` header. This aligns with the current MCP spec security requirement ("Servers MUST validate the `Origin` header on all incoming connections to prevent DNS rebinding attacks"). If the server does not already do this, the SDK may enforce it or provide the tooling to do so.
- **v1.14.0** — Breaking rename: the method `reject` was renamed to `decline` to comply with spec updates. Any code calling `.reject()` on a request will break silently or throw.
- **v1.15.0** — Reverted a separate breaking change introduced in v1.13.3 around tool output schema type safety. Net effect: v1.15.0 is the first stable version after v1.13.x churn.
- **v1.17.x** — Streamable HTTP write-after-end crash fixed; OIDC discovery support; composable fetch middleware.
- **v1.24.0** — Tasks implementation, SSE reconnection improvements.
- **v1.25.0** — Spec compliance: removed loose/passthrough types. This is potentially a TypeScript-level breaking change if the project passes extra fields anywhere.
- **v1.26.0** — Security fix: sharing server/transport instances could leak cross-client response data (CVE GHSA-345p-7cg4-v4c7). This is directly relevant to the existing architecture, which uses a `Map<string, StreamableHTTPServerTransport>` for session management.
- **v1.28.0** — Schema validation now rejects plain JSON Schema objects passed as `inputSchema`; connection cleanup improvements; RFC 8252 loopback compliance.
- **v1.29.0** — Null TTL disallowed; typings export fixes; extensions in capability objects; Windows stdio fix.

**Risk assessment:** The v1.26.0 security fix (cross-client transport leakage) is the highest-priority item. The v1.14.0 `reject` → `decline` rename is a hard breaking change. The `MCP-Protocol-Version` header (v1.13.0) affects protocol compliance. All three must be addressed before expanding the server.

**Confidence:** HIGH — npm registry `latest` tag confirmed 1.29.0; release notes verified directly on GitHub.

---

### 2. pdfjs-dist: 4.10.38 is one major version behind (5.6.205); migration risk is moderate

**Current installed:** 4.10.38 (the final release in the 4.x line, dated ~January 2025)
**Current stable:** 5.6.205 (released 2025-03-29; npm `latest` tag confirmed)

The 5.x line began with v5.0.375 (March 15, 2025). Key API-major changes in v5.0:

- **OpenJPEG WASM integration:** The OpenJPEG decoder moved into a separate `.wasm` file. Server-side Node.js usage now requires passing a `wasmUrl` option (or disabling the decoder). Without this, PDF parsing will either fail or silently skip JPEG-2000 images. 3GPP spec PDFs are text-heavy and unlikely to use JPEG-2000, but this is an untested assumption.
- **Exception consolidation:** `MissingPDFException` and `UnexpectedResponseException` were merged into a single exception type. Any catch blocks in `src/ingest/pdf.ts` that match on these specific error types by name will stop working.
- **`renderTextLayer` and `updateTextLayer` removed** in v4.5.136 (prior to v5.0): the project does not use these (it only calls `getTextContent()`), so this is not a blocker.
- **CSS `userUnit` change:** Affects viewer/rendering, not relevant for headless text extraction.
- **Legacy build path:** The project imports `pdfjs-dist/legacy/build/pdf.mjs`. This path exists in v4.x for Node.js compatibility (polyfills for DOM APIs). In v5.x, the polyfill requirements changed — `ReadableStream` and `URL` polyfills were removed in v5.5.207, indicating the library now assumes Node.js 20+ native support. The `legacy/` path may still exist but its content and necessity changed.

**Current behavior in production:** pdfjs-dist 4.10.38 works for text extraction with font metrics (`getTextContent()` returns items with `str`, `transform`, and `height` fields — the font size is derived from `transform[3]` or `height`). This core API has not changed across 4.x and 5.x.

**Recommendation:** Stay on 4.10.38 until the system passes end-to-end validation. Then upgrade to 5.6.205 as a separate task, verifying: (1) wasmUrl configuration for Node.js, (2) exception class names in catch blocks, (3) font transform extraction still works.

**Confidence:** MEDIUM — Release notes verified; the specific impact on `pdfjs-dist/legacy/build/pdf.mjs` in Node.js headless use was not explicitly documented and requires empirical verification.

---

### 3. Railway: Streamable HTTP and SSE work, but the 60-second keep-alive timeout is a live risk

**Confirmed limits (from Railway's specs-and-limits documentation):**
- Proxy keep-alive timeout: **60 seconds**
- Maximum HTTP request duration: **15 minutes**
- Maximum concurrent connections per service: 10,000
- Requests per connection: 10,000

The MCP Streamable HTTP transport uses SSE streams for server-to-client messages. Each SSE stream is an open HTTP connection. The 60-second keep-alive timeout means that if no SSE event is written for 60 seconds, Railway's proxy will close the connection from the client's perspective.

**Impact on this system:** The current architecture opens an SSE stream per POST request and closes it after sending the tool response. If `findSpecClause()` — which involves an OpenAI embedding call plus a Supabase RPC — takes more than 60 seconds, Railway will close the connection before the response arrives. Normal latency for this tool should be 1-5 seconds, well within the limit.

The more dangerous case is the GET-based persistent SSE stream (the "listening" endpoint per the MCP spec). If a client opens a GET connection and no server-initiated events are sent for 60 seconds, Railway will kill it. The current server does not appear to proactively send keep-alive SSE comments, which means idle GET connections will be dropped.

**Mitigation:** Send periodic SSE keep-alive comments (`": keepalive\n\n"`) on idle GET connections. Standard SSE pattern; takes 5 lines of code. The 15-minute maximum request duration is not a concern for typical usage.

**The 90-second free tier timeout noted in PROJECT.md is consistent with this finding** — the Hobby tier ($5/month) avoids the aggressive free tier cutoff.

**Confidence:** HIGH for the 60-second keep-alive limit (confirmed in Railway docs); MEDIUM for the specific behavior of GET-based SSE connections (Railway docs don't explicitly address SSE, but the proxy timeout applies uniformly).

---

### 4. OpenAI text-embedding-3-small: still the right choice in 2026

**Current model:** `text-embedding-3-small` (1536 dimensions, supports dimension reduction)

As of April 2026:

- OpenAI has not released a fourth-generation embedding model beyond the `text-embedding-3` series (3-small and 3-large). These remain the current production models.
- `text-embedding-3-small` at 1536 dimensions is the correct default for this use case. At 512 dimensions (truncation is native to the API), it scores better than `text-embedding-ada-002` on MTEB benchmarks while being 5x cheaper.
- `text-embedding-3-large` (3072 dimensions) offers marginally better retrieval quality but costs 6.25x more per token. For 3GPP spec text — structured, domain-specific, with strong keyword signals — the quality delta does not justify the cost increase.
- Open-weight alternatives (e.g., BGE-large, E5-large) could reduce OpenAI API dependency but require self-hosting an inference endpoint. Given that the system already uses OpenAI at query time and the cost is low (ingestion is one-time; queries embed a single short string), this is not worth the operational complexity.
- The system's hybrid search design (0.7 vector + 0.3 keyword) partially compensates for any embedding quality gap by boosting exact spec ID matches via `ts_rank_cd`. This makes the choice of `text-embedding-3-small` more robust than it would be in a pure vector search system.

**Confidence:** HIGH for "text-embedding-3-small is still the current model" (npm registry, OpenAI docs pattern); MEDIUM for "no better alternative worth switching to" (MTEB leaderboard data not directly accessible, based on published benchmark comparisons and known model releases).

---

### 5. Supabase pgvector: HNSW is the right index; minor configuration improvements available

**Current pgvector version on Supabase:** pgvector 0.8.2 (confirmed from pgvector README).

Key developments since HNSW was introduced:

- **Iterative index scans** (v0.8.0): When a query includes a WHERE clause filter (e.g., `spec_id = 'TS29274'`), pgvector can now scan more of the HNSW index automatically to find enough results that pass the filter. Previously, filtered queries could return fewer results than `topK` if the nearest neighbors didn't match the filter. This matters for per-spec filtering, which is listed as a future roadmap item.
- **Half-precision vectors** (`halfvec`): Reduces storage by 50% with minimal quality loss. At 1536 dimensions, full `vector` uses 6KB per row; `halfvec` uses 3KB. For a corpus of 24 specs at ~500 chunks each, this is ~12,000 rows — the storage saving is modest but index build time improves.
- **HNSW default parameters** (m=16, ef_construction=64, ef_search=40) are appropriate starting points. For this corpus size (10K-50K chunks maximum), the defaults are fine. Only raise `ef_search` if recall tests show misses on known-relevant chunks.
- **Cosine distance** (`<=>` with `vector_cosine_ops`) is the correct operator for OpenAI embeddings. The schema already uses this. No change needed.
- **IVFFlat is deprecated in favor of HNSW** for Supabase deployments. If the schema still has an IVFFlat index anywhere, replace it.

**Confidence:** HIGH for HNSW being the right choice (official Supabase docs); MEDIUM for iterative index scans improving future filtered queries (pgvector README, feature added in 0.8.0, but Supabase's hosted version may lag the upstream release).

---

## Recommendations

### Immediate (before first real deployment)

**R1. Upgrade @modelcontextprotocol/sdk from 1.12.1 to 1.29.0**
This is the highest-priority change. Steps:
1. `npm install @modelcontextprotocol/sdk@^1.29.0`
2. Search all source files for `.reject(` calls in request handlers and rename to `.decline(`.
3. Verify `StreamableHTTPServerTransport` constructor signature is unchanged (it is — no breaking changes to this class specifically).
4. Run the test suite; fix any TypeScript errors from the loose/passthrough type removal (v1.25.0).
5. The DNS rebinding protections added in v1.13.3 may require the server to validate the `Origin` header — check if the SDK handles this automatically or if Express middleware is needed.

**R2. Add SSE keep-alive heartbeat for Railway's 60-second proxy timeout**
The GET-based SSE endpoint needs periodic comments to keep connections alive:
```
res.write(': keepalive\n\n');
```
Send every 30 seconds on idle GET connections. Without this, Railway will silently drop idle SSE streams, and MCP clients will reconnect unnecessarily or appear hung.

**R3. Verify the v1.26.0 security fix applies correctly to the session Map pattern**
The existing `Map<string, StreamableHTTPServerTransport>` pattern was identified as vulnerable to cross-client data leakage before v1.26.0's fix. After upgrading to 1.29.0, verify the session management code in `src/server/index.ts` follows the SDK's updated pattern for transport instance reuse.

### Before expanding to full 24-spec corpus

**R4. Upgrade pdfjs-dist from 4.10.38 to 5.6.205 (but not before validation)**
Upgrading pdfjs-dist is not urgent — 4.10.38 works for PDF text extraction. Do this upgrade as a separate task after end-to-end validation passes on the existing version. When upgrading:
- Pass a `wasmUrl` option or explicitly disable the OpenJPEG decoder for Node.js server-side use.
- Check `src/ingest/pdf.ts` error catch blocks for `MissingPDFException` / `UnexpectedResponseException` class names — these were consolidated in v5.0.
- Verify `transform[3]` (or `height`) from `getTextContent()` items still gives correct font size values.

**R5. Consider HNSW `ef_search` tuning once the full corpus is ingested**
Default `ef_search=40` is fine for validation. After ingesting all 24 specs, run a recall test: for 20-30 known query/answer pairs, check whether the top-5 results contain the expected chunk. If recall is below 90%, raise `ef_search` to 80 or 120.

### Watch (no action now)

**R6. Monitor @modelcontextprotocol/sdk 2.0.0-alpha progress**
The 2.0.0-alpha introduces breaking changes: unknown tool calls return JSON-RPC protocol errors instead of `CallToolResult` with `isError: true`, and `reject` → `decline` (already fixed in 1.14.0). The alpha is not production-ready as of April 2026. Revisit when 2.0.0 stable is released.

**R7. Consider `halfvec` for the embedding column if corpus grows beyond 100K chunks**
At current corpus size (24 specs, ~500 chunks each = ~12K rows), `vector(1536)` is fine. If the corpus grows to hundreds of specs, `halfvec(1536)` halves storage and index size with minimal quality impact.

---

## Confidence Levels

| Area | Confidence | Basis |
|------|------------|-------|
| MCP SDK version drift (1.12.1 → 1.29.0) | HIGH | npm registry `latest` tag + GitHub release notes verified |
| MCP SDK breaking changes in 1.12 → 1.29 range | HIGH | GitHub release pages checked for each minor version |
| pdfjs-dist current version (5.6.205) | HIGH | npm registry `latest` tag confirmed |
| pdfjs-dist v5.0 API-major changes | MEDIUM | GitHub release notes for v5.0.375 verified; impact on `legacy/` Node.js path not explicitly documented |
| Railway 60-second keep-alive timeout | HIGH | Railway specs-and-limits documentation confirmed |
| Railway SSE behavior under 60s idle | MEDIUM | Proxy timeout applies uniformly; SSE-specific docs not found |
| OpenAI text-embedding-3-small still current | HIGH | No newer embedding model series released as of April 2026 |
| text-embedding-3-small cost/quality recommendation | MEDIUM | Based on known MTEB benchmark positioning; live leaderboard not accessible |
| pgvector HNSW as correct index type | HIGH | Official Supabase docs; pgvector README |
| pgvector 0.8.2 iterative scan feature | MEDIUM | pgvector README verified; Supabase hosted version lag unknown |

---

## Sources

- npm registry: `registry.npmjs.org/@modelcontextprotocol/sdk` — dist-tags.latest = 1.29.0
- npm registry: `registry.npmjs.org/pdfjs-dist` — dist-tags.latest = 5.6.205
- GitHub: `github.com/modelcontextprotocol/typescript-sdk/releases` (pages 2-6)
- GitHub: `github.com/mozilla/pdf.js/releases` (pages 1-4)
- GitHub: `github.com/pgvector/pgvector/blob/master/README.md`
- Railway: `docs.railway.com/networking/public-networking/specs-and-limits`
- MCP Specification: `modelcontextprotocol.io/specification/2025-03-26/basic/transports`
- Supabase: `supabase.com/docs/guides/ai/vector-indexes`
- Supabase: `supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes`
