# Phase 2: Corpus and Features - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-04-25
**Phase:** 02-corpus-and-features
**Areas discussed:** Corpus spec list, get_spec_section behavior, Rate limiting approach, Auth cache revocation lag

---

## Corpus spec list

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, I have the full list | Spec IDs + ETSI URLs ready to paste in | ✓ |
| I have spec IDs, not URLs | Know which specs, plan finds the URLs | |
| Need to figure it out | Plan sources the full 24-spec list | |

**User's choice:** Has the full list in head/Slack — will provide it. Plan includes placeholder task to populate corpus.ts.

| Option | Description | Selected |
|--------|-------------|----------|
| Script: curl-check all URLs before ingest | Pre-ingest validator confirms all 200s | ✓ |
| Manual check only | Operator eyeballs list | |
| Fail-fast on first bad URL during ingest | Pipeline detects 404s mid-run | |

**User's choice:** Script-based curl-check before running the full ingest.

| Option | Description | Selected |
|--------|-------------|----------|
| Sequential, existing retry logic | npm run ingest as-is, backoff handles 429s | ✓ |
| Batched with a delay between specs | Inter-spec pause added | |
| Re-ingest from scratch | Drop and redo all 24 | |

**User's choice:** Sequential — existing retry logic is sufficient.

---

## get_spec_section behavior

| Option | Description | Selected |
|--------|-------------|----------|
| Exact match only | "7.2.3" only, "7.2" returns nothing | |
| Prefix match: return all subsections | "7.2" returns 7.2.1, 7.2.2, 7.2.3, etc. | ✓ |
| Exact, but suggest parent/children on miss | Error with hints on miss | |

**User's choice:** Prefix match — more useful for browsing a section tree.

| Option | Description | Selected |
|--------|-------------|----------|
| ToolError with NOT_FOUND code | { error: '...', code: 'NOT_FOUND' } | ✓ |
| Empty results array | { results: [] } | |
| Error + available section list | Error plus nearby section numbers | |

**User's choice:** ToolError with NOT_FOUND — consistent with existing error pattern.

| Option | Description | Selected |
|--------|-------------|----------|
| Cap at 10 chunks (same as find_spec_clause) | Truncate at 10, note total | ✓ |
| Configurable cap via top_k | Caller passes top_k | |
| No cap | Return all matching chunks | |

**User's choice:** Cap at 10 — consistent with find_spec_clause default.

| Option | Description | Selected |
|--------|-------------|----------|
| Same fields as find_spec_clause results | spec_id, release, section_number, verbatim_text, page_start, citation | ✓ |
| Add full section title field | Requires schema change | |
| Claude's discretion | Whatever fits | |

**User's choice:** Same fields — no schema changes needed.

---

## Rate limiting approach

| Option | Description | Selected |
|--------|-------------|----------|
| Fixed window | Counter resets at minute start | ✓ |
| Sliding window | Tracks timestamps of last 60 requests | |

**User's choice:** Fixed window — simpler, internal-only use.

| Option | Description | Selected |
|--------|-------------|----------|
| JSON error + Retry-After header | { error: '...', retry_after: N } + Retry-After: N | ✓ |
| Plain 429 with minimal body | Just HTTP 429 + { error: '...' } | |
| Claude's discretion | Whatever fits conventions | |

**User's choice:** JSON error + Retry-After header — MCP-friendly.

---

## Auth cache revocation lag

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — 5-min lag is fine for internal use | Acceptable trade-off for 5 engineers | ✓ |
| Need immediate revocation on cache miss | Clear cache on revoke, signal server | |
| Shorter TTL (60 seconds) | Less risk, lower cache hit rate | |

**User's choice:** 5-min lag acceptable — internal-only use.

| Option | Description | Selected |
|--------|-------------|----------|
| Cache hash → { valid, keyId, expiry } | SHA-256 hash as key, full result + expiry | ✓ |
| Cache raw token → keyId | Skip hashing on hit, worse security | |
| Claude's discretion | Implementation detail | |

**User's choice:** Cache hash with full result struct — secure, consistent with existing model.

---

## Claude's Discretion

- Exact SQL/Supabase filter syntax for prefix section match
- Whether auth cache is a module singleton or constructor-injected
- Rate limit middleware file location (inline vs separate)
- Pre-ingest URL validator script location

## Deferred Ideas

- README and CORPUS.md → Phase 3
- Internal rollout → Phase 3
- pdfjs-dist 5.x upgrade → v2
- Sliding window rate limiting → external-user scale
