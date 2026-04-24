# Features Research

**Date:** 2026-04-24
**Domain:** MCP server for 3GPP spec retrieval

---

## Table Stakes

Features engineers expect. Missing these means non-adoption or the tool feels broken on day one.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Verbatim text with section number and spec ID | Primary use case is paste-into-email citation. If text is paraphrased or source is ambiguous, the tool is useless for disputes. | Low — already built | Exists in `find_spec_clause` response: `spec_id`, `release`, `section_number`, `text` |
| Corpus inventory / "what specs are indexed?" | Engineers need to know scope before trusting a result. Without this they can't tell if a miss means "not in corpus" vs "not in spec." | Low — already built | Exists as `list_specs()` |
| Stable, citable output format | Results pasted into emails must be reproducible. If the same query returns different text tomorrow, trust breaks. | Medium | Deterministic re-ranking via `hybridFuse` is good; pinning to specific release version is not yet user-controlled |
| Structured error on corpus miss | Engineers must distinguish "I don't know" from "this spec isn't indexed." Silent empty results cause false confidence. | Low — partially built | `_debug: corpus_miss` flag exists but is internal; not yet surfaced as a first-class user-visible signal |
| Release-scoped queries | A dispute about a 2019 deployment requires the Rel-15 text, not the current Rel-18 wording. Without release filtering, results may cite the wrong generation. | Medium | Currently not exposed as a query parameter; the `release` field in results exists but the user cannot filter by it |
| Spec-scoped queries | Engineers often know they need "what does TS 29.274 say about X," not a cross-corpus search. | Low–Medium | Currently unimplemented; `spec_id` filter not exposed in `find_spec_clause` |
| Meaningful result ranking signal | Engineers need to know how confident the retrieval is. A result with vec_score 0.61 vs 0.92 should be communicated differently. | Low | `final_score` exists in internal response; not yet surfaced to the user |

**Confidence: HIGH** — Derived from the existing codebase gaps, the project brief, and known compliance dispute workflow. These are gaps in the already-built tool, not speculative features.

---

## Differentiators

Features that create competitive advantage vs. 3GPP Scout ($750/month) and general-purpose LLMs.

### 1. Zero-context-switch MCP integration (already present)

3GPP Scout is a separate web app requiring tab-switching. This tool lives inside Claude Code and Kiro where the engineers already work. The compound benefit is the AI can read the spec result and synthesize with the engineer's existing code or email draft without manual copy-paste.

**Confidence: HIGH** — Confirmed from 3GPP Scout's own site (login-walled web app) vs. this tool's native MCP transport.

### 2. Release-pinning with dispute-mode output

When a dispute requires citing a specific generation (e.g., "what did Rel-15 say at time of deployment"), no current tool makes this frictionless. A `release` filter parameter on `find_spec_clause` combined with a result that includes the spec version date would let an engineer say "per TS 29.274 Release 15, Section 5.3.2, effective 2019-06-28."

**Confidence: MEDIUM** — This is a gap inferred from the primary use case (compliance disputes); not validated by direct user interviews.

### 3. Corpus-miss feedback loop (partially built, needs exposure)

The `corpus_miss` flag and `query_logs` table already exist. Surfacing miss frequency to the operator (e.g., a weekly digest of queries that hit corpus_miss) creates a self-improving corpus. 3GPP Scout covers the full 3GPP corpus but costs 7.5x more; this tool can narrow the gap incrementally by showing the operator exactly what to add.

**Confidence: HIGH** — The infrastructure is built; only the feedback exposure is missing.

### 4. Section-navigation tool: `get_spec_section(spec_id, release, section_number)`

3GPP specs are heavily self-referencing. A section on S-GW behavior might say "see clause 7.2.1 for error handling." The engineer then has to issue another query. A direct `get_spec_section` tool that fetches verbatim text by exact section address (no embedding needed — pure metadata lookup) eliminates this loop. This is fast and cheap: it is a direct DB lookup on `(spec_id, release, section_number)`.

