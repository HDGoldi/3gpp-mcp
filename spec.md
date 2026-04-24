# spec.md — 3gpp-mcp

## Problem Statement

3GPP telecommunications specifications are difficult to navigate: 3,000+ specs in DOCX format, no cross-linking, and a search that assumes prior knowledge. Engineers at 1NCE waste significant time finding precise spec citations — especially during compliance disputes with roaming partners (e.g., Emnify).

The goal is an MCP server that, given a natural-language question or exact spec citation, returns the **verbatim clause** from the authoritative spec with spec ID, release, section number, and page — something an engineer can paste directly into a dispute email.

This is a citation retrieval tool, not a chatbot. The LLM calling this tool does synthesis; this tool is a trusted retriever. It must never paraphrase.

---

## Acceptance Criteria (Ralph Loop Done When All Four Are Met)

1. An engineer can ask *"What does 3GPP say about S-GW behavior when it receives a Delete Session Request with a missing TEID?"* and receive a verbatim clause with spec ID, release, section number, and page in **<3 seconds**.
2. Hybrid search returns the correct clause for **both** exact-string queries (e.g., `"TS 29.274 section 7.2.3"`) and natural-language questions.
3. **100% of tool calls** are captured in `query_logs`, including `corpus_miss` flags.
4. **At least 3 engineers** have the tool configured in their Claude Code or Kiro setup within 2 weeks of the first working deployment.

---

## Requirements

### Functional

- **`find_spec_clause(query, top_k?)`** — hybrid vector + keyword search returning verbatim spec text with full provenance.
- **`list_specs()`** — list all indexed specs with title, release, chunk count, and last ingested timestamp.
- **Ingestion pipeline** — fetch PDFs from ETSI, chunk by section boundary, embed, upsert to Supabase.
- **Query logging** — every tool call logged with query text, results, corpus_miss flag, and api_key_id.
- **Per-user Bearer token auth** — SHA-256 hashed tokens, revocable without fleet config changes.
- **`scripts/create-key.ts`** — CLI helper to issue API keys.

### Non-Functional

- Response time: <3 seconds end-to-end for `find_spec_clause`.
- Hosted: single URL in MCP config, zero local setup for engineers.
- Additive-only schema: existing response fields never renamed or removed without 2-week deprecation notice.
- Re-ingestion is idempotent: upsert on `(spec_id, release, section_number)`.

---

## Architecture

```
ETSI PDFs (public HTTPS)
    ↓
Ingestion pipeline  (npm run ingest)
    ↓
Supabase (pgvector + full-text)
    ↓
MCP Server (TypeScript, Streamable HTTP)
    ↓
Claude Code / Kiro  ←  engineer
```

---

## Technology Stack

| Concern | Choice | Notes |
|---|---|---|
| Language | TypeScript | Node 22 LTS |
| MCP SDK | `@modelcontextprotocol/sdk` | Verify `StreamableHTTPServerTransport` export before writing imports: `npm info @modelcontextprotocol/sdk exports` |
| PDF parsing | `pdfjs-dist` (legacy build) + `canvas` | Preserves font-size/position metadata required for heading detection. `GlobalWorkerOptions.workerSrc = ""` to disable web worker in Node.js |
| Embeddings | OpenAI `text-embedding-3-small` (1536 dims) | One call per query at runtime; corpus pre-computed at ingest |
| Vector store | Supabase pgvector | HNSW index |
| Full-text search | Supabase `tsvector` + `ts_rank_cd` | GIN index |
| Test framework | Vitest | `npm run test` → `vitest run` |
| Hosting | Railway Hobby tier ($5/month) | Free tier has 90s timeout — incompatible with Streamable HTTP |
| Transport | Streamable HTTP (MCP spec 2025-03-26) | |

---

## Project Structure

