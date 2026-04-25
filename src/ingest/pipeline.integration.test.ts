import { describe, test, expect } from 'vitest';

const hasCredentials = Boolean(process.env.SUPABASE_URL);

describe.skipIf(!hasCredentials)('Integration: ingestion pipeline', () => {
  test('3 validation specs have chunk counts in [50, 1000]', async () => {
    const { createClient } = await import('@supabase/supabase-js');

    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const specs = ['TS29274', 'TS29060', 'TS29272'];

    for (const specId of specs) {
      const { count: exactCount, error } = await supabase
        .from('spec_chunks')
        .select('*', { count: 'exact', head: true })
        .eq('spec_id', specId);

      expect(error).toBeNull();
      expect(exactCount).toBeGreaterThanOrEqual(50);
      expect(exactCount).toBeLessThanOrEqual(1000);
    }
  }, 30_000); // 30s timeout -- DB queries may be slow
});
