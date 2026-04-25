import { describe, test, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// RED phase — getSpecSection.ts does not exist yet; these tests will fail until GREEN phase

// We import lazily after the implementation file exists; for the RED phase,
// the import will fail which is expected TDD behavior. We use a dynamic import
// inside each test so the test suite itself can be collected.

function mockSupabase(data: any[] | null, error: any = null) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    like: vi.fn().mockReturnThis(),
    ilike: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data, error }),
  };
  return { from: vi.fn().mockReturnValue(chain) } as any;
}

function makeChunk(overrides: Record<string, unknown> = {}) {
  return {
    spec_id: 'TS29274',
    release: '19.4.0',
    section_number: '7.2.3',
    section_title: 'Delete Session Request',
    page_start: 42,
    verbatim_text: 'The S-GW shall...',
    ...overrides,
  };
}

describe('getSpecSection', () => {
  test('Test 1: returns matching chunks when section exists', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    const rows = [
      makeChunk({ section_number: '7.2' }),
      makeChunk({ section_number: '7.2.1' }),
      makeChunk({ section_number: '7.2.2' }),
    ];
    const sb = mockSupabase(rows);
    const result = await getSpecSection('TS29274', '19.4.0', '7.2', sb);

    expect(result).not.toHaveProperty('code');
    const r = result as any;
    expect(r.results).toHaveLength(3);
    expect(r.results[0]).toHaveProperty('spec_id', 'TS29274');
    expect(r.results[0]).toHaveProperty('release', '19.4.0');
    expect(r.results[0]).toHaveProperty('section_number', '7.2');
    expect(r.results[0]).toHaveProperty('verbatim_text', 'The S-GW shall...');
    expect(r.results[0]).toHaveProperty('citation');
    expect(r.results[0]).toHaveProperty('page_start', 42);
    expect(r.results[0]).toHaveProperty('score', 1.0);
  });

  test('Test 2: returns ToolError with code NOT_FOUND when no chunks match', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    const sb = mockSupabase([]);
    const result = await getSpecSection('TS29274', '19.4.0', '99.99', sb);

    expect(result).toHaveProperty('code', 'NOT_FOUND');
  });

  test('Test 3: NOT_FOUND error message suggests find_spec_clause and list_specs as fallbacks', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    const sb = mockSupabase([]);
    const result = await getSpecSection('TS29274', '19.4.0', '99.99', sb) as any;

    expect(result.error).toContain('find_spec_clause');
    expect(result.error).toContain('list_specs');
  });

  test('Test 4: returns ToolError with code DB_ERROR when supabase query fails', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    const sb = mockSupabase(null, { message: 'connection timeout' });
    const result = await getSpecSection('TS29274', '19.4.0', '7.2', sb);

    expect(result).toHaveProperty('code', 'DB_ERROR');
  });

  test('Test 5: truncates to 10 results with truncated:true and note when more than 10 match', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    // Return 11 rows to trigger truncation
    const rows = Array.from({ length: 11 }, (_, i) =>
      makeChunk({ section_number: `7.${i + 1}` }),
    );
    const sb = mockSupabase(rows);
    const result = await getSpecSection('TS29274', '19.4.0', '7', sb) as any;

    expect(result).not.toHaveProperty('code');
    expect(result.results).toHaveLength(10);
    expect(result.truncated).toBe(true);
    expect(result.note).toBeDefined();
    expect(typeof result.note).toBe('string');
  });

  test('Test 6: calls normalizeSpecId on spec_id input — supabase .eq called with normalized value', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    const rows = [makeChunk()];
    const sb = mockSupabase(rows);
    // Pass denormalized spec_id: "TS 29.274" → should normalize to "TS29274"
    await getSpecSection('TS 29.274', '19.4.0', '7.2.3', sb);

    const chain = sb.from.mock.results[0].value;
    expect(chain.eq).toHaveBeenCalledWith('spec_id', 'TS29274');
  });

  test('Test 7: citation format matches pattern: spec_id §section_number (Rel-release)', async () => {
    const { getSpecSection } = await import('./getSpecSection.js');
    const rows = [makeChunk({ spec_id: 'TS29274', section_number: '7.2.3', release: '19.4.0' })];
    const sb = mockSupabase(rows);
    const result = await getSpecSection('TS29274', '19.4.0', '7.2.3', sb) as any;

    expect(result.results[0].citation).toBe('TS29274 §7.2.3 (Rel-19.4.0)');
  });

  test('Test 8: does not import OpenAI', () => {
    const source = readFileSync('src/server/tools/getSpecSection.ts', 'utf8');
    expect(source).not.toContain('openai');
    expect(source).not.toContain('OpenAI');
  });
});
