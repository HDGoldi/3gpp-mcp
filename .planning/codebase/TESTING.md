# Testing Patterns

**Analysis Date:** 2026-04-24

## Test Framework

**Runner:**
- Vitest 3.x
- Config: `vitest.config.ts` (minimal — only `globals: true` enabled)

**Assertion Library:**
- Vitest built-in (`expect`)

**Run Commands:**
```bash
npm test              # Run all tests once (vitest run)
npm run test:watch    # Watch mode (vitest)
```

No coverage command is configured in `package.json`. Coverage must be run manually with `vitest run --coverage`.

## Test File Organization

**Location:**
- Co-located with source: test files live in the same directory as the module under test
- Pattern: `src/ingest/chunker.ts` → `src/ingest/chunker.test.ts`

**Naming:**
- `<module>.test.ts` — always `.test.ts` suffix, never `.spec.ts`

**Structure:**
```
src/
├── ingest/
│   ├── chunker.ts
│   ├── chunker.test.ts
│   ├── embed.ts
│   ├── embed.test.ts
│   ├── pdf.ts
│   └── pdf.test.ts
├── server/
│   ├── auth.ts
│   ├── auth.test.ts
│   └── tools/
│       ├── findSpecClause.ts
│       ├── findSpecClause.test.ts
│       ├── queryLog.ts
│       └── queryLog.test.ts
└── shared/
    ├── normalize.ts
    └── normalize.test.ts
```

**Untested modules:**
- `src/ingest/upsert.ts` — no test file
- `src/ingest/corpus.ts` — no test file
- `src/server/index.ts` — no test file
- `src/server/tools/listSpecs.ts` — no test file
- `src/scripts/create-key.ts` — no test file

## Test Structure

**Suite Organization:**
```typescript
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { functionUnderTest } from './module.js';

describe('functionUnderTest', () => {
  test('specific behavior description', () => {
    // arrange
    // act
    // assert
  });
});
```

**Patterns:**
- One `describe` block per exported function under test. When a file exports two testable functions, each gets its own `describe` block (e.g., `auth.test.ts` has `describe('hashToken')`, `describe('extractBearerToken')`, `describe('validateToken')`).
- Test names are written as behavior assertions: `'returns SHA-256 hex digest'`, `'batches chunks in groups of 100'`, `'retries on failure then succeeds'`
- Arrow notation used in test names to show transformation: `'"TS 29.274" → "TS29274"'`
- `beforeEach` used to reset mocks and set up fresh state; `afterEach` used to restore globals
- No shared state between tests except for module-level mock references

## Mocking

