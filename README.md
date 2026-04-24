# 3gpp-mcp

Precision 3GPP spec lookup via MCP. Ask a natural-language question about telecom protocol behavior and get back the **verbatim clause** from the authoritative spec — with spec number, release, section, page, and a copy-paste citation.

Built for telecom engineers at [1NCE](https://1nce.com) who need exact spec citations during compliance disputes with roaming partners. Replaces manual ETSI portal browsing and eliminates hallucinated citations from general-purpose LLMs.

## Example

Ask Claude Code:

> "What does 3GPP say about S-GW behavior when it receives a Delete Session Request with a missing TEID?"

Response:

> **TS29274 §7.2.3 (Rel-19.4.0)**
> "If the Serving GW receives a Delete Session Request without a valid TEID-C, the Serving GW shall respond with Cause value #64 'Unknown EPS Bearer Context'..."
> *(page 42)*

The `citation` field (`TS29274 §7.2.3 (Rel-19.4.0)`) is pre-formatted — paste it directly into dispute emails or reports.

## Getting Started

**Time to first result: ~90 seconds** (once you have a Bearer token).

### 1. Get a Bearer token

DM **@jan** on Slack. You'll receive a key like `3gpp_sk_a1b2c3d4...`.

### 2. Configure your MCP client

Add to `~/.claude/settings.json` (Claude Code) or your Kiro MCP config:

```json
{
  "mcpServers": {
    "3gpp": {
      "url": "https://mcp.3gpp-mcp.com",
      "headers": { "Authorization": "Bearer 3gpp_sk_your_key_here" }
    }
  }
}
```

### 3. Restart and ask

Restart Claude Code / Kiro. Ask any question about 3GPP protocol behavior — the MCP tools are invoked automatically.

## Tools

### `find_spec_clause`

Search 3GPP specifications for verbatim clauses matching a natural-language question or exact spec citation.

| Parameter | Type   | Required | Default | Description |
|-----------|--------|----------|---------|-------------|
| `query`   | string | yes      | —       | Natural-language question or exact citation (e.g. `"TS 29.274 section 7.2.3"`) |
| `top_k`   | number | no       | 3       | Number of results. Increase to 5–10 for broader coverage. |

**Response fields:**

| Field            | Description |
|------------------|-------------|
| `verbatim_text`  | Exact text from the specification — never paraphrased |
| `citation`       | Pre-formatted: `"TS29274 §7.2.3 (Rel-19.4.0)"` — copy-paste ready |
| `spec_id`        | Canonical spec ID (e.g. `TS29274`) |
| `release`        | Release version (e.g. `19.4.0`) |
| `section_number` | Section number (e.g. `7.2.3`) |
| `section_title`  | Section heading text |
| `page_start`     | Page number where the section starts |
| `score`          | Hybrid relevance score (0–1) |

**Annotations:**

- **`_warn`** — Appears when the query is short (< 5 words or < 30 chars). The search still runs; the warning suggests adding protocol name and action context.
- **`_debug.corpus_miss`** — Appears when the best match has low confidence (vector cosine < 0.75). Suggests checking `list_specs()` for corpus coverage.

**Error codes:**

| Code | Message | What to do |
|------|---------|------------|
| `EMBEDDING_FAILURE` | OpenAI embedding service unavailable | Wait 30s and retry. Use `list_specs()` to browse manually. |
| `NO_RESULTS` | No matching clauses found | Check `list_specs()` for corpus coverage. Request a spec addition via GitHub issue. |
| `DB_ERROR` | Database query failed (transient) | Retry. If persistent, contact @jan on Slack. |

### `list_specs`

List all 3GPP specifications currently indexed in the corpus.

No parameters. Returns an array of:

| Field              | Description |
|--------------------|-------------|
| `spec_id`          | Canonical spec ID |
| `title`            | Spec title (from section 1, or first section as fallback) |
| `release`          | Release version |
| `chunk_count`      | Number of indexed sections |
| `last_ingested_at` | Timestamp of last ingestion |

## Architecture

```
ETSI PDFs (public URLs)
    │
    ▼
┌─────────────────────────────────────────────────┐
│  Ingestion Pipeline  (npm run ingest)           │
│  pdfjs-dist → section chunking → OpenAI embed  │
│  → Supabase upsert                             │
└─────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────┐
│  Supabase (PostgreSQL + pgvector)               │
│  spec_chunks: verbatim text + embeddings        │
│  api_keys: SHA-256 hashed Bearer tokens         │
│  query_logs: every tool call + corpus_miss flag │
└─────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────┐
│  MCP Server  (npm start)                        │
│  Express + StreamableHTTPServerTransport        │
│  Bearer auth → hybrid search → JSON response    │
└─────────────────────────────────────────────────┘
    │
    ▼
  Claude Code / Kiro (MCP client)
```

### Hybrid Search

Queries use a two-stage retrieval:

1. **Vector search** — OpenAI `text-embedding-3-small` (1536 dims) with HNSW index and cosine similarity
2. **Keyword search** — PostgreSQL `ts_rank_cd` with GIN index (BM25-style, length-normalized via flag 32)

Scores are min-max normalized to [0, 1] and fused: **`final_score = 0.7 × vector + 0.3 × keyword`**.

Division-by-zero guards: if all vector scores (or all keyword scores) are identical, that component is set to 0 for all rows.

### Ingestion Pipeline

PDFs are fetched from ETSI's public server and chunked by section boundary:

- **Heading detection:** Font size > body font size AND matches `/^\d+(\.\d+)*\s+[A-Z]/`
- **Chunk guard:** Sections < 50 tokens are discarded (false-positive heading splits)
- **Long section split:** Sections > 2000 tokens are split at the deepest subsection heading. If no subsection exists, split at ~1500 tokens with 150-token overlap.
- **De-duplication:** Duplicate section numbers are detected pre-split and post-split, logged to stderr, first occurrence kept
- **Spec ID normalization:** `"TS 29.274"` → `"TS29274"` at ingest time and query time
- **Embedding:** OpenAI `text-embedding-3-small`, batches of 100, 100ms inter-batch delay
- **Upsert:** Idempotent on `(spec_id, release, section_number)` — re-ingestion is safe
- **Retry:** 3× with exponential backoff (1s, 2s, 4s) on fetch failure; skip spec on 3rd failure

### Authentication

- Token format: `3gpp_sk_` + 64 hex chars (32 random bytes)
- Server stores SHA-256 hash only — raw token is never persisted
- Revocation: set `revoked_at` on the `api_keys` row — no client config update needed
- Per-user `api_key_id` tracked in `query_logs` for analytics

### Query Logging

Every `find_spec_clause` call is logged to `query_logs` with:
- Query text, results (JSON), corpus_miss flag, api_key_id, timestamp
- Fire-and-forget — logging never blocks the response
- Review every 2 weeks: total queries, corpus_miss rate, most common missed queries
- If corpus_miss rate > 10% over a 2-week window, prioritize adding missing specs

## Database Schema

### `spec_chunks`

| Column          | Type                    | Notes |
|-----------------|-------------------------|-------|
| `id`            | uuid (PK)               | Auto-generated |
| `spec_id`       | text                    | Canonical form: `TS29274` |
| `release`       | text                    | e.g. `19.4.0` |
| `section_number`| text                    | e.g. `7.2.3` |
| `section_title` | text                    | Section heading |
| `page_start`    | int                     | PDF page number |
| `verbatim_text` | text                    | Exact spec text |
| `embedding`     | vector(1536)            | OpenAI text-embedding-3-small |
| `tsvector`      | tsvector (generated)    | Full-text search index |
| `updated_at`    | timestamptz             | Last ingestion time |

Unique constraint: `(spec_id, release, section_number)`
Indexes: HNSW on `embedding` (ef_construction=128, m=16), GIN on `tsvector`

### `api_keys`

| Column       | Type        | Notes |
|--------------|-------------|-------|
| `id`         | uuid (PK)   | |
| `key_hash`   | text (unique) | SHA-256 of Bearer token |
| `user_label` | text        | e.g. `"jan"` — for logs, not auth |
| `created_at` | timestamptz | |
| `revoked_at` | timestamptz | null = active; set to revoke |

### `query_logs`

| Column       | Type        | Notes |
|--------------|-------------|-------|
| `id`         | uuid (PK)   | |
| `ts`         | timestamptz | |
| `query_text` | text        | |
| `results`    | jsonb       | Top-k results returned |
| `corpus_miss`| boolean     | true if max vector cosine < 0.75 |
| `api_key_id` | uuid (FK)   | References `api_keys(id)` |

## Corpus

The validation corpus starts with 3 specs:

| Spec ID  | Title                       | Release | ETSI URL |
|----------|-----------------------------|---------|----------|
| TS29274  | GTPv2-C (S-GW procedures)   | 19.4.0  | [PDF](https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf) |
| TS29060  | GTPv1-C                     | 19.2.0  | [PDF](https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/19.02.00_60/ts_129060v190200p.pdf) |
| TS29272  | Diameter/MME (S6a interface) | 19.3.0  | [PDF](https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/19.03.00_60/ts_129272v190300p.pdf) |

See [CORPUS.md](CORPUS.md) for the full changelog.

**To request a missing spec:** [Open a GitHub issue](../../issues/new?template=corpus-request.md) or ping @jan on Slack.

## Environment Variables

| Variable                   | Required | Description |
|----------------------------|----------|-------------|
| `SUPABASE_URL`             | yes      | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY`| yes      | Supabase service role key (not anon key) |
| `OPENAI_API_KEY`           | yes      | OpenAI API key (for `text-embedding-3-small`) |
| `PORT`                     | no       | Server port (default: `3000`) |

## Development

```bash
npm install          # install dependencies
npm run build        # compile TypeScript
npm start            # start the MCP server
npm run ingest       # ingest/re-index specs from ETSI
npm run create-key -- <user_label>   # provision an API key
npm test             # run tests (vitest)
npm run test:watch   # run tests in watch mode
```

### Project Structure

```
src/
├── db/schema.sql                    # Supabase DDL (tables, indexes, RPCs)
├── shared/
│   ├── types.ts                     # All TypeScript interfaces
│   ├── normalize.ts                 # normalizeSpecId()
│   └── config.ts                    # Environment config loader
├── ingest/
│   ├── corpus.ts                    # Spec corpus definition (URLs + releases)
│   ├── pdf.ts                       # PDF fetch (3× retry) + parse (pdfjs-dist)
│   ├── chunker.ts                   # Section-boundary chunking + de-dup
│   ├── embed.ts                     # OpenAI embedding (batched)
│   ├── upsert.ts                    # Supabase upsert
│   └── index.ts                     # Pipeline orchestrator (npm run ingest)
├── server/
│   ├── auth.ts                      # Bearer token validation (SHA-256)
│   ├── tools/
│   │   ├── findSpecClause.ts        # Hybrid search + fusion scoring
│   │   ├── listSpecs.ts             # Corpus inventory
│   │   └── queryLog.ts              # Fire-and-forget query logging
│   └── index.ts                     # Express + MCP transport + auth middleware
└── scripts/
    └── create-key.ts                # API key provisioning
```

### Key Provisioning

```bash
npm run create-key -- jan
```

Outputs:
```
╔══════════════════════════════════════════════════════════════╗
║  3gpp-mcp API Key Created                                    ║
║  User: jan                                                   ║
║  Key (copy now — not stored, will not be shown again):       ║
║                                                              ║
║  3gpp_sk_a1b2c3d4e5f6...                                    ║
║                                                              ║
║  Add to ~/.claude/settings.json:                             ║
║  "Authorization": "Bearer 3gpp_sk_xxxx..."                  ║
╠══════════════════════════════════════════════════════════════╣
║  SHA-256 stored: a1b2c3d4e5f6...                             ║
║  Row ID: <uuid>                                              ║
╚══════════════════════════════════════════════════════════════╝
```

Revoke a key by setting `revoked_at` on its row in `api_keys` — the key immediately stops working, no client config update needed.

### Deployment

Deploy target: **Railway** (Hobby tier, $5/month). Auto-deploys from `main`.

1. Set environment variables in Railway dashboard
2. Build command: `npm run build`
3. Start command: `npm start`
4. The server listens on `PORT` (Railway sets this automatically)

### Schema Stability

All changes to `find_spec_clause` and `list_specs` response schemas are **additive-only**. Existing fields (`verbatim_text`, `spec_id`, `release`, `section_number`, `section_title`, `page_start`, `score`, `citation`) are never renamed or removed without a Slack announcement and a minimum 2-week deprecation window.

## Testing

```bash
npm test
```

40 tests across 7 files covering:

- `normalizeSpecId` — all canonical form conversions
- `chunkBySection` — heading detection, chunk guard, long section split, de-duplication
- `hybridFuse` — score normalization, fusion formula, division-by-zero guards
- `findSpecClause` — error codes, terse-query guard, corpus miss detection, citation format
- `auth` — token hashing, Bearer extraction, validation lifecycle (active/revoked/unknown)
- `queryLog` — insert correctness, fire-and-forget error handling
- `fetchPdf` — success, retry with backoff, exhausted retries
- `embedChunks` — batching, embedding population, error messages

## License

[MIT](LICENSE)
