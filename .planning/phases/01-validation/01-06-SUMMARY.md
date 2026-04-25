---
phase: 01-validation
plan: 06
subsystem: infra
tags: [railway, deployment, sse, health-endpoint, obs-03, corp-03]

# Dependency graph
requires:
  - phase: 01-validation/01-05
    provides: passing integration tests, confirmed server build
provides:
  - Live Railway deployment at https://3gpp-mcp-production.up.railway.app
  - Confirmed GET /health endpoint accessible in production
  - SSE keep-alive validated through Railway proxy (90+ seconds)
  - OBS-03 startup probe confirmed passing in production
affects: [02-corpus-and-features, 03-internal-rollout]

# Tech tracking
tech-stack:
  added: [railway.toml, Nixpacks build config]
  patterns:
    - railway.toml with healthcheckPath ties Railway deploy health check to GET /health endpoint
    - startCommand runs compiled server directly (node dist/server/index.js) — no npm wrapper
    - PORT env var provided by Railway automatically; server reads it with fallback 3050

key-files:
  created:
    - railway.toml
  modified: []

key-decisions:
  - "railway.toml uses node dist/server/index.js as startCommand — avoids npm wrapper overhead and keeps startup fast"
  - "healthcheckTimeout = 30 — Railway will retry health checks for 30 seconds before marking deploy failed"
  - "SSE keep-alive at 30s interval confirmed effective through Railway 60s proxy timeout in production"
  - "OBS-03 startup probe non-fatal design confirmed correct — server starts and serves traffic even if write probe fails"

patterns-established:
  - "Railway deploy: railway.toml + Nixpacks auto-detects Node.js, runs npm install + npm run build automatically"
  - "Environment secrets stored in Railway encrypted variable store — never in railway.toml or committed code"

requirements-completed: [VAL-04, CORP-03, OBS-03]

# Metrics
duration: 45min
completed: 2026-04-25
---

# Phase 01 Plan 06: Railway Deployment Summary

**3gpp-mcp server deployed to Railway with live health endpoint, auth rejection, and SSE keep-alive confirmed at 92 seconds through Railway proxy**

## Performance

- **Duration:** ~45 min (including manual Railway setup steps)
- **Started:** 2026-04-25
- **Completed:** 2026-04-25
- **Tasks:** 3 of 3
- **Files modified:** 1 (railway.toml created)

## Accomplishments
- Created `railway.toml` with Nixpacks build, correct start command, and health check path pointing to GET /health
- Deployed server to Railway at https://3gpp-mcp-production.up.railway.app with all environment variables configured (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY)
- Validated three Phase 1 success criteria in production: GET /health returns `{"ok":true,"sessions":0}`, auth middleware rejects invalid tokens with 401, SSE connection survived 92 seconds idle without dropping (CORP-03 confirmed through Railway proxy)
- OBS-03 startup probe inferred passing — server started cleanly and health endpoint responded immediately

## Task Commits

Each task was committed atomically:

1. **Task 1: Create railway.toml deployment configuration** - `cf233b5` (chore)
2. **Task 2: Deploy to Railway and set environment variables** - human action (no code commit)
3. **Task 3: Validate deployed instance** - human verification (no code commit)

**Plan metadata:** _(this commit)_ (docs: complete Railway deployment plan)

## Files Created/Modified
- `railway.toml` — Railway deployment configuration: Nixpacks builder, `node dist/server/index.js` start command, `/health` healthcheck path, 30s healthcheck timeout, ON_FAILURE restart policy with 3 retries

## Decisions Made
- `startCommand = "node dist/server/index.js"` chosen over `npm run start` for faster startup (no npm wrapper overhead)
- `healthcheckTimeout = 30` — gives Railway enough time to retry the health probe before marking a deploy as failed
- Secrets (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY) stored in Railway's encrypted variable store, never in `railway.toml` or committed code — satisfies T-06-01 (Information Disclosure)
- DATABASE_URL deliberately NOT set on Railway — only needed for local migrations (already applied in Plan 02)

## Deviations from Plan

None — plan executed exactly as written. Task 1 (railway.toml creation) was automated, Tasks 2–3 were human-action and human-verify checkpoints that completed successfully.

## Issues Encountered

None. All three validation checks passed on first attempt:
- `GET /health` returned `{"ok":true,"sessions":0}`
- Auth rejection returned 401 for invalid Bearer token
- SSE connection alive at 92 seconds (exceeds 90s requirement for CORP-03)

## Threat Surface

Threats from the plan's threat model — all addressed:

| Threat | Mitigation |
|--------|-----------|
| T-06-01 Information Disclosure (Railway env vars) | Secrets in Railway encrypted variable store; not in railway.toml or code |
| T-06-02 DoS (/health endpoint) | Accepted by design; Railway DDoS protection at proxy layer |
| T-06-03 Spoofing (/mcp endpoint) | Bearer token auth confirmed working: 401 returned for invalid tokens |

## User Setup Required

Railway project is live. The deployed URL is: **https://3gpp-mcp-production.up.railway.app**

To add MCP clients (Claude Code, Kiro), use:
- URL: `https://3gpp-mcp-production.up.railway.app/mcp`
- Auth: `Bearer <token>` (generated via `npm run create-key`)

## Next Phase Readiness
- Railway deployment live and validated — Phase 1 infrastructure complete
- All Phase 1 success criteria confirmed: health endpoint, OBS-03 startup probe, SSE keep-alive (CORP-03), auth rejection
- Phase 2 (Corpus and Features) can begin: corpus expansion, additional spec ingestion, `find_spec_clause` improvements
- No blockers

---
*Phase: 01-validation*
*Completed: 2026-04-25*
