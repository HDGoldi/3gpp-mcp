<!-- GSD:project-start source:PROJECT.md -->
## Project

**3gpp-mcp**

A hosted MCP server that lets telecom implementation engineers search 3GPP specifications for verbatim clauses using natural language — directly inside Claude Code or Kiro, with no context-switching. Given a compliance question like "what does 3GPP say about S-GW behavior when it receives a Delete Session Request with a missing TEID?", it returns the exact spec text with spec ID, release, section number, and page, formatted for pasting into a dispute email.

**Core Value:** Engineers can retrieve a verbatim, citable 3GPP spec clause from inside their AI coding tool in under 3 seconds — without leaving, without guessing, and without paraphrasing.

### Constraints

- **Stack**: TypeScript + Node.js, Express 5, @modelcontextprotocol/sdk, Supabase (pgvector), OpenAI text-embedding-3-small — already chosen and implemented
- **Hosting**: Railway Hobby tier ($5/month minimum) — free tier has 90s request timeout incompatible with Streamable HTTP persistent connections
- **Schema stability**: `find_spec_clause` and `list_specs` response fields are additive-only; existing fields never renamed/removed without 2-week deprecation window + Slack announcement
- **Verbatim constraint**: `find_spec_clause` must ALWAYS return exact spec text, never paraphrased — LLM does synthesis, tool does retrieval
- **OpenAI dependency**: At query time, one OpenAI call embeds the query; if it fails, return structured error + suggest `list_specs()` as fallback
<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->
## Technology Stack