3GPP Scout offers "direct hyperlinks to exact specification sections" — this is the equivalent for an MCP context.

**Confidence: HIGH** — The `spec_chunks` table already stores section_number as a primary key component; this tool requires no new ingestion.

### 5. Cross-spec reference resolution: `find_referenced_specs(spec_id, section_number)`

3GPP specs contain normative reference sections (typically Section 2) listing every upstream spec they depend on. A query about GTPv2-C error handling will land in TS 29.274, which normatively references TS 23.007, TS 36.413, etc. Currently the engineer has to manually identify what spec to search next. A tool that returns the normative references for a given spec section enables multi-hop navigation without manual lookups.

Implementation: parse normative reference sections at ingest time and store in a `spec_references` table. Query via a new MCP tool.

**Confidence: MEDIUM** — Normative reference sections are structurally consistent in 3GPP specs (always Section 2, titled "References"). Parsing them is feasible. But this requires ingest pipeline changes and has not been validated.

### 6. Cost transparency / price point

3GPP Scout: $750/month for 10-15 users (from the project brief). This tool: target < $100/month for 10 users. At 1NCE's scale (3-5 users, few times/week), the total Supabase + Railway + OpenAI cost is likely $15-30/month. The price differential is a legitimate differentiator for internal tooling teams at IoT operators, MVNOs, and smaller carriers who can't justify $750/month for occasional use.

**Confidence: MEDIUM** — Cost estimate is inference from known Railway Hobby ($5/month) + Supabase free tier + OpenAI embedding costs (~$0.02 per 1M tokens); actual production cost needs measurement.

---

## Anti-Features

Things to deliberately NOT build in v1, with reasons.

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| Change Request (CR) tracking | 3GPP Scout's CR tracking covers 100,000+ meeting documents. Building this is a multi-month corpus engineering project. At 1NCE the primary need is "what does the current release say," not "how did it get here." | Use 3GPP Scout if a CR question arises; note as future milestone |
| Visual diagram / flowchart extraction | 3GPP Scout advertises "visual analysis of flowcharts and tables." Implementing this requires PDF image extraction + vision model calls. The current corpus is section-text only. Diagrams are rarely the citation needed for a dispute email — the normative text is. | Out of scope; text extraction is sufficient for dispute use case |
| Natural language answer synthesis | The tool deliberately returns verbatim spec text, never paraphrased. Adding a synthesis layer blurs the line between "what the spec says" and "what the AI thinks the spec means." This undermines the tool's core credibility in disputes. | The AI client (Claude) does synthesis; this tool does retrieval |
| Sign-up / self-serve web portal | Building account management for v1 diverts weeks from the 1NCE validation sprint. Current team is 3-5 people with Slack access. | Manual API key provisioning via `create-key.ts` is sufficient |
| Multi-tenancy / per-user corpus | One corpus serves all 1NCE engineers. Segmentation adds auth complexity with no benefit at this scale. | Single shared corpus; token-based auth already provides per-user audit logging |
| Full 3GPP corpus (all 600+ specs) | Ingesting the full 3GPP corpus without usage data means storing irrelevant specs, higher embedding costs, and potentially degraded search precision. | Grow corpus based on `corpus_miss` logs; the 24-spec curated list is the right start |
| Release delta / version comparison UI | Comparing Rel-15 vs Rel-17 for a given clause is valuable but complex: requires multi-release corpus, diff logic, and disambiguation of what "changed." 3GPP Scout positions this as a premium feature. | Add as milestone after the core citation workflow is validated |
| Stripe billing / external product | External monetization before internal validation inverts the risk. The tool must prove useful to 3-5 engineers first. | Defer billing until external users are actively requesting access |

---

## Key Findings

### 1. Two high-value gaps are trivially buildable on the existing schema

