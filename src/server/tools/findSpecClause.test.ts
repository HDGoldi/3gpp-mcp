import { describe, test, expect, vi, beforeEach } from 'vitest';
import { hybridFuse, findSpecClause } from './findSpecClause.js';
import type { HybridResult } from '../../shared/types.js';

vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    embeddings: {
      create: vi.fn().mockResolvedValue({
        data: [{ embedding: new Array(1536).fill(0) }],
      }),
    },
  })),
}));

function makeResult(overrides: Partial<HybridResult>): HybridResult {
  return {
    id: 'id-1', spec_id: 'TS29274', release: '19.4.0',
    section_number: '7.2.3', section_title: 'Test',
    page_start: 10, verbatim_text: 'test text',
    vector_score: 0.8, kw_score: 0.5, ...overrides,
  };
}

function mockSupabase(rpcData: any[] | null, rpcError: any = null) {
  return {
    rpc: vi.fn().mockResolvedValue({ data: rpcData, error: rpcError }),
  } as any;
}

describe('hybridFuse', () => {
  test('computes final_score = 0.7 * normalized_vector + 0.3 * normalized_kw', () => {
    const results: HybridResult[] = [
      makeResult({ vector_score: 0.9, kw_score: 0.1 }),
      makeResult({ id: 'id-2', vector_score: 0.8, kw_score: 0.5 }),
      makeResult({ id: 'id-3', vector_score: 0.7, kw_score: 0.3 }),
    ];
    const fused = hybridFuse(results);
    // normalized_vec: [1.0, 0.5, 0.0], normalized_kw: [0.0, 1.0, 0.5]
    // final: [0.7, 0.65, 0.15]
    expect(fused[0].final_score).toBeCloseTo(0.7, 5);
    expect(fused[1].final_score).toBeCloseTo(0.65, 5);
    expect(fused[2].final_score).toBeCloseTo(0.15, 5);
  });

  test('all keyword scores = 0 → no division-by-zero', () => {
    const results: HybridResult[] = [
      makeResult({ vector_score: 0.9, kw_score: 0 }),
      makeResult({ id: 'id-2', vector_score: 0.7, kw_score: 0 }),
    ];
    const fused = hybridFuse(results);
    expect(fused.every((r) => !isNaN(r.final_score!))).toBe(true);
    // kw contribution is 0 for all, vec normalized: [1.0, 0.0]
    expect(fused[0].final_score).toBeCloseTo(0.7, 5);
    expect(fused[1].final_score).toBeCloseTo(0.0, 5);
  });

  test('all vector scores identical → no division-by-zero', () => {
    const results: HybridResult[] = [
      makeResult({ vector_score: 0.85, kw_score: 0.5 }),
      makeResult({ id: 'id-2', vector_score: 0.85, kw_score: 0.2 }),
    ];
    const fused = hybridFuse(results);
    expect(fused.every((r) => !isNaN(r.final_score!))).toBe(true);
    // vec contribution is 0 for all, kw normalized: [1.0, 0.0]
    expect(fused[0].final_score).toBeCloseTo(0.3, 5);
    expect(fused[1].final_score).toBeCloseTo(0.0, 5);
  });

  test('empty input → empty output', () => {
    expect(hybridFuse([])).toEqual([]);
  });

  test('single result → final_score = 0', () => {
    const results: HybridResult[] = [makeResult({})];
    const fused = hybridFuse(results);
    expect(fused.length).toBe(1);
    expect(fused[0].final_score).toBe(0);
  });
});

