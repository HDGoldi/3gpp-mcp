# Technology Stack

**Analysis Date:** 2026-04-24

## Languages

**Primary:**
- TypeScript 5.8.3 - All application code in `src/`

**Secondary:**
- SQL - Database schema and stored functions in `src/db/schema.sql`

## Runtime

**Environment:**
- Node.js (ES modules, `"type": "module"` in `package.json`)
- Target: ES2022 (`tsconfig.json` `target`)
- Module resolution: Node16 (`tsconfig.json` `moduleResolution`)

**Package Manager:**
- npm
- Lockfile: `package-lock.json` present

## Frameworks

**Core:**
- Express 5.1.0 - HTTP server for MCP endpoint (`src/server/index.ts`)
- `@modelcontextprotocol/sdk` 1.12.1 - MCP protocol implementation; `Server`, `StreamableHTTPServerTransport`, schema types

**Testing:**
- Vitest 3.1.3 - Test runner with `globals: true` (`vitest.config.ts`)

**Build/Dev:**
- TypeScript compiler (`tsc`) - Compiles `src/` → `dist/`; no bundler

## Key Dependencies

**Critical:**
- `@modelcontextprotocol/sdk` 1.12.1 - MCP server core; used in `src/server/index.ts` for `Server`, `StreamableHTTPServerTransport`, `ListToolsRequestSchema`, `CallToolRequestSchema`
- `@supabase/supabase-js` 2.49.4 - Database client (Postgres + pgvector); used in `src/server/index.ts`, `src/ingest/upsert.ts`, `src/server/auth.ts`, `src/server/tools/`
- `openai` 4.96.0 - Embedding generation via `text-embedding-3-small`; used in `src/ingest/embed.ts` and `src/server/tools/findSpecClause.ts`
- `pdfjs-dist` 4.10.38 - PDF parsing via `pdfjs-dist/legacy/build/pdf.mjs`; used in `src/ingest/pdf.ts`
- `canvas` 3.1.0 - Native peer dependency required by `pdfjs-dist` for Node.js rendering

**Infrastructure:**
- `express` 5.1.0 - HTTP layer; handles POST/GET/DELETE `/mcp` routes with Bearer auth middleware

## Configuration

**Environment:**
- No `.env` file present; runtime expects env vars directly
- Required vars: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`
- Optional var: `PORT` (defaults to `3000`)
- Loaded and validated at startup via `src/shared/config.ts` `loadConfig()`; throws on missing vars

**Build:**
- `tsconfig.json` — strict mode, declaration files, source maps; compiles `src/` to `dist/`
- Output: `dist/server/index.js` (server entry), `dist/ingest/index.js` (ingestion entry), `dist/scripts/create-key.js` (key management)

## npm Scripts

```bash
npm run build      # tsc — compile TypeScript to dist/
npm start          # node dist/server/index.js — run MCP server
npm run ingest     # node dist/ingest/index.js — run PDF ingestion pipeline
npm run create-key # node dist/scripts/create-key.js <label> — provision API key
npm test           # vitest run — run all tests once
npm run test:watch # vitest — watch mode
```

## Platform Requirements

**Development:**
- Node.js with ES module support
- `canvas` package requires native build tools (C++ compiler, Cairo, Pango)
- Environment variables set before running any script

**Production:**
- Any Node.js-capable host with network access to Supabase and OpenAI
- No containerization config present in repo

---

*Stack analysis: 2026-04-24*