`release` filtering and `spec_id` filtering on `find_spec_clause` require only adding optional parameters to an existing tool — the data is already in the DB. This closes the most critical table-stakes gap (wrong-release citations) with minimal work. These should be Phase 1 improvements alongside end-to-end validation.

### 2. 3GPP Scout's moat is corpus breadth and CR tracking, not search quality

3GPP Scout covers the full 3GPP corpus plus 100,000+ meeting documents. This tool can't match breadth immediately. But for 1NCE's specific protocol stack (GTPv2-C, GTPv1-C, MAP, Diameter, 5G NAS — roughly 24 specs), targeted coverage plus MCP-native integration provides a defensible niche. The competitive strategy is "better for my stack" not "broader than Scout."

**Source:** 3gppscout.com features page (confirmed via WebFetch, 2026-04-24) — MEDIUM confidence on exact feature set since the app is login-walled.

### 3. Semantic search fails predictably on exact spec identifiers

The hybrid search design (0.7 vector + 0.3 keyword) already partially addresses this. But spec identifiers like "TS 29.274", clause numbers like "5.3.2", and protocol-specific terms like "TEID", "GTPv2-C", "Delete Session Request" are exact-match queries where embedding alone will degrade. The keyword component is critical and should not be reduced. Future improvement: boost keyword weight for queries that contain a numeric spec ID or known protocol name.

**Source:** Multiple RAG literature sources confirm embeddings fail on "unique tokens" like IDs and acronyms. MEDIUM confidence on exact keyword weighting recommendation.

### 4. `get_spec_section` is a zero-cost differentiator

Section-number-direct lookups require no embedding, no OpenAI call, and a single indexed DB query. This is effectively free to add (< 1 day of implementation), eliminates a friction point in multi-hop navigation, and is something a general LLM cannot do. This should be Phase 2 after the validation sprint.

### 5. The corpus-miss feedback loop is the product's compounding advantage

The `query_logs` table with `corpus_miss` flag is the mechanism by which this tool gets better over time without user effort. Exposing a simple weekly digest of missed queries to the operator (could be as simple as a Supabase query in a Slack message) creates a prioritized corpus expansion list. 3GPP Scout cannot offer this for a specific team's protocol stack — they serve the general market.

### 6. The failure mode to avoid most urgently is false confidence on corpus misses

If `find_spec_clause` returns a low-score result without flagging it as uncertain, an engineer might paste incorrect or irrelevant text into a dispute email. This is worse than no result. The `_debug: corpus_miss` flag should be promoted to a first-class, visible warning in the response — not a hidden debug field. Phase 1 should include making this visible and well-documented.

---

## Feature Dependencies

```
Release filtering (find_spec_clause param) → requires no schema changes
Spec-ID filtering (find_spec_clause param) → requires no schema changes
get_spec_section tool → requires no schema changes; pure DB lookup
Corpus-miss weekly digest → requires query_logs table (built) + cron/script
Cross-spec reference tool → requires new spec_references table + ingest changes
Release delta comparison → requires multi-release corpus + diff logic (major work)
CR tracking → requires entirely new data source (out of scope)
```

## Sources

| Source | Confidence | Notes |
|--------|------------|-------|
| 3gppscout.com (WebFetch, 2026-04-24) | MEDIUM | Feature list confirmed but detail is limited; app is login-walled |
| PROJECT.md + ARCHITECTURE.md (codebase) | HIGH | Direct code inspection of existing capabilities and gaps |
| modelcontextprotocol.io examples (WebFetch) | HIGH | No spec-search MCP servers exist; this is greenfield territory |
| Anyscale RAG guide (WebFetch) | MEDIUM | Confirmed embedding failure on exact identifiers |
| LlamaIndex chunk size study (WebFetch) | MEDIUM | Chunk size tradeoffs; supports current section-boundary approach |
| RFC 3261 cross-reference structure (WebFetch) | HIGH | Confirms normative reference patterns in telecom specs |
| 3GPP portal features (WebFetch) | HIGH | Confirms release and series filtering as expected navigation primitives |
