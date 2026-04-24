import { describe, test, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { hashToken, extractBearerToken, validateToken } from './auth.js';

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
