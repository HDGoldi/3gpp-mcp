import { describe, test, expect, vi } from 'vitest';
import { logQuery } from './queryLog.js';

describe('logQuery', () => {
  test('inserts into query_logs with correct fields including max_score', async () => {
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    const supabase = {
      from: vi.fn().mockReturnValue({ insert: insertMock }),
    } as any;

    logQuery(supabase, 'test query', null, false, 'key-1', 0.85);

    // Wait for the fire-and-forget promise
    await new Promise((r) => setTimeout(r, 10));

    expect(supabase.from).toHaveBeenCalledWith('query_logs');
    expect(insertMock).toHaveBeenCalledWith({
      query_text: 'test query',
      results: null,
      corpus_miss: false,
      api_key_id: 'key-1',
      max_score: 0.85,
    });
  });

  test('does not throw on insert error (fire-and-forget)', async () => {
    const insertMock = vi.fn().mockResolvedValue({ error: { message: 'insert failed' } });
    const supabase = {
      from: vi.fn().mockReturnValue({ insert: insertMock }),
    } as any;

    expect(() => logQuery(supabase, 'test', null, false, 'key-1', null)).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
  });
});