## Languages
- TypeScript 5.8.3 - All application code in `src/`
- SQL - Database schema and stored functions in `src/db/schema.sql`
## Runtime
- Node.js (ES modules, `"type": "module"` in `package.json`)
- Target: ES2022 (`tsconfig.json` `target`)
- Module resolution: Node16 (`tsconfig.json` `moduleResolution`)
- npm
- Lockfile: `package-lock.json` present
## Frameworks
- Express 5.1.0 - HTTP server for MCP endpoint (`src/server/index.ts`)
- `@modelcontextprotocol/sdk` 1.12.1 - MCP protocol implementation; `Server`, `StreamableHTTPServerTransport`, schema types
- Vitest 3.1.3 - Test runner with `globals: true` (`vitest.config.ts`)
- TypeScript compiler (`tsc`) - Compiles `src/` → `dist/`; no bundler
## Key Dependencies
- `@modelcontextprotocol/sdk` 1.12.1 - MCP server core; used in `src/server/index.ts` for `Server`, `StreamableHTTPServerTransport`, `ListToolsRequestSchema`, `CallToolRequestSchema`
- `@supabase/supabase-js` 2.49.4 - Database client (Postgres + pgvector); used in `src/server/index.ts`, `src/ingest/upsert.ts`, `src/server/auth.ts`, `src/server/tools/`
- `openai` 4.96.0 - Embedding generation via `text-embedding-3-small`; used in `src/ingest/embed.ts` and `src/server/tools/findSpecClause.ts`
- `pdfjs-dist` 4.10.38 - PDF parsing via `pdfjs-dist/legacy/build/pdf.mjs`; used in `src/ingest/pdf.ts`
- `canvas` 3.1.0 - Native peer dependency required by `pdfjs-dist` for Node.js rendering
- `express` 5.1.0 - HTTP layer; handles POST/GET/DELETE `/mcp` routes with Bearer auth middleware
## Configuration
- No `.env` file present; runtime expects env vars directly
- Required vars: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`
- Optional var: `PORT` (defaults to `3000`)
- Loaded and validated at startup via `src/shared/config.ts` `loadConfig()`; throws on missing vars
- `tsconfig.json` — strict mode, declaration files, source maps; compiles `src/` to `dist/`
- Output: `dist/server/index.js` (server entry), `dist/ingest/index.js` (ingestion entry), `dist/scripts/create-key.js` (key management)
## npm Scripts
## Platform Requirements
- Node.js with ES module support
- `canvas` package requires native build tools (C++ compiler, Cairo, Pango)
- Environment variables set before running any script
- Any Node.js-capable host with network access to Supabase and OpenAI
- No containerization config present in repo
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

## Naming Patterns
- kebab-case for all filenames: `chunker.ts`, `findSpecClause.ts`, `queryLog.ts`
- Test files co-located with source, suffixed `.test.ts`: `chunker.test.ts`, `auth.test.ts`
- Entry points named `index.ts`
- camelCase for all exported functions: `embedChunks`, `chunkBySection`, `findSpecClause`, `logQuery`, `validateToken`, `extractBearerToken`, `normalizeSpecId`
- async functions are `async` at function declaration level, not wrapped in callbacks
- Helper/internal functions are camelCase, unexported: `bodyFontSize`, `tokenCount`, `splitLongChunk`, `makeChunk`, `makePage`, `bodyItems`
- camelCase for local variables: `batchSize`, `topK`, `apiKeyId`, `corpusMiss`
- SCREAMING_SNAKE_CASE for module-level constants: `HEADING_RE`, `MIN_TOKENS`, `MAX_TOKENS`, `SPLIT_TARGET`, `OVERLAP`, `TOOL_DESCRIPTIONS`, `PARAM_DESCRIPTIONS`, `ERROR_MESSAGES`
- PascalCase for all interfaces and type aliases: `SpecChunk`, `SearchResult`, `ParsedPage`, `RawChunk`, `HybridResult`, `ToolError`, `Config`, `ApiKey`, `QueryLog`
- Interface names are nouns, never prefixed with `I`
- `type` keyword used only for discriminated unions and mapped types; `interface` for object shapes
- snake_case for all fields that map to DB columns, even inside TypeScript interfaces: `spec_id`, `key_hash`, `verbatim_text`, `corpus_miss`, `api_key_id`, `page_start`
## Code Style
- No formatter config found (no `.prettierrc`, `biome.json`, or `eslint.config.*`)
- Consistent 2-space indentation throughout all files
- Single quotes for strings throughout
- Trailing commas in multi-line objects and arrays
- Arrow functions used for callbacks, not `function` keyword
- `strict: true` in `tsconfig.json` — all strict checks enabled
- `esModuleInterop: true` — allows `import X from 'module'` for CommonJS modules
- `target: ES2022`, `module: Node16`, `moduleResolution: Node16`
- Non-null assertions (`!`) used sparingly only after explicit guards
## Import Organization
- Always use `.js` extension for local imports (required by Node16 module resolution): `'./auth.js'`, `'../shared/types.js'`
- `import type` used for type-only imports: `import type { SupabaseClient } from '@supabase/supabase-js'`
- No barrel/index re-exports; each module is imported directly
- None configured. All imports use relative paths.
## Error Handling
- Functions that can fail return typed union: `Promise<FindSpecClauseResponse | ToolError>` — callers check the type, never throw on expected errors
- Unexpected errors (infra failures, upsert failures) throw `new Error(message)` with a descriptive message including the original cause: `throw new Error(\`OpenAI embedding failed on batch ${batchIndex}: ${err instanceof Error ? err.message : err}\`)`
- `try/catch` used at the boundary level; inner helpers are allowed to throw; outer callers catch and wrap
- `err instanceof Error ? err.message : err` pattern used when wrapping unknown catch values
- Fire-and-forget async operations (e.g., `logQuery`) use `.then(...).catch(...)` chains rather than `await`, to avoid blocking the response path; errors are logged but not surfaced: `src/server/tools/queryLog.ts`
- Auth failures return `{ valid: false }` rather than throwing: `src/server/auth.ts`
## Logging
- `console.log` for operational info and progress: `[chunker] duplicate section_number ...`
- `console.error` for non-fatal errors that should not stop execution
- Log prefixes use module name in brackets: `[chunker]`, `${label}:`
- Structured progress format in ingest pipeline: `[n/total] specId Rel-x: step → step • done (Xs)`
- No structured JSON logging
## Comments
- Inline comments mark architectural decisions or non-obvious rules: `// Fire-and-forget — don't block the response`, `// De-duplication guard`, `// Chunk guard: discard tiny chunks`
- Short inline suffix comments label code sections: `// C1: Parse JSON request bodies`, `// M4: Session TTL cleanup (30 min)`
- Numeric/letter prefixed markers (`C1`, `C2`, `M4`) used sparingly on critical middleware lines
- Used only on exported utility functions where the transformation rule is non-obvious: `src/shared/normalize.ts` has a JSDoc block showing input/output examples
- Not used on most exported functions
## Function Design
- Dependency injection over global singletons: `supabase` and `openaiApiKey` are always passed as parameters to tool functions rather than imported as globals
- Optional callback parameters use `?`: `onRetry?: (attempt: number, err: Error) => void`
- Async functions that produce data return typed results directly: `Promise<SpecChunk[]>`, `Promise<SearchResult[]>`
- Side-effect-only async functions return `Promise<void>`: `upsertChunks`
- Synchronous utility functions return plain values with no wrapping: `normalizeSpecId`, `hashToken`, `extractBearerToken`
## Module Design
- Only named exports — no default exports except where required by external APIs
- `src/ingest/index.ts` is a script entry point, not a re-export barrel; it calls `main()` directly
- Each module exports only what it needs to expose; internal helpers are not exported
- Not used. Consumers import directly from the module that owns the function.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

## Pattern Overview
- Ingestion and serving are fully decoupled; the ingest pipeline is a CLI script, the server is a long-running HTTP process
- The MCP server exposes tools over Streamable HTTP (Server-Sent Events + POST), not stdio
- All search logic lives in the database via PostgreSQL functions (`match_chunks`, `list_specs`); the application layer only scores and formats results
- Authentication is token-based with SHA-256 hashing; secrets are never stored in plaintext
- Session state is held in-memory on the server process (not persisted); TTL cleanup runs every 60 seconds
## Layers
- Purpose: Types and pure utility functions shared across both pipeline and server
- Location: `src/shared/`
- Contains: TypeScript interfaces (`SpecChunk`, `SearchResult`, `SpecSummary`, `HybridResult`, `ToolError`, etc.), config loader, spec ID normalizer
- Depends on: Nothing (no internal imports)
- Used by: All other layers
- Purpose: Fetch 3GPP spec PDFs, extract text, chunk by section, embed, and upsert to Supabase
- Location: `src/ingest/`
- Contains: `corpus.ts` (spec registry), `pdf.ts` (fetch + parse), `chunker.ts` (section splitter), `embed.ts` (OpenAI batch embedder), `upsert.ts` (Supabase writer), `index.ts` (orchestrator)
- Depends on: `src/shared/`, Supabase, OpenAI API, pdfjs-dist
- Used by: Run once via `npm run ingest`; not called by the server at runtime
- Purpose: Expose 3GPP search as MCP tools over HTTP to AI clients (e.g. Claude)
- Location: `src/server/`
- Contains: `index.ts` (Express app + MCP session management), `auth.ts` (Bearer token validation), `tools/findSpecClause.ts` (hybrid search), `tools/listSpecs.ts` (corpus inventory), `tools/queryLog.ts` (fire-and-forget audit log)
- Depends on: `src/shared/`, Supabase, OpenAI API
- Used by: MCP clients via HTTP
- Purpose: Storage and search computation (vector similarity + full-text ranking)
- Location: `src/db/schema.sql`
- Contains: `spec_chunks` table (with pgvector embedding column and GENERATED tsvector), `api_keys` table, `query_logs` table, `match_chunks` RPC function, `list_specs` RPC function
- Depends on: PostgreSQL + `vector` extension (pgvector), hosted on Supabase
- Used by: Both the ingest pipeline and the MCP server via `@supabase/supabase-js`
- Purpose: Operational one-off utilities
- Location: `src/scripts/`
- Contains: `create-key.ts` — generates a random API key, hashes it, and inserts the hash into Supabase
- Depends on: `src/shared/config.ts`, `src/server/auth.ts`
## Data Flow
- Session transport map (`transports: Map<string, StreamableHTTPServerTransport>`) and TTL metadata held in process memory
- No persistent session state; reconnection creates a new session
- Database is the only durable store
## Key Abstractions
- Purpose: The unit of storage and search — one section of a spec, with verbatim text and optional embedding
- Examples: `src/shared/types.ts`, written by `src/ingest/upsert.ts`, queried via `match_chunks` RPC
- Pattern: Plain TypeScript interface; embedding field is optional during chunking, filled by `embedChunks()`
- Purpose: Raw DB return type from `match_chunks` RPC, carries both raw scores before fusion
- Examples: `src/shared/types.ts`, consumed in `src/server/tools/findSpecClause.ts`
- Pattern: Extended by `hybridFuse()` which mutates `final_score` in-place
- Purpose: Typed error discriminant returned from tool functions instead of thrown exceptions
- Examples: `src/shared/types.ts`, returned by `findSpecClause()`
- Pattern: `{ error: string; code: 'EMBEDDING_FAILURE' | 'NO_RESULTS' | 'DB_ERROR' }`; checked at call site with `isToolError()`
- Purpose: Static registry of which 3GPP specs to ingest — the source of truth for corpus coverage
- Examples: `src/ingest/corpus.ts`
- Pattern: Exported constant array of `{ specId, release, url }`; adding a spec requires only appending an entry and re-running ingest
## Entry Points
- Location: `src/server/index.ts`
- Triggers: `npm run start` → `node dist/server/index.js`
- Responsibilities: Express HTTP server on `PORT` (default 3000), auth middleware, MCP session lifecycle, tool dispatch
- Location: `src/ingest/index.ts`
- Triggers: `npm run ingest` → `node dist/ingest/index.js`
- Responsibilities: Iterate CORPUS, orchestrate fetch → parse → chunk → embed → upsert, print progress summary
- Location: `src/scripts/create-key.ts`
- Triggers: `npm run create-key -- <user_label>`
- Responsibilities: Generate random token with `3gpp_sk_` prefix, insert SHA-256 hash into Supabase, print token once to stdout
## Error Handling
- Tool functions return `ToolError | SuccessType` — no thrown errors cross module boundaries in server tools
- `isToolError()` type guard in `src/server/index.ts` discriminates at call site
- Ingest pipeline uses `try/catch` per spec with `continue` on failure; partial success is expected and reported in summary
- Auth failures return 401 JSON before reaching tool handlers
- `logQuery()` is fire-and-forget with `.catch()` to prevent query logging from affecting response latency
## Cross-Cutting Concerns
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, or `.github/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