```
3gpp-mcp/
├── src/
│   ├── ingest/
│   │   ├── pipeline.ts          # fetch → chunk → embed → upsert
│   │   ├── pipeline.test.ts
│   │   └── corpus.ts            # spec list with ETSI URLs
│   └── server/
│       ├── index.ts             # MCP server entry point
│       ├── auth.ts              # Bearer token validation
│       ├── auth.test.ts
│       └── tools/
│           ├── findSpecClause.ts
│           ├── findSpecClause.test.ts
│           └── listSpecs.ts
├── scripts/
│   └── create-key.ts            # API key issuance CLI
├── test/
│   └── fixtures/
│       └── TS29274.pdf          # real PDF fixture for heading-detection test
├── CORPUS.md
├── README.md
├── package.json
├── tsconfig.json
└── .env.example
```

---

## Database Schema (Supabase)

### `spec_chunks`

```sql
CREATE TABLE spec_chunks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id        text NOT NULL,          -- e.g. "TS29274"
  release        text NOT NULL,          -- e.g. "19.4.0"
  section_number text NOT NULL,          -- e.g. "7.2.3"
  section_title  text,
  page_start     int,
  verbatim_text  text NOT NULL,
  embedding      vector(1536),
  tsvector       tsvector GENERATED ALWAYS AS (to_tsvector('english', verbatim_text)) STORED,
  updated_at     timestamptz DEFAULT now(),
  UNIQUE (spec_id, release, section_number)
);

CREATE INDEX ON spec_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (ef_construction = 128, m = 16);

CREATE INDEX ON spec_chunks USING gin (tsvector);
```

### `api_keys`

```sql
CREATE TABLE api_keys (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash    text UNIQUE NOT NULL,   -- SHA-256 of raw Bearer token
  user_label  text NOT NULL,          -- e.g. "jan"
  created_at  timestamptz DEFAULT now(),
  revoked_at  timestamptz             -- NULL = active
);
```

### `query_logs`

```sql
CREATE TABLE query_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ts           timestamptz DEFAULT now(),
  query_text   text NOT NULL,
  results      jsonb,                 -- top-k results returned
  corpus_miss  boolean NOT NULL,      -- true if top vector cosine < 0.75
  api_key_id   uuid REFERENCES api_keys(id)
);
```

---

## Ingestion Pipeline

### Spec ID Normalization

Canonical form: strip all spaces and dots, uppercase TS prefix.

| Input | Output |
|---|---|
| `"TS 29.274"` | `"TS29274"` |
| `"29.274"` | `"TS29274"` |
| `"ts29274"` | `"TS29274"` |

Apply at **both** ingest time and query time in `find_spec_clause()` before any DB lookup.

### Section-Boundary Chunking

A new chunk starts when `pdfjs-dist` yields a line whose font size exceeds the body font size **and** matches `/^\d+(\.\d+)*\s+[A-Z]/` (numbered 3GPP heading pattern).

- Chunks < 50 tokens: discard or merge into the preceding chunk (false-positive heading splits, typically table cell fragments).
- Sections > 2000 tokens: split at the deepest available subsection heading.
- No subsection available: split at 1500 tokens with 150-token overlap.

### Embedding Batching

- Batch size: 100 chunks per OpenAI API call.
- Inter-batch delay: 100ms.
- Rationale: 30 specs × ~800 chunks = ~24,000 chunks. Sequential calls ≈ 30 min + rate-limit failures. Batched: ~240 calls, ~3 min.

### Fetch Retry

On fetch failure: retry 3× with exponential backoff, log to stderr, skip spec on 3rd failure.

### Progress Output Format

```
[N/TOTAL] {spec_id} Rel-{release}: fetched ({size}MB) → {chunks} chunks → embedded ({batches} batches) → upserted • done ({seconds}s)
[N/TOTAL] {spec_id} Rel-{release}: fetch failed (attempt K/3, retrying...)
[N/TOTAL] {spec_id} Rel-{release}: fetch failed (attempt 3/3) — SKIPPED
```

Final summary line:
```
Done: {success}/{total} specs ingested. {skipped} skipped ({spec_ids} — fetch failed). Total: {chunk_count} chunks.
```

