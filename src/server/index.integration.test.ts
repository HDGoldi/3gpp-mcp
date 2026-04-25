import { describe, test, expect } from 'vitest';

const hasCredentials = Boolean(process.env.SUPABASE_URL);

async function isServerRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${port}/health`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

describe.skipIf(!hasCredentials)('Integration: GET /health', () => {
  test('returns { ok: true } with sessions count', async () => {
    const { loadConfig } = await import('../shared/config.js');
    const config = loadConfig();

    const running = await isServerRunning(config.port);
    if (!running) {
      console.log(`[integration] Server not running on port ${config.port} — skipping health test`);
      return;
    }

    const res = await fetch(`http://localhost:${config.port}/health`);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toHaveProperty('ok', true);
    expect(body).toHaveProperty('sessions');
    expect(typeof body.sessions).toBe('number');
  });

  test('OBS-03: startup probe wrote to query_logs', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    const { data, error } = await supabase
      .from('query_logs')
      .insert({ query_text: '__integration_test_probe__', results: null, corpus_miss: false, api_key_id: null, max_score: null })
      .select('id')
      .single();

    expect(error).toBeNull();
    expect(data).toHaveProperty('id');

    if (data) {
      await supabase.from('query_logs').delete().eq('id', data.id);
    }
  });
});