**Framework:** `vi` (Vitest's built-in mock utilities)

**Module mocking — external packages:**
```typescript
// Mock entire npm module at the top of the test file
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    embeddings: {
      create: vi.fn().mockResolvedValue({
        data: [{ embedding: new Array(1536).fill(0) }],
      }),
    },
  })),
}));
```
Used in: `src/ingest/embed.test.ts`, `src/server/tools/findSpecClause.test.ts`

**Inline spy mocks — for injected dependencies:**
```typescript
// Build a minimal fake object matching the interface
const supabase = {
  from: vi.fn().mockReturnValue({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { id: 'uuid-1', revoked_at: null }, error: null }),
  }),
} as any;
```
Used in: `src/server/auth.test.ts`, `src/server/tools/queryLog.test.ts`

**globalThis patching — for browser/Node globals:**
```typescript
// Save and restore in afterEach
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

// Override per-test
globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: () => Promise.resolve(buf) }) as any;
```
Used in: `src/ingest/pdf.test.ts`

**Fake timers:**
```typescript
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); });
```
Used in: `src/ingest/pdf.test.ts` to control retry delays

**Mock reset pattern:**
```typescript
beforeEach(() => {
  vi.clearAllMocks();
  mockCreate.mockImplementation(({ input }: { input: string[] }) => ({
    data: input.map(() => ({ embedding: new Array(1536).fill(0.1) })),
  }));
});
```

**What to Mock:**
- All external HTTP calls (`fetch`, OpenAI SDK)
- All Supabase client calls (injected as `as any` fakes)
- Any retry-delay timers when testing retry logic

**What NOT to Mock:**
- Pure utility functions (`normalizeSpecId`, `hybridFuse`, `hashToken`, `extractBearerToken`) — tested directly with real inputs
- Node built-ins like `crypto` — tested against known outputs

## Fixtures and Factories

**Test Data — factory functions:**
```typescript
// Minimal valid object factory with typed overrides
function makeChunk(id: string): SpecChunk {
  return {
    id, spec_id: 'TS29274', release: '19.4.0',
    section_number: '7.1', section_title: 'Test',
    page_start: 1, verbatim_text: `text for ${id}`,
  };
}

function makeResult(overrides: Partial<HybridResult>): HybridResult {
  return {
    id: 'id-1', spec_id: 'TS29274', release: '19.4.0',
    section_number: '7.2.3', section_title: 'Test',
    page_start: 10, verbatim_text: 'test text',
    vector_score: 0.8, kw_score: 0.5, ...overrides,
  };
}

// Page builder helper for chunker tests
function makePage(pageNumber: number, items: { text: string; fontSize: number }[]): ParsedPage {
  return { pageNumber, items };
}

// Body text generator
function bodyItems(wordCount: number, fontSize: number): { text: string; fontSize: number }[] { ... }
```

**Location:** All factories are defined inline at the top of each test file. No shared fixtures directory.

**Supabase mock factory:**
```typescript
function mockSupabase(rpcData: any[] | null, rpcError: any = null) {
  return {
    rpc: vi.fn().mockResolvedValue({ data: rpcData, error: rpcError }),
  } as any;
}
```

## Coverage

**Requirements:** None enforced (no coverage threshold configured)

**View Coverage:**
```bash
npx vitest run --coverage
```

## Test Types

**Unit Tests:**
- All 7 test files are unit tests
- Scope: one exported function (or tightly related group) per `describe` block
- No I/O, no network, no real database calls

**Integration Tests:**
- Not present

**E2E Tests:**
- Not present

## Common Patterns

**Async Testing:**
```typescript
// Await async functions directly in test body
test('populates embedding field on each chunk', async () => {
  const chunks = [makeChunk('a'), makeChunk('b')];
  const result = await embedChunks(chunks, 'key');
  expect(result[0].embedding).toBeDefined();
});

// Test rejection with rejects.toThrow
test('throws descriptive error on OpenAI failure', async () => {
  mockCreate.mockRejectedValue(new Error('rate limit'));
  await expect(embedChunks(chunks, 'key')).rejects.toThrow('batch 1');
});
```

**Error Testing:**
```typescript
// Tool errors: check returned error code rather than thrown exception
test('empty query → NO_RESULTS error', async () => {
  const result = await findSpecClause('', 3, mockSupabase([]), 'key');
  expect(result).toHaveProperty('code', 'NO_RESULTS');
});

// Fire-and-forget: use short setTimeout to yield to the microtask queue
test('does not throw on insert error (fire-and-forget)', async () => {
  expect(() => logQuery(supabase, 'test', null, false, 'key-1')).not.toThrow();
  await new Promise((r) => setTimeout(r, 10));
});
```

**Floating-point assertions:**
```typescript
// Use toBeCloseTo with precision argument for score math
expect(fused[0].final_score).toBeCloseTo(0.7, 5);
```

**Boundary / guard testing:**
```typescript
// Division-by-zero guards explicitly tested
test('all keyword scores = 0 → no division-by-zero', () => {
  const fused = hybridFuse(results);
  expect(fused.every((r) => !isNaN(r.final_score!))).toBe(true);
});
```

---

*Testing analysis: 2026-04-24*