---

## MCP Tools

### Tool 1: `find_spec_clause`

**MCP description:**
> "Search 3GPP specifications for verbatim clauses matching a natural-language question or exact spec citation (e.g. 'TS 29.274 section 7.2.3'). Use for any question about protocol behavior, compliance requirements, or spec text. Returns exact verbatim text with spec ID, release, section number, page, and a pre-formatted citation string ready to paste into emails or reports."

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `query` | string | required | "Natural-language question about 3GPP protocol behavior, or an exact spec citation like 'TS 29.274 section 7.2.3'. Include the protocol name and action (e.g., 'GTPv2-C S-GW Delete Session Request handling')." |
| `top_k` | number | 3 | "Number of results to return. Default 3. Increase to 5-10 when you want broader coverage of a topic across multiple sections." |

**Success response:**

```typescript
{
  verbatim_text: string,    // exact text from the specification, never paraphrased
  citation: string,         // e.g. "TS29274 §7.2.3 (Rel-19.4.0)"
  spec_id: string,
  release: string,
  section_number: string,
  section_title: string,
  page_start: number,
  score: number
}[]
```

**Hybrid scoring:**

```
final_score = 0.7 × vector_score + 0.3 × kw_score
```

- Both scores normalized to [0,1] via min-max over the candidate set.
- Keyword score: `ts_rank_cd(tsvector, query, 32)` — cover-density ranking with document-length normalization (flag 32). Do NOT use bare `ts_rank`.
- Division-by-zero guard: if `max_kw == min_kw` (including all-zero), set `kw_score = 0` for all rows (fall back to pure vector). Same guard for vector scores.

**Terse-query guard:**

If `query.trim().split(/\s+/).length < 5` OR `query.length < 30`, prepend to response:
```json
{ "_warn": "Query is short — include protocol name and action context for better results. Example: 'GTPv2-C S-GW Delete Session Request missing TEID handling' rather than 'missing TEID'." }
```
Still execute the search — do not block it.

**Corpus miss:**

When top vector cosine < 0.75, set `corpus_miss = true` in `query_logs` and append to response:
```json
{
  "_debug": {
    "corpus_miss": true,
    "max_score": 0.62,
    "suggestion": "Results are low-confidence. Try list_specs() to check corpus coverage, then rephrase the query or request corpus expansion."
  }
}
```

**Error responses:**

| Code | Message |
|---|---|
| `EMBEDDING_FAILURE` | "OpenAI embedding service unavailable. Your query was not processed. Try again in 30 seconds. You can use list_specs() to browse available specs manually while waiting." |
| `NO_RESULTS` | "No matching clauses found for your query. The corpus may not cover this topic yet. Run list_specs() to see what's indexed, or check CORPUS.md to request a spec addition." |
| `DB_ERROR` | "Database query failed (transient error). Your query was not completed. Try again. If this error repeats, contact @jan on Slack." |

---

### Tool 2: `list_specs`

**MCP description:**
> "List all 3GPP specifications currently indexed in the corpus. Use to check corpus coverage before a specific query, or when find_spec_clause returns low-confidence results. Shows spec ID, title, release version, chunk count, and when each spec was last ingested."

**Response:**

```typescript
{
  spec_id: string,
  title: string,
  release: string,
  chunk_count: number,
  last_ingested_at: string   // ISO 8601
}[]
```

**Query (CTE):**

```sql
WITH spec_titles AS (
  SELECT DISTINCT ON (spec_id, release)
    spec_id, release, section_title AS title
  FROM spec_chunks
  ORDER BY spec_id, release,
    (section_number = '1') DESC,
    section_number ASC
),
spec_counts AS (
  SELECT spec_id, release,
         COUNT(*) AS chunk_count, MAX(updated_at) AS last_ingested_at
  FROM spec_chunks GROUP BY spec_id, release
)
SELECT t.spec_id, t.title, t.release, c.chunk_count, c.last_ingested_at
FROM spec_titles t JOIN spec_counts c USING (spec_id, release)
```

