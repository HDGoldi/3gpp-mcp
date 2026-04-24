# Coding Conventions

**Analysis Date:** 2026-04-24

## Naming Patterns

**Files:**
- kebab-case for all filenames: `chunker.ts`, `findSpecClause.ts`, `queryLog.ts`
- Test files co-located with source, suffixed `.test.ts`: `chunker.test.ts`, `auth.test.ts`
- Entry points named `index.ts`

**Functions:**
- camelCase for all exported functions: `embedChunks`, `chunkBySection`, `findSpecClause`, `logQuery`, `validateToken`, `extractBearerToken`, `normalizeSpecId`
- async functions are `async` at function declaration level, not wrapped in callbacks
- Helper/internal functions are camelCase, unexported: `bodyFontSize`, `tokenCount`, `splitLongChunk`, `makeChunk`, `makePage`, `bodyItems`

**Variables:**
- camelCase for local variables: `batchSize`, `topK`, `apiKeyId`, `corpusMiss`
- SCREAMING_SNAKE_CASE for module-level constants: `HEADING_RE`, `MIN_TOKENS`, `MAX_TOKENS`, `SPLIT_TARGET`, `OVERLAP`, `TOOL_DESCRIPTIONS`, `PARAM_DESCRIPTIONS`, `ERROR_MESSAGES`

**Types / Interfaces:**
- PascalCase for all interfaces and type aliases: `SpecChunk`, `SearchResult`, `ParsedPage`, `RawChunk`, `HybridResult`, `ToolError`, `Config`, `ApiKey`, `QueryLog`
- Interface names are nouns, never prefixed with `I`
- `type` keyword used only for discriminated unions and mapped types; `interface` for object shapes

**Database fields:**
- snake_case for all fields that map to DB columns, even inside TypeScript interfaces: `spec_id`, `key_hash`, `verbatim_text`, `corpus_miss`, `api_key_id`, `page_start`

## Code Style

**Formatting:**
- No formatter config found (no `.prettierrc`, `biome.json`, or `eslint.config.*`)
- Consistent 2-space indentation throughout all files
- Single quotes for strings throughout
- Trailing commas in multi-line objects and arrays
- Arrow functions used for callbacks, not `function` keyword

**TypeScript strictness:**
- `strict: true` in `tsconfig.json` — all strict checks enabled
- `esModuleInterop: true` — allows `import X from 'module'` for CommonJS modules
- `target: ES2022`, `module: Node16`, `moduleResolution: Node16`
- Non-null assertions (`!`) used sparingly only after explicit guards

## Import Organization

**Order (observed pattern):**
1. Node built-ins with `node:` prefix: `import { createHash } from 'node:crypto'`
2. Third-party packages: `import OpenAI from 'openai'`, `import { createClient } from '@supabase/supabase-js'`
3. Internal shared modules: `import type { SpecChunk } from '../shared/types.js'`
4. Internal sibling modules: `import { normalizeSpecId } from '../shared/normalize.js'`

**Import rules:**
- Always use `.js` extension for local imports (required by Node16 module resolution): `'./auth.js'`, `'../shared/types.js'`
- `import type` used for type-only imports: `import type { SupabaseClient } from '@supabase/supabase-js'`
- No barrel/index re-exports; each module is imported directly

**Path Aliases:**
- None configured. All imports use relative paths.

## Error Handling

**Patterns:**
- Functions that can fail return typed union: `Promise<FindSpecClauseResponse | ToolError>` — callers check the type, never throw on expected errors
- Unexpected errors (infra failures, upsert failures) throw `new Error(message)` with a descriptive message including the original cause: `throw new Error(\`OpenAI embedding failed on batch ${batchIndex}: ${err instanceof Error ? err.message : err}\`)`
- `try/catch` used at the boundary level; inner helpers are allowed to throw; outer callers catch and wrap
- `err instanceof Error ? err.message : err` pattern used when wrapping unknown catch values
- Fire-and-forget async operations (e.g., `logQuery`) use `.then(...).catch(...)` chains rather than `await`, to avoid blocking the response path; errors are logged but not surfaced: `src/server/tools/queryLog.ts`
- Auth failures return `{ valid: false }` rather than throwing: `src/server/auth.ts`

## Logging

**Framework:** `console` (no logging library)

**Patterns:**
- `console.log` for operational info and progress: `[chunker] duplicate section_number ...`
- `console.error` for non-fatal errors that should not stop execution
- Log prefixes use module name in brackets: `[chunker]`, `${label}:`
- Structured progress format in ingest pipeline: `[n/total] specId Rel-x: step → step • done (Xs)`
- No structured JSON logging

## Comments

**When to Comment:**
- Inline comments mark architectural decisions or non-obvious rules: `// Fire-and-forget — don't block the response`, `// De-duplication guard`, `// Chunk guard: discard tiny chunks`
- Short inline suffix comments label code sections: `// C1: Parse JSON request bodies`, `// M4: Session TTL cleanup (30 min)`
- Numeric/letter prefixed markers (`C1`, `C2`, `M4`) used sparingly on critical middleware lines

**JSDoc:**
- Used only on exported utility functions where the transformation rule is non-obvious: `src/shared/normalize.ts` has a JSDoc block showing input/output examples
- Not used on most exported functions

## Function Design

**Size:** Functions are kept small and single-purpose. The largest function (`splitLongChunk` in `src/ingest/chunker.ts`) is ~80 lines and handles recursive splitting logic with clear comments.

**Parameters:**
- Dependency injection over global singletons: `supabase` and `openaiApiKey` are always passed as parameters to tool functions rather than imported as globals
- Optional callback parameters use `?`: `onRetry?: (attempt: number, err: Error) => void`

**Return Values:**
- Async functions that produce data return typed results directly: `Promise<SpecChunk[]>`, `Promise<SearchResult[]>`
- Side-effect-only async functions return `Promise<void>`: `upsertChunks`
- Synchronous utility functions return plain values with no wrapping: `normalizeSpecId`, `hashToken`, `extractBearerToken`

## Module Design

**Exports:**
- Only named exports — no default exports except where required by external APIs
- `src/ingest/index.ts` is a script entry point, not a re-export barrel; it calls `main()` directly
- Each module exports only what it needs to expose; internal helpers are not exported

**Barrel Files:**
- Not used. Consumers import directly from the module that owns the function.

---

*Convention analysis: 2026-04-24*
