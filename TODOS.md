# TODOS

## Completed

### [TODO-1] ✅ De-duplicate section numbers before upsert in ingestion pipeline

**Status:** Implemented in `src/ingest/chunker.ts`.

Two de-duplication guards:
1. **Pre-split:** Detects duplicate `section_number` in raw chunks after heading detection. Logs warning to stderr, keeps first occurrence.
2. **Post-split:** After long-section splitting, catches collisions where a split chunk reuses an existing section number. Same warn-and-keep-first strategy.

### [TODO-2] ✅ Write complete getting-started README section (v1 ship requirement)

**Status:** Implemented in `README.md`.

Full documentation: example Q&A, 90-second getting-started flow, both tools with parameter/response/error docs, architecture diagram, hybrid search explanation, ingestion pipeline, auth, query logging, database schema, corpus table, env vars, development commands, project structure, key provisioning, deployment, schema stability policy, and test coverage.

### [TODO-3] ✅ Add GitHub Issue template for corpus expansion requests

**Status:** Implemented at `.github/ISSUE_TEMPLATE/corpus-request.md`.

Fields: Spec ID, Spec title, ETSI PDF URL, reason (paste the dispute/question), priority (blocking / nice-to-have).
