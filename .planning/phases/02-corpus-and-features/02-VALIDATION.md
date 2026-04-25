---
phase: 2
slug: corpus-and-features
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-04-25
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 3.1.3 |
| **Config file** | `vitest.config.ts` (globals: true) |
| **Quick run command** | `npx vitest run src/server/tools/getSpecSection.test.ts src/server/auth.test.ts src/server/rateLimit.test.ts` |
| **Full suite command** | `npm test` |
| **Estimated runtime** | ~10 seconds |

---

## Sampling Rate

- **After every task commit:** Run relevant test file (see Per-Task Verification Map)
- **After every plan wave:** Run `npm test`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 2-01-01 | 01 | 1 | CORP-02 | — | URL validator prevents indexing dead links | manual/script | `npm run curl-check` | ❌ W0 | ⬜ pending |
| 2-02-01 | 02 | 1 | SRCH-04 | — | Prefix match returns sections starting with given prefix | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | ❌ W0 | ⬜ pending |
| 2-02-02 | 02 | 1 | SRCH-04 | — | Missing section returns ToolError with NOT_FOUND code | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | ❌ W0 | ⬜ pending |
| 2-02-03 | 02 | 1 | SRCH-04 | — | More than 10 matches → truncate to 10 + note | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | ❌ W0 | ⬜ pending |
| 2-02-04 | 02 | 1 | SRCH-04 | — | No OpenAI call made (mock confirms no OpenAI import called) | unit | `npx vitest run src/server/tools/getSpecSection.test.ts` | ❌ W0 | ⬜ pending |
| 2-03-01 | 03 | 2 | AUTH-01 | — | 60th request passes, 61st returns 429; Retry-After header present | unit | `npx vitest run src/server/rateLimit.test.ts` | ❌ W0 | ⬜ pending |
| 2-03-02 | 03 | 2 | AUTH-01 | — | Window reset: counter resets after 60s | unit | `npx vitest run src/server/rateLimit.test.ts` | ❌ W0 | ⬜ pending |
| 2-04-01 | 04 | 2 | AUTH-02 | — | Cache hit returns without Supabase call | unit | `npx vitest run src/server/auth.test.ts` | ✅ extend | ⬜ pending |
| 2-04-02 | 04 | 2 | AUTH-02 | — | Expired cache entry re-queries Supabase | unit | `npx vitest run src/server/auth.test.ts` | ✅ extend | ⬜ pending |
| 2-05-01 | 05 | 2 | AUTH-03 | — | 100 concurrent sessions accepted; 101st returns 503 | unit | `npx vitest run src/server/index.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/server/rateLimit.test.ts` — stubs for AUTH-01 (fixed-window counter logic, 429 response, Retry-After header)
- [ ] `src/server/tools/getSpecSection.test.ts` — stubs for SRCH-04 (prefix match, NOT_FOUND, truncation, no-OpenAI)
- [ ] `src/server/auth.test.ts` — extend existing file with cache-hit and cache-expiry tests (AUTH-02)
- [ ] `src/server/index.test.ts` — add session cap test (AUTH-03)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| All 24 specs indexed with nonzero chunk counts | CORP-02 | Requires live Supabase + OpenAI call during ingest | Run `npm run ingest`, then call `list_specs()` and verify 24 entries each with chunk_count > 0 |
| Representative queries return relevant results | CORP-02 | Semantic relevance requires human judgment | Fire queries against GTPv2-C, MAP, Diameter, and 5G NAS; verify top result is on-topic |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