---

## Authentication

- Token format: `3gpp_sk_` + 32 random hex chars (e.g. `3gpp_sk_a1b2c3...`).
- Server hashes incoming token with SHA-256 (constant-time) and looks up in `api_keys` where `revoked_at IS NULL`.
- Revoke by setting `revoked_at` — no fleet config update needed.

### `scripts/create-key.ts` output format

```
╔══════════════════════════════════════════════════════════════╗
║  3gpp-mcp API Key Created                                    ║
║  User: {user_label}                                          ║
║  Key (copy now — not stored, will not be shown again):       ║
║                                                              ║
║  3gpp_sk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx    ║
║                                                              ║
║  Add to ~/.claude/settings.json:                             ║
║  "Authorization": "Bearer 3gpp_sk_xxxx..."                  ║
╠══════════════════════════════════════════════════════════════╣
║  SHA-256 stored: {hash_prefix}...                            ║
║  Row ID: {uuid}                                              ║
╚══════════════════════════════════════════════════════════════╝
```

---

## Corpus

### Initial Corpus (24 specs)

Validation starts with 3 specs (TS29274, TS29060, TS29272). Full corpus ingested once validation passes.

| Spec ID | Title | Release | ETSI PDF URL |
|---|---|---|---|
| TS29002 | MAP Specification SGSN-VLR-HLR | 18.0.0 | https://www.etsi.org/deliver/etsi_ts/129000_129099/129002/18.00.00_60/ts_129002v180000p.pdf |
| TS23007 | Restoration procedures | 19.2.0 | https://www.etsi.org/deliver/etsi_ts/123000_123099/123007/19.02.00_60/ts_123007v190200p.pdf |
| TS22278 | Service requirements for the Evolved Packet System | 17.2.0 | https://www.etsi.org/deliver/etsi_ts/122200_122299/122278/17.02.00_60/ts_122278v170200p.pdf |
| TS29061 | Interworking between PLMN and PDN | 19.0.0 | https://www.etsi.org/deliver/etsi_ts/129000_129099/129061/19.00.00_60/ts_129061v190000p.pdf |
| TS29274 | GTPv2-C | 19.4.0 | https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf |
| TS23012 | Location management procedures | 17.0.0 | https://www.etsi.org/deliver/etsi_ts/123000_123099/123012/17.00.00_60/ts_123012v170000p.pdf |
| TS23203 | Policy and charging control architecture | 17.2.0 | https://www.etsi.org/deliver/etsi_ts/123200_123299/123203/17.02.00_60/ts_123203v170200p.pdf |
| TS23273 | 5GS Location Services | 17.8.0 | https://www.etsi.org/deliver/etsi_ts/123200_123299/123273/17.08.00_60/ts_123273v170800p.pdf |
| TS23401 | Enhancements for E-UTRAN | 18.6.0 | https://www.etsi.org/deliver/etsi_ts/123400_123499/123401/18.06.00_60/ts_123401v180600p.pdf |
| TS23402 | Enhancements for non-3GPP | 17.0.0 | https://www.etsi.org/deliver/etsi_ts/123400_123499/123402/17.00.00_60/ts_123402v170000p.pdf |
| TS23501 | 5G System architecture | 17.11.0 | https://www.etsi.org/deliver/etsi_ts/123500_123599/123501/17.11.00_60/ts_123501v171100p.pdf |
| TS23502 | Procedures for 5G | 17.11.0 | https://www.etsi.org/deliver/etsi_ts/123500_123599/123502/17.11.00_60/ts_123502v171100p.pdf |
| TS29212 | Policy and Charging Control (PCC); Reference points | 17.3.0 | https://www.etsi.org/deliver/etsi_ts/129200_129299/129212/17.03.00_60/ts_129212v170300p.pdf |
| TS29272 | MME-HLR S6a Diameter Interface | 17.5.0 | https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/17.05.00_60/ts_129272v170500p.pdf |
| TS23682 | Architecture enhancements for communications with packet data networks | 17.3.0 | https://www.etsi.org/deliver/etsi_ts/123600_123699/123682/17.03.00_60/ts_123682v170300p.pdf |
| TS24301 | ESM and EMM procedures | 10.2.0 | https://www.etsi.org/deliver/etsi_ts/124300_124399/124301/10.02.00_60/ts_124301v100200p.pdf |
| TS29060 | GTPv1-C | 17.4.0 | https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/17.04.00_60/ts_129060v170400p.pdf |
| TS29338 | SMS over Diameter | 16.1.0 | https://www.etsi.org/deliver/etsi_ts/129300_129399/129338/16.01.00_60/ts_129338v160100p.pdf |
| TS23060 | GPRS Service description | 18.0.0 | https://www.etsi.org/deliver/etsi_ts/123000_123099/123060/18.00.00_60/ts_123060v180000p.pdf |
| TS23107 | UMTS/LTE Quality of Service concept and architecture | 18.0.0 | https://www.etsi.org/deliver/etsi_ts/123100_123199/123107/18.00.00_60/ts_123107v180000p.pdf |
| TS23221 | Architectural Requirements | 18.0.0 | https://www.etsi.org/deliver/etsi_ts/123200_123299/123221/18.00.00_60/ts_123221v180000p.pdf |
| TS23401v2 | Enhancements for E-UTRAN (v18.5) | 18.5.0 | https://www.etsi.org/deliver/etsi_ts/123400_123499/123401/18.05.00_60/ts_123401v180500p.pdf |
| TS24008 | Mobile radio interface Layer 3; Core network protocols | 18.7.0 | https://www.etsi.org/deliver/etsi_ts/124000_124099/124008/18.07.00_60/ts_124008v180700p.pdf |
| TS29281 | GTP-U v1 | 18.3.0 | https://www.etsi.org/deliver/etsi_ts/129200_129299/129281/18.03.00_60/ts_129281v180300p.pdf |

