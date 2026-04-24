# 3gpp-mcp

MCP server for verbatim 3GPP specification lookup. Given a natural-language question or exact spec citation, returns the verbatim clause from the authoritative spec with spec ID, release, section number, and page — ready to paste into a dispute email.

## Getting Started

**Prerequisites:** A Bearer token from your team admin (ping @jan on Slack).

### 1. Add to Claude Code / Kiro

Add to `~/.claude/settings.json`:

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

### 2. Restart Claude Code or Kiro

### 3. Ask your first question

> "What does 3GPP say about S-GW behavior when it receives a Delete Session Request with a missing TEID?"

That's it. Under 2 minutes from token to first result.

## Example

Ask Claude Code:

> "What does 3GPP say about S-GW behavior when it receives a Delete Session Request with a missing TEID?"

Claude returns:

> **TS29274 §7.2.3 (Rel-19.4.0)**
> "If the Serving GW receives a Delete Session Request without a valid TEID-C,
> the Serving GW shall respond with Cause value #64 'Unknown EPS Bearer Context'..."
> (page 42)

The `citation` field (`TS29274 §7.2.3 (Rel-19.4.0)`) is formatted for direct use in emails and reports.

## Tools

### `find_spec_clause(query, top_k?)`

Search for verbatim spec text. Returns exact text with full provenance — never paraphrased.

```
query   Natural-language question or exact citation (e.g. "TS 29.274 section 7.2.3")
top_k   Number of results (default 3, max 20)
```

Response fields: `verbatim_text`, `citation`, `spec_id`, `release`, `section_number`, `section_title`, `page_start`, `score`.

### `list_specs()`

List all indexed specs with title, release, chunk count, and last ingestion date. Use when `find_spec_clause` returns low-confidence results to check corpus coverage.

## Corpus

See [CORPUS.md](CORPUS.md) for the full list of indexed specifications.

To request a missing spec: open a GitHub issue or ping @jan on Slack.

## Development

### Setup

```bash
cp .env.example .env
# Fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY
npm install
```

### Database

1. Create a Supabase project and enable the `pgvector` extension.
2. Run `supabase/schema.sql` in the SQL editor.

### Ingest specs

```bash
# Validation corpus (3 specs — run first to verify chunking quality)
npm run ingest

# Full corpus (24 specs)
npm run ingest -- --full
```

### Issue an API key

```bash
npm run create-key -- jan
```

### Run tests

```bash
npm test
```

### Start the server locally

```bash
npm run dev
```

## Deployment

Deploy to Railway (Hobby tier, $5/month):

1. Link the GitHub repo to a new Railway project.
2. Set environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`.
3. Railway auto-deploys from `main`.

Use Railway Hobby tier — the free tier's 90-second request timeout is incompatible with Streamable HTTP persistent connections.

## Schema Stability

All changes to `find_spec_clause` and `list_specs` response schemas are additive-only. Existing fields (`verbatim_text`, `spec_id`, `release`, `section_number`, `section_title`, `page_start`, `score`, `citation`) are never renamed or removed without a Slack announcement and a minimum 2-week deprecation window.
