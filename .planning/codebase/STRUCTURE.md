# Codebase Structure

**Analysis Date:** 2026-04-24

## Directory Layout

```
3gpp-mcp/
├── src/
│   ├── server/             # MCP HTTP server process
│   │   ├── index.ts        # Express app, session management, tool dispatch
│   │   ├── auth.ts         # Bearer token extraction and SHA-256 validation
│   │   └── tools/          # One file per MCP tool
│   │       ├── findSpecClause.ts   # Hybrid vector+keyword search tool
│   │       ├── listSpecs.ts        # Corpus inventory tool
│   │       └── queryLog.ts         # Fire-and-forget audit logging
│   ├── ingest/             # Offline ingestion pipeline (CLI script)
│   │   ├── index.ts        # Pipeline orchestrator (main entry point)
│   │   ├── corpus.ts       # Static registry of specs to ingest
│   │   ├── pdf.ts          # PDF fetch (with retry) and text extraction
│   │   ├── chunker.ts      # Section-based chunking with overflow splitting
│   │   ├── embed.ts        # OpenAI batch embedding (100 chunks/batch)
│   │   └── upsert.ts       # Supabase upsert writer (50 chunks/batch)
│   ├── shared/             # Shared types and pure utilities
│   │   ├── types.ts        # All TypeScript interfaces (SpecChunk, SearchResult, etc.)
│   │   ├── config.ts       # Env var loader (throws on missing vars)
│   │   └── normalize.ts    # Spec ID canonicalization (TS 29.274 → TS29274)
│   ├── scripts/            # Operational one-off utilities
│   │   └── create-key.ts   # API key generator and Supabase insert
│   └── db/
│       └── schema.sql      # PostgreSQL DDL: tables, indexes, RPC functions
├── docs/                   # Documentation (superpowers/plans subdir present)
├── .github/
│   └── ISSUE_TEMPLATE/
│       └── corpus-request.md   # Issue template for requesting new specs
├── .planning/
│   └── codebase/           # Codebase map documents (this directory)
├── .tasks/                 # Phase planning and review task files
├── dist/                   # Compiled JS output (gitignored, generated)
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── CORPUS.md               # Human-readable corpus documentation
├── TODOS.md                # Open work items
└── README.md
```

## Directory Purposes

**`src/server/`:**
- Purpose: The running MCP server — handles HTTP requests, sessions, auth, tool execution
- Contains: Express app bootstrap, auth helpers, one module per exposed MCP tool
- Key files: `src/server/index.ts` (main process), `src/server/auth.ts` (token validation), `src/server/tools/findSpecClause.ts` (primary tool)

**`src/server/tools/`:**
- Purpose: One file per MCP tool; each exports a single async function that takes `supabase` and optional `openaiApiKey`
- Contains: Tool implementation + hybrid fusion scoring logic
- Key files: `src/server/tools/findSpecClause.ts`, `src/server/tools/listSpecs.ts`, `src/server/tools/queryLog.ts`

**`src/ingest/`:**
- Purpose: Offline batch pipeline run once to populate the database corpus
- Contains: Fetch, parse, chunk, embed, upsert stages
- Key files: `src/ingest/corpus.ts` (add specs here), `src/ingest/chunker.ts` (chunking logic), `src/ingest/index.ts` (entry point)

**`src/shared/`:**
- Purpose: Zero-dependency shared code imported by both `server` and `ingest`
- Contains: All TypeScript interfaces, config loader, pure utility functions
- Key files: `src/shared/types.ts` (all interfaces), `src/shared/config.ts`, `src/shared/normalize.ts`

**`src/scripts/`:**
- Purpose: One-shot admin scripts not part of the main server or ingest process
- Contains: `create-key.ts` for provisioning API credentials
- Key files: `src/scripts/create-key.ts`

**`src/db/`:**
- Purpose: Database schema definition — applied manually to Supabase once
- Contains: Table DDL, HNSW index definitions, `match_chunks` and `list_specs` PostgreSQL functions
- Key files: `src/db/schema.sql`

