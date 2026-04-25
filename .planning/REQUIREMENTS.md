# Requirements: 3gpp-mcp

**Defined:** 2026-04-24
**Core Value:** Engineers can retrieve a verbatim, citable 3GPP spec clause from inside their AI coding tool in under 3 seconds — without leaving, without guessing, and without paraphrasing.

## v1 Requirements

### Validation & Infrastructure

- [x] **VAL-01**: MCP SDK upgrades from 1.12.1 to 1.29.0 with security fix applied and `.reject()` → `.decline()` rename resolved
- [x] **VAL-02**: `canvas` package moved to `optionalDependencies` so Railway build succeeds without native Cairo toolchain
- [ ] **VAL-03**: Ingestion pipeline retries embed and upsert operations (3 attempts, exponential backoff) so a transient OpenAI 429 or Supabase timeout does not discard an entire spec's work
- [x] **VAL-04**: Server exposes `GET /health` endpoint returning `{ ok: true, sessions: number }` for Railway zero-downtime rolling deploys

### Corpus

- [ ] **CORP-01**: 3 validation specs (TS29274, TS29060, TS29272) successfully ingested with chunk counts verified in the 50–1000 range per spec
- [ ] **CORP-02**: Full 24-spec corpus ingested and searchable, with all ETSI PDF URLs confirmed valid before the run
- [x] **CORP-03**: Server sends SSE keep-alive comments every 30 seconds on persistent connections to prevent Railway's 60-second proxy timeout from dropping idle clients

### Search

- [x] **SRCH-01**: `find_spec_clause` accepts an optional `release` parameter to scope results to a specific spec release (prevents citing wrong generation in dispute emails)
- [x] **SRCH-02**: `find_spec_clause` accepts an optional `spec_id` parameter to scope results to a specific spec
- [x] **SRCH-03**: `corpus_miss` is a first-class field in `find_spec_clause` responses, not buried in `_debug`, so engineers see a visible low-confidence warning
- [ ] **SRCH-04**: A third MCP tool `get_spec_section(spec_id, release, section_number)` provides direct section lookup with no embedding call and no OpenAI cost

### Observability

- [x] **OBS-01**: `query_logs` table stores raw `max_score` float alongside the `corpus_miss` boolean so the 0.75 threshold can be recalibrated after 60 days of real data
- [ ] **OBS-02**: Ingestion pipeline asserts chunk count per spec is between 50 and 1000, logging a prominent warning if outside that range (silent chunker failure detection)
- [x] **OBS-03**: Server performs a test insert-and-delete into `query_logs` at startup and logs a prominent warning if it fails, so silent query log failure is detected before it corrupts the feedback loop

### Auth & Security

- [ ] **AUTH-01**: Server applies rate limiting of 60 requests per minute per API key, returning 429 when exceeded
- [ ] **AUTH-02**: Auth middleware caches token hashes in process memory with a 5-minute TTL to eliminate a DB round-trip on every MCP request
- [ ] **AUTH-03**: Server enforces a `MAX_SESSIONS = 100` cap on concurrent MCP sessions and returns 503 when exceeded, preventing unbounded session accumulation

### Developer Experience

- [ ] **DX-01**: README contains a getting-started section with copy-paste MCP config JSON, an example Q&A showing a verbatim clause response, and a TTHW target of under 2 minutes from token to first result
- [ ] **DX-02**: `CORPUS.md` at repo root lists every indexed spec with spec ID, title, release, and indexed date, updated whenever `npm run ingest` adds new specs
- [ ] **DX-03**: Server is deployed to Railway at a stable public URL that at least 3 internal 1NCE engineers have configured in their Claude Code or Kiro MCP settings

## v2 Requirements

### Search Quality

- **SRCH-V2-01**: Migrate `hybridFuse` from min-max normalization to Reciprocal Rank Fusion (RRF) if Phase 3 query log data shows > 20% of queries with `rangeVec < 0.01` collapse
- **SRCH-V2-02**: Per-release query filtering exposed as a user-facing option in tool descriptions (not just a parameter — with UI guidance in description text)

### Infrastructure

- **INFRA-V2-01**: Upgrade `pdfjs-dist` from 4.10.38 to 5.x after validating WASM decoder configuration in Node.js headless mode
- **INFRA-V2-02**: Railway Pro upgrade for zero-downtime multi-replica deploys (required at external-user scale)

### Product

- **PROD-V2-01**: Self-service key management page (email → generate key → display once → revoke) backed by existing `api_keys` table
- **PROD-V2-02**: Stripe billing integration targeting < $100/month for 10 users
- **PROD-V2-03**: Per-user usage visibility view in Supabase for quota enforcement

### Corpus

- **CORP-V2-01**: Corpus-miss weekly digest surfacing the most common missed queries to the operator
- **CORP-V2-02**: Normative reference parsing to detect and pre-empt cross-spec dependency gaps

## Out of Scope

| Feature | Reason |
|---------|--------|
| Natural language synthesis in tool responses | The tool does retrieval; Claude does synthesis — conflating them destroys dispute citation credibility |
| Full 3GPP corpus (600+ specs) | Targeted coverage on the team's protocol stack beats breadth; grow from corpus_miss data |
| Change Request (CR) tracking | 3GPP Scout's moat; months of work, not the use case |
| Code audit tool (spec + code → compliance gap report) | Future roadmap, requires significant additional scope |
| Change tracking between releases | Future roadmap item |
| Automated corpus ingestion on new releases | Manual trigger is sufficient for v1 |
| Interactive playground / sandbox | Extra infrastructure; Slack DMs sufficient for 5 internal users |
| Video/GIF walkthrough | Stale quickly; not worth it for 5 internal users |
| Diagram/table extraction from PDFs | Normative text assumption valid until real queries prove otherwise |

## Traceability

See: .planning/ROADMAP.md for phase goals and success criteria.

| Requirement | Phase | Phase Name | Status |
|-------------|-------|------------|--------|
| VAL-01 | Phase 1 | Validation | Pending |
| VAL-02 | Phase 1 | Validation | Pending |
| VAL-03 | Phase 1 | Validation | Pending |
| VAL-04 | Phase 1 | Validation | Pending |
| CORP-01 | Phase 1 | Validation | Pending |
| CORP-03 | Phase 1 | Validation | Pending |
| SRCH-01 | Phase 1 | Validation | Pending |
| SRCH-02 | Phase 1 | Validation | Pending |
| SRCH-03 | Phase 1 | Validation | Pending |
| OBS-01 | Phase 1 | Validation | Pending |
| OBS-02 | Phase 1 | Validation | Pending |
| OBS-03 | Phase 1 | Validation | Pending |
| AUTH-01 | Phase 2 | Corpus and Features | Pending |
| AUTH-02 | Phase 2 | Corpus and Features | Pending |
| AUTH-03 | Phase 2 | Corpus and Features | Pending |
| SRCH-04 | Phase 2 | Corpus and Features | Pending |
| CORP-02 | Phase 2 | Corpus and Features | Pending |
| DX-01 | Phase 3 | Internal Rollout | Pending |
| DX-02 | Phase 3 | Internal Rollout | Pending |
| DX-03 | Phase 3 | Internal Rollout | Pending |

**Coverage:**
- v1 requirements: 20 total
- Mapped to phases: 20
- Unmapped: 0

---
*Requirements defined: 2026-04-24*
*Last updated: 2026-04-24 — traceability updated with phase names after roadmap creation*