> **Note on TS23401 duplicates:** Two versions of TS23401 are in the corpus (18.5.0 and 18.6.0). Both are indexed with their respective release values. The `spec_id` for 18.5.0 should be stored as `TS23401` with `release = "18.5.0"` and 18.6.0 as `TS23401` with `release = "18.6.0"` — the unique constraint is on `(spec_id, release, section_number)`, so both coexist.

---

## Test Plan

### Framework

Vitest. `npm run test` → `vitest run`.

### Unit Tests (mock Supabase + OpenAI)

**`src/ingest/pipeline.test.ts`**

| Test | Assertion |
|---|---|
| `normalizeSpecId("TS 29.274")` | `"TS29274"` |
| `normalizeSpecId("29.274")` | `"TS29274"` |
| `normalizeSpecId("ts29274")` | `"TS29274"` |
| `normalizeSpecId("TS29274")` | `"TS29274"` (no-op) |
| `chunkBySection()` happy path | Returns array of chunks with correct fields |
| `chunkBySection()` chunk < 50 tokens | Chunk discarded or merged into preceding |
| `chunkBySection()` section > 2000 tokens with subsection | Split at subsection heading |
| `chunkBySection()` section > 2000 tokens, no subsection | Split at 1500t with 150t overlap |
| **Real-PDF fixture test (critical)** | Download TS29274 from ETSI, commit as `test/fixtures/TS29274.pdf`. Assert `chunkBySection()` extracts section 7.2.3 with correct `section_number`, non-empty `verbatim_text`, and `page_start > 0`. Validates font-size heuristic on a real 3GPP PDF. |
| `fetchPdf()` retry | 3× retry with exponential backoff; skip on 3rd failure |
| `upsertChunks()` idempotency | Same `(spec_id, release, section_number)` twice → single row |

**`src/server/tools/findSpecClause.test.ts`**