**`dist/`:**
- Purpose: TypeScript compiler output
- Generated: Yes (`tsc` compiles `src/` → `dist/`)
- Committed: No (gitignored)

**`.planning/codebase/`:**
- Purpose: Codebase map documents consumed by GSD planning/execution commands
- Generated: Yes (by GSD mapping agents)
- Committed: Yes

## Key File Locations

**Entry Points:**
- `src/server/index.ts`: HTTP server process (`npm run start`)
- `src/ingest/index.ts`: Ingestion pipeline (`npm run ingest`)
- `src/scripts/create-key.ts`: API key creation (`npm run create-key`)

**Configuration:**
- `src/shared/config.ts`: Reads `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `PORT` from environment
- `tsconfig.json`: TypeScript compiler config (ES2022, Node16 modules, `src/` → `dist/`)
- `vitest.config.ts`: Test runner config (globals enabled)

**Core Logic:**
- `src/server/tools/findSpecClause.ts`: Primary search tool — embedding, RPC call, hybrid fusion
- `src/ingest/chunker.ts`: Section-detection and chunking algorithm
- `src/shared/types.ts`: All data model interfaces

**Database:**
- `src/db/schema.sql`: Full DDL including `match_chunks` RPC (vector + full-text hybrid) and `list_specs` RPC

**Corpus Registry:**
- `src/ingest/corpus.ts`: Add new `{ specId, release, url }` entries here to expand the indexed corpus

**Testing:**
- `src/ingest/chunker.test.ts`, `src/ingest/embed.test.ts`, `src/ingest/pdf.test.ts`
- `src/server/auth.test.ts`, `src/server/tools/findSpecClause.test.ts`, `src/server/tools/queryLog.test.ts`
- `src/shared/normalize.test.ts`

## Naming Conventions

**Files:**
- Source files: `camelCase.ts` (e.g. `findSpecClause.ts`, `queryLog.ts`)
- Test files: co-located with source, suffix `.test.ts` (e.g. `chunker.test.ts`)
- SQL: `schema.sql` (singular)
- Scripts: `kebab-case.ts` (e.g. `create-key.ts`)

**Directories:**
- Lowercase, single-word or short noun (e.g. `server`, `ingest`, `shared`, `scripts`, `db`)

**Exported functions:**
- `camelCase` verb phrases (e.g. `findSpecClause`, `embedChunks`, `upsertChunks`, `chunkBySection`, `normalizeSpecId`)

**TypeScript interfaces:**
- `PascalCase` nouns (e.g. `SpecChunk`, `SearchResult`, `HybridResult`, `ToolError`, `CorpusEntry`)

**Database columns:**
- `snake_case` (e.g. `spec_id`, `section_number`, `verbatim_text`, `key_hash`)

## Where to Add New Code

**New MCP Tool:**
- Implementation: `src/server/tools/<toolName>.ts` — export a single async function
- Register: Add handler in `src/server/index.ts` `ListToolsRequestSchema` and `CallToolRequestSchema`
- Tests: `src/server/tools/<toolName>.test.ts`

**New Spec in Corpus:**
- Add `{ specId, release, url }` entry to array in `src/ingest/corpus.ts`
- Re-run `npm run ingest`

**New Database Table or RPC:**
- Add DDL to `src/db/schema.sql`
- Apply to Supabase manually

**New Shared Type:**
- Add interface to `src/shared/types.ts`

**New Shared Utility:**
- Add to `src/shared/` as a new file if cohesive, or extend existing file if tightly related

**New Admin Script:**
- Add to `src/scripts/<name>.ts`
- Add `npm run` script entry in `package.json`

## Special Directories

**`dist/`:**
- Purpose: Compiled JS and source maps from `tsc`
- Generated: Yes
- Committed: No

**`.tasks/`:**
- Purpose: Phase-based implementation planning task files
- Generated: No
- Committed: Yes (tracked in git)

**`.planning/codebase/`:**
- Purpose: GSD codebase map documents (ARCHITECTURE.md, STRUCTURE.md, etc.)
- Generated: Yes
- Committed: Yes

---

*Structure analysis: 2026-04-24*
