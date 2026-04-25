import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { hashToken, extractBearerToken, validateToken, validateTokenCached } from './auth.js';

describe('hashToken', () => {
  test('returns SHA-256 hex digest', () => {
    const token = 'test-token-123';
    const expected = createHash('sha256').update(token).digest('hex');
    expect(hashToken(token)).toBe(expected);
  });

  test('same input → same output (deterministic)', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
  });
});

describe('extractBearerToken', () => {
  test('valid "Bearer xxx" → returns xxx', () => {
    expect(extractBearerToken('Bearer my-token')).toBe('my-token');
  });

  test('missing header → returns null', () => {
    expect(extractBearerToken(undefined)).toBeNull();
  });

  test('malformed "Basic xxx" → returns null', () => {
    expect(extractBearerToken('Basic abc123')).toBeNull();
  });

  test('empty string → returns null', () => {
    expect(extractBearerToken('')).toBeNull();
  });
});

describe('validateToken', () => {
  test('valid active token → { valid: true, keyId }', async () => {
    const supabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { id: 'uuid-1', revoked_at: null }, error: null }),
      }),
    } as any;
    const result = await validateToken('my-token', supabase);
    expect(result).toEqual({ valid: true, keyId: 'uuid-1' });
  });

  test('valid token with revoked_at set → { valid: false }', async () => {
    const supabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { id: 'uuid-1', revoked_at: '2026-01-01' }, error: null }),
      }),
    } as any;
    const result = await validateToken('my-token', supabase);
    expect(result).toEqual({ valid: false });
  });

  test('unknown token → { valid: false }', async () => {
    const supabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: { message: 'not found' } }),
      }),
    } as any;
    const result = await validateToken('unknown-token', supabase);
    expect(result).toEqual({ valid: false });
  });
});

describe('validateTokenCached', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('Test 6: cache miss calls supabase and returns result', async () => {
    const fromFn = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 'uuid-cache-1', revoked_at: null }, error: null }),
    });
    const supabase = { from: fromFn } as any;

    const result = await validateTokenCached('token-miss-1', supabase);
    expect(result).toEqual({ valid: true, keyId: 'uuid-cache-1' });
    expect(fromFn).toHaveBeenCalledTimes(1);
  });

  test('Test 7: second call with same token does NOT call supabase.from (cache hit)', async () => {
    const fromFn = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 'uuid-cache-2', revoked_at: null }, error: null }),
    });
    const supabase = { from: fromFn } as any;

    await validateTokenCached('token-hit-2', supabase);
    const result = await validateTokenCached('token-hit-2', supabase);

    expect(result).toEqual({ valid: true, keyId: 'uuid-cache-2' });
    // DB should only have been called once (first call); second is served from cache
    expect(fromFn).toHaveBeenCalledTimes(1);
  });

  test('Test 8: after 5 minutes, same token re-queries supabase (cache expired)', async () => {
    const fromFn = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 'uuid-cache-3', revoked_at: null }, error: null }),
    });
    const supabase = { from: fromFn } as any;

    await validateTokenCached('token-expiry-3', supabase);
    expect(fromFn).toHaveBeenCalledTimes(1);

    // Advance past TTL (5 minutes)
    vi.advanceTimersByTime(5 * 60 * 1000);

    await validateTokenCached('token-expiry-3', supabase);
    // Should have called supabase again after expiry
    expect(fromFn).toHaveBeenCalledTimes(2);
  });

  test('Test 9: invalid token result is also cached (valid: false cached, second call skips DB)', async () => {
    const fromFn = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: { message: 'not found' } }),
    });
    const supabase = { from: fromFn } as any;

    const result1 = await validateTokenCached('token-invalid-4', supabase);
    expect(result1).toEqual({ valid: false });
    expect(fromFn).toHaveBeenCalledTimes(1);

    const result2 = await validateTokenCached('token-invalid-4', supabase);
    expect(result2).toEqual({ valid: false });
    // Second call must NOT hit DB — served from cache
    expect(fromFn).toHaveBeenCalledTimes(1);
  });
});
