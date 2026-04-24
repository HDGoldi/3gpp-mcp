import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchPdf } from './pdf.js';

describe('fetchPdf', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  test('successful fetch returns ArrayBuffer', async () => {
    const buf = new ArrayBuffer(8);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(buf),
    }) as any;

    const result = await fetchPdf('https://example.com/spec.pdf');
    expect(result).toBe(buf);
  });

  test('retries on failure then succeeds', async () => {
    const buf = new ArrayBuffer(8);
    const onRetry = vi.fn();
    globalThis.fetch = vi.fn()
      .mockRejectedValueOnce(new Error('fail 1'))
      .mockRejectedValueOnce(new Error('fail 2'))
      .mockResolvedValueOnce({ ok: true, arrayBuffer: () => Promise.resolve(buf) }) as any;

    const result = await fetchPdf('https://example.com/spec.pdf', onRetry);
    expect(result).toBe(buf);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error));
    expect(onRetry).toHaveBeenCalledWith(2, expect.any(Error));
  });

  test('throws after 3 failures', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('always fail')) as any;

    await expect(fetchPdf('https://example.com/spec.pdf')).rejects.toThrow('always fail');
  });
});