describe('findSpecClause', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('empty query → NO_RESULTS error', async () => {
    const result = await findSpecClause('', 3, mockSupabase([]), 'key');
    expect(result).toHaveProperty('code', 'NO_RESULTS');
  });

  test('topK <= 0 → defaults to 3', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.9, kw_score: 0.5 }),
    ]);
    await findSpecClause('GTPv2-C session handling', 0, sb, 'key');
    expect(sb.rpc).toHaveBeenCalledWith('match_chunks', expect.objectContaining({ match_count: 9 }));
  });

  test('OpenAI embedding failure → EMBEDDING_FAILURE error', async () => {
    const OpenAI = (await import('openai')).default;
    (OpenAI as any).mockImplementationOnce(() => ({
      embeddings: { create: vi.fn().mockRejectedValue(new Error('API down')) },
    }));
    const result = await findSpecClause('test query', 3, mockSupabase([]), 'key');
    expect(result).toHaveProperty('code', 'EMBEDDING_FAILURE');
  });

  test('DB error → DB_ERROR', async () => {
    const sb = mockSupabase(null, { message: 'db fail' });
    const result = await findSpecClause('test query', 3, sb, 'key');
    expect(result).toHaveProperty('code', 'DB_ERROR');
  });

  test('terse query guard: short query triggers _warn', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.9, kw_score: 0.5 }),
    ]);
    const result = await findSpecClause('missing TEID', 3, sb, 'key');
    expect(result).toHaveProperty('_warn');
  });

  test('corpus miss: max vector score < 0.75 sets corpus_miss: true with suggestion', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.6, kw_score: 0.1 }),
    ]);
    const result = await findSpecClause('some obscure query about something', 3, sb, 'key');
    expect(result).not.toHaveProperty('_debug');
    expect(result).toHaveProperty('corpus_miss', true);
    expect(result).toHaveProperty('max_score');
    expect((result as any).max_score).toBeLessThan(0.75);
    expect(result).toHaveProperty('suggestion');
  });

  test('successful search returns results with citation format', async () => {
    const sb = mockSupabase([
      makeResult({ spec_id: 'TS29274', section_number: '7.2.3', release: '19.4.0', vector_score: 0.9, kw_score: 0.5 }),
    ]);
    const result = await findSpecClause('GTPv2-C session handling details', 3, sb, 'key');
    expect(result).toHaveProperty('results');
    const res = (result as any).results[0];
    expect(res.citation).toBe('TS29274 §7.2.3 (Rel-19.4.0)');
    expect(result).toHaveProperty('corpus_miss');
    expect(result).toHaveProperty('max_score');
  });

  test('high-confidence response has corpus_miss: false and no suggestion', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.9, kw_score: 0.5 }),
    ]);
    const result = await findSpecClause('GTPv2-C S-GW Delete Session Request handling', 3, sb, 'key');
    expect(result).toHaveProperty('corpus_miss', false);
    expect(result).toHaveProperty('max_score');
    expect((result as any).max_score).toBeGreaterThanOrEqual(0.75);
    expect(result).not.toHaveProperty('suggestion');
  });

  test('passes filter_spec_id to RPC when spec_id option provided', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.9, kw_score: 0.5 }),
    ]);
    await findSpecClause('GTPv2-C session handling details', 3, sb, 'key', { spec_id: 'TS 29.274' });
    expect(sb.rpc).toHaveBeenCalledWith('match_chunks', expect.objectContaining({
      filter_spec_id: 'TS29274',
      filter_release: null,
    }));
  });

  test('passes filter_release to RPC when release option provided', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.9, kw_score: 0.5 }),
    ]);
    await findSpecClause('GTPv2-C session handling details', 3, sb, 'key', { release: '19.4.0' });
    expect(sb.rpc).toHaveBeenCalledWith('match_chunks', expect.objectContaining({
      filter_spec_id: null,
      filter_release: '19.4.0',
    }));
  });

  test('passes null filters when no options provided', async () => {
    const sb = mockSupabase([
      makeResult({ vector_score: 0.9, kw_score: 0.5 }),
    ]);
    await findSpecClause('GTPv2-C session handling details', 3, sb, 'key');
    expect(sb.rpc).toHaveBeenCalledWith('match_chunks', expect.objectContaining({
      filter_spec_id: null,
      filter_release: null,
    }));
  });
});
