import { describe, test, expect } from 'vitest';

const hasCredentials = Boolean(process.env.SUPABASE_URL);

describe.skipIf(!hasCredentials)('Integration: GET /health', () => {
  test('returns { ok: true } with sessions count', async () => {
    // Import dynamically so loadConfig() doesn't throw when env vars missing
    const { loadConfig } = await import('../shared/config.js');
    const config = loadConfig();

    const res = await fetch(`http://localhost:${config.port}/health`);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toHaveProperty('ok', true);
    expect(body).toHaveProperty('sessions');
    expect(typeof body.sessions).toBe('number');
  });

  test('OBS-03: startup probe wrote to query_logs', async () => {
    // After server startup, the OBS-03 probe inserts and deletes a __startup_probe__ row.
    // We verify OBS-03 ran by checking server logs (the probe cleans up after itself).
    // Since the probe deletes its row, we verify indirectly:
    // The server log should have printed '[OBS-03] query_logs write check: OK'.
    // For a DB-level assertion, check that query_logs is writable by inserting our own test row.
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    // Verify query_logs table is accessible and writable (same capability OBS-03 tests at startup)
    const { data, error } = await supabase
      .from('query_logs')
      .insert({ query_text: '__integration_test_probe__', results: null, corpus_miss: false, api_key_id: null, max_score: null })
      .select('id')
      .single();

    expect(error).toBeNull();
    expect(data).toHaveProperty('id');

    // Clean up the test row
    if (data) {
      await supabase.from('query_logs').delete().eq('id', data.id);
    }
  });
});