| Test | Assertion |
|---|---|
| `embedQuery()` success | Returns 1536-dim vector |
| `embedQuery()` OpenAI failure | Throws `EMBEDDING_FAILURE` |
| `hybridFuse()` scoring | `final_score = 0.7 × vector + 0.3 × kw` numerically |
| `hybridFuse()` all kw scores = 0 | `kw_score = 0` for all rows, no division-by-zero |
| `hybridFuse()` all vector scores identical | `vector_score = 0` for all rows, no division-by-zero |
| `logQuery()` corpus_miss | `corpus_miss = true` when top vector cosine < 0.75 |

**`src/server/auth.test.ts`**

| Test | Assertion |
|---|---|
| Valid active token | Passes auth |
| Valid token with `revoked_at` set | 401 |
| Unknown token | 401 |
| Missing Authorization header | 401 |

### Integration Tests (local pg container or Supabase test project)

| Test | Assertion |
|---|---|
| `list_specs()` CTE — spec with `section_number = '1'` | Returns correct title |
| `list_specs()` CTE — spec without `section_number = '1'` | Returns first section as fallback |
| `list_specs()` CTE — chunk_count | Reflects actual chunk count, not 1 |
| `ts_rank_cd` scoring | Short exact-match section outranks long off-topic section |

### E2E Acceptance Test (manual for v1)

1. Reconstruct the Emnify dispute question → type into Claude Desktop with MCP configured → verify verbatim clause with spec/section/page returned.
2. `create-key.ts` → key printed → key authenticates → key revoked → 401.

---

## Infrastructure Setup

### Supabase (net-new project)

1. Create a new Supabase project (region: closest to Railway deployment).
2. Enable the `pgvector` extension.
3. Run the schema SQL above.
4. Store `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as environment variables.

### Railway (existing account, new project)

1. Create a new Railway project linked to the `3gpp-mcp` GitHub repo.
2. Set auto-deploy from `main`.
3. Use Railway Hobby tier ($5/month minimum) — free tier has 90s request timeout, incompatible with Streamable HTTP persistent connections.
4. Set environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`.

### Environment Variables

```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
OPENAI_API_KEY=
PORT=3000                    # Railway sets this automatically
```

---

## Engineer Configuration

Once deployed, engineers add to `~/.claude/settings.json`:

```json
{
  "mcpServers": {
    "3gpp": {
      "url": "https://mcp.3gpp-mcp.com",
      "headers": {
        "Authorization": "Bearer 3gpp_sk_xxxx..."
      }
    }
  }
}
```

TTHW target: <2 minutes from token to first result.

---

## Schema Stability Policy

All changes to `find_spec_clause` and `list_specs` response schemas are **additive-only**. Existing fields (`verbatim_text`, `spec_id`, `release`, `section_number`, `section_title`, `page_start`, `score`, `citation`) are never renamed or removed without a Slack announcement to all users and a minimum 2-week deprecation window. New fields may be added at any time.

---

## DX Deliverables

- **README.md**: Getting-started section with config JSON snippet + example Q&A showing the Emnify S-GW question and a real response including the `citation` field.
- **CORPUS.md**: Table of all indexed specs with spec ID, title, release, and indexed date. Updated every time `npm run ingest` runs for new specs. Includes instructions for requesting a missing spec.

---

## Query Log Review Cadence

- Review `query_logs` every 2 weeks: total queries, corpus_miss rate, most common missed queries.
- If corpus_miss rate > 10% over a 2-week window, prioritize adding missing specs before next ingest.
- After 60 days, recalibrate the corpus_miss threshold (currently 0.75) based on real data.

---

## Out of Scope for v1

- Sign-up flow, API key management website, Stripe billing.
- Per-release query filtering in `find_spec_clause`.
- Code audit tool (give MCP server a code file + spec → compliance gap report).
- Change tracking between releases.
- Scheduled/automated ingestion on new spec releases.
- Interactive playground or sandbox.
