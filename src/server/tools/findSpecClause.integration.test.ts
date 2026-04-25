import { describe, test, expect } from 'vitest';
import type { FindSpecClauseResponse } from '../../shared/types.js';

const hasCredentials = Boolean(process.env.SUPABASE_URL);

describe.skipIf(!hasCredentials)('Integration: findSpecClause', () => {
  test('returns verbatim result with required fields', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const { findSpecClause } = await import('./findSpecClause.js');

    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const result = await findSpecClause(
      'S-GW behavior on Delete Session Request with missing TEID',
      3,
      supabase,
      process.env.OPENAI_API_KEY!,
    );

    // Should not be a ToolError
    expect(result).not.toHaveProperty('code');

    const r = result as FindSpecClauseResponse;
    expect(r.results.length).toBeGreaterThan(0);
    expect(typeof r.corpus_miss).toBe('boolean');
    expect(typeof r.max_score).toBe('number');

    // Verify result shape
    const firstResult = r.results[0];
    expect(firstResult).toHaveProperty('spec_id');
    expect(firstResult).toHaveProperty('release');
    expect(firstResult).toHaveProperty('section_number');
    expect(firstResult).toHaveProperty('page_start');
    expect(firstResult).toHaveProperty('verbatim_text');
    expect(firstResult.verbatim_text.length).toBeGreaterThan(10);
    expect(firstResult).toHaveProperty('citation');
  });

  test('spec_id filter scopes results to specific spec', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const { findSpecClause } = await import('./findSpecClause.js');

    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const result = await findSpecClause(
      'GTPv2-C session management procedures',
      5,
      supabase,
      process.env.OPENAI_API_KEY!,
      { spec_id: 'TS29274' },
    );

    expect(result).not.toHaveProperty('code');
    const r = result as FindSpecClauseResponse;
    // All results should be from TS29274
    for (const res of r.results) {
      expect(res.spec_id).toBe('TS29274');
    }
  });
});
