# 3gpp-mcp

## What This Is

A hosted MCP server that lets telecom implementation engineers search 3GPP specifications for verbatim clauses using natural language — directly inside Claude Code or Kiro, with no context-switching. Given a compliance question like "what does 3GPP say about S-GW behavior when it receives a Delete Session Request with a missing TEID?", it returns the exact spec text with spec ID, release, section number, and page, formatted for pasting into a dispute email.

## Core Value

Engineers can retrieve a verbatim, citable 3GPP spec clause from inside their AI coding tool in under 3 seconds — without leaving, without guessing, and without paraphrasing.

## Requirements

### Validated

- ✓ Ingestion pipeline (fetch → parse → chunk → embed → upsert) — validated Phase 1 (170 chunks, 3 specs)
- ✓ `find_spec_clause()` MCP tool with hybrid search (0.7 vector + 0.3 keyword) — validated Phase 1
- ✓ `list_specs()` MCP tool — validated Phase 1
- ✓ Bearer token auth with SHA-256 hashing + revocation — validated Phase 1
- ✓ Query logging with corpus_miss flag + max_score — validated Phase 1
- ✓ Streamable HTTP MCP transport with SSE keep-alive (90s+) — validated Phase 1
- ✓ `create-key.ts` API key provisioning script — validated Phase 1
- ✓ `GET /health` endpoint — validated Phase 1
- ✓ OBS-03 startup probe — validated Phase 1
- ✓ Railway deployment at https://3gpp-mcp-production.up.railway.app — validated Phase 1
- ✓ Release/spec_id filter params on `find_spec_clause` — validated Phase 1
- ✓ Retry logic with exponential backoff in embedChunks/upsertChunks — validated Phase 1

### Active

- [ ] Ingest the full 24+ spec corpus (only 3 validation specs ingested in Phase 1)
- [ ] README with config JSON snippet, example Q&A, and TTHW <2 min
- [ ] CORPUS.md changelog at repo root
- [ ] Get 3+ internal 1NCE engineers configured and sending real queries
- [ ] Run 60 days of query logs to recalibrate corpus_miss threshold and corpus gaps

### Out of Scope

- Sign-up flow / API key management website — product milestone, not v1
- Stripe billing — comes after external validation
- Per-release query filtering in `find_spec_clause` — future roadmap item
- Code audit tool (give server a code file + spec, get compliance gap report) — future
- Change tracking between releases — future
- Automated corpus ingestion on new spec releases — future
- Interactive playground / sandbox — future; Slack DMs sufficient for v1 team

## Context

- Codebase was written based on the approved design doc but has **never been run** — v1 is code-complete but unvalidated. The first priority is end-to-end validation (tests passing, server starting, a real search returning real results).
- Primary use case: compliance disputes with roaming partners (e.g., Emnify). Engineers need a verbatim citation fast, inside the tool they're already in.
- External alternative (3GPP Scout) costs $750/month for 10-15 users. This tool targets <$100/month for 10 users once productized.
- The team already has a curated list of 24 ETSI PDFs covering the specs their product touches (GTPv2-C, GTPv1-C, MAP, Diameter, 5G NAS, etc.).
- Domain registered: 3gpp-mcp.com. Founder intent is internal validation first, then external product.
- Engineers use Claude Code and Kiro as primary dev tools — MCP is natively supported in both.

## Constraints

- **Stack**: TypeScript + Node.js, Express 5, @modelcontextprotocol/sdk, Supabase (pgvector), OpenAI text-embedding-3-small — already chosen and implemented
- **Hosting**: Railway Hobby tier ($5/month minimum) — free tier has 90s request timeout incompatible with Streamable HTTP persistent connections
- **Schema stability**: `find_spec_clause` and `list_specs` response fields are additive-only; existing fields never renamed/removed without 2-week deprecation window + Slack announcement
- **Verbatim constraint**: `find_spec_clause` must ALWAYS return exact spec text, never paraphrased — LLM does synthesis, tool does retrieval
- **OpenAI dependency**: At query time, one OpenAI call embeds the query; if it fails, return structured error + suggest `list_specs()` as fallback

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| TypeScript over Python | Better fit for hosted server, mature MCP SDK, easier Railway deploy | ✓ Validated Phase 1 |
| Hosted from day 1 | Zero-friction adoption (one URL in config), ready for 3gpp-mcp.com without rewrite | ✓ Validated Phase 1 — Railway live |
| Hybrid search (0.7 vector + 0.3 kw) | Spec IDs and protocol names are exact-match queries where keyword dramatically outperforms vector-only | ✓ Validated Phase 1 |
| Supabase pgvector over ChromaDB | Combines vector search with full-text ranking in one hosted service; no extra infra | ✓ Validated Phase 1 |
| Start with 3 validation specs | Validate ingestion quality and search relevance before expanding to full corpus | ✓ Validated Phase 1 — 170 chunks ingested |
| Query logging from day 1 | Detect corpus gaps over time; recalibrate corpus_miss threshold after 60 days of real data | ✓ Validated Phase 1 |
| Section-boundary chunking | 3GPP PDF structure is section-numbered; heading detection by font size is reliable for this corpus | ✓ Validated Phase 1 — note: short specs may yield <50 chunks (TS29272: 38) |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-04-24 after initialization*
