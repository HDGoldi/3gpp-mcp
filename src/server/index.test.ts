import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock external dependencies before importing the module
vi.mock('../shared/config.js', () => ({
  loadConfig: () => ({
    supabaseUrl: 'http://localhost:54321',
    supabaseServiceKey: 'test-service-key',
    openaiApiKey: 'test-openai-key',
    port: 0,
  }),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id: 'uuid-1', revoked_at: null }, error: null }),
      insert: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
    }),
    rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
  }),
}));

// Mock auth so Bearer token always validates (for the session cap test)
vi.mock('./auth.js', () => ({
  extractBearerToken: (header: string | undefined) => {
    if (!header) return null;
    const match = header.match(/^Bearer\s+(.+)$/i);
    return match ? match[1] : null;
  },
  validateToken: vi.fn().mockResolvedValue({ valid: true, keyId: 'uuid-1' }),
  validateTokenCached: vi.fn().mockResolvedValue({ valid: true, keyId: 'uuid-1' }),
  hashToken: (t: string) => t,
}));

// Mock rateLimit so it never blocks
vi.mock('./rateLimit.js', () => ({
  rateLimitMiddleware: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

describe('AUTH-03: Session cap', () => {
  test('returns 503 when transports.size >= MAX_SESSIONS', async () => {
    const { app, transports, MAX_SESSIONS } = await import('./index.js');

    // Fill transports to capacity
    for (let i = 0; i < MAX_SESSIONS; i++) {
      transports.set(`session-${i}`, {} as any);
    }

    // Send a POST /mcp request without a session ID (new session attempt)
    const { default: request } = await import('supertest');
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer test-token-valid')
      .send({});

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'Server at capacity. Try again later.' });

    // Clean up
    transports.clear();
  });

  test('does NOT return 503 when transports.size < MAX_SESSIONS', async () => {
    const { app, transports } = await import('./index.js');

    // Ensure transports is empty
    transports.clear();

    const { default: request } = await import('supertest');
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer test-token-valid')
      .send({});

    // Should not be 503 (session cap not hit)
    expect(res.status).not.toBe(503);

    transports.clear();
  });
});
