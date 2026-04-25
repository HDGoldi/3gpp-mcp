import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, NextFunction } from 'express';

// Typed mock response — avoids TypeScript property-access errors on the inline object
interface MockResponse {
  locals: { keyId: string };
  _status: number;
  _headers: Record<string, string>;
  _body: unknown;
  status: (code: number) => MockResponse;
  set: (header: string, value: string) => MockResponse;
  json: (body: unknown) => MockResponse;
}

// Inline helper to build minimal req/res/next mocks
function makeMocks(keyId: string) {
  const req = {} as Request;
  const res: MockResponse = {
    locals: { keyId },
    _status: 200,
    _headers: {},
    _body: null,
    status(code: number) {
      this._status = code;
      return this;
    },
    set(header: string, value: string) {
      this._headers[header] = value;
      return this;
    },
    json(body: unknown) {
      this._body = body;
      return this;
    },
  };
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next };
}

describe('rateLimitMiddleware', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('Test 1: First 60 requests with same keyId all call next()', async () => {
    // Import after fake timers are active
    const { rateLimitMiddleware } = await import('./rateLimit.js');

    for (let i = 0; i < 60; i++) {
      const { req, res, next } = makeMocks('key-a');
      rateLimitMiddleware(req, res as any, next);
      expect(next).toHaveBeenCalled();
    }
  });

  test('Test 2: 61st request returns 429 with correct body', async () => {
    const { rateLimitMiddleware } = await import('./rateLimit.js');

    for (let i = 0; i < 60; i++) {
      const { req, res, next } = makeMocks('key-b');
      rateLimitMiddleware(req, res as any, next);
    }

    const { req, res, next } = makeMocks('key-b');
    rateLimitMiddleware(req, res as any, next);

    expect(res._status).toBe(429);
    expect((res._body as any).error).toBe('Rate limit exceeded. 60 req/min per key.');
    expect(typeof (res._body as any).retry_after).toBe('number');
    expect(next).not.toHaveBeenCalled();
  });

  test('Test 3: 61st request sets Retry-After header to a number string', async () => {
    const { rateLimitMiddleware } = await import('./rateLimit.js');

    for (let i = 0; i < 60; i++) {
      const { req, res, next } = makeMocks('key-c');
      rateLimitMiddleware(req, res as any, next);
    }

    const { req, res, next } = makeMocks('key-c');
    rateLimitMiddleware(req, res as any, next);

    const retryAfterValue = res._headers['Retry-After'];
    expect(typeof retryAfterValue).toBe('string');
    expect(Number.isFinite(Number(retryAfterValue))).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  test('Test 4: After window expires, counter resets and next request succeeds', async () => {
    const { rateLimitMiddleware } = await import('./rateLimit.js');

    // Exhaust window
    for (let i = 0; i < 60; i++) {
      const { req, res, next } = makeMocks('key-d');
      rateLimitMiddleware(req, res as any, next);
    }

    // Confirm 61st is rejected
    {
      const { req, res, next } = makeMocks('key-d');
      rateLimitMiddleware(req, res as any, next);
      expect(res._status).toBe(429);
    }

    // Advance past window
    vi.advanceTimersByTime(60_000);

    // Next request should pass (new window)
    const { req, res, next } = makeMocks('key-d');
    rateLimitMiddleware(req, res as any, next);
    expect(next).toHaveBeenCalled();
  });

  test('Test 5: Different keyIds have independent counters', async () => {
    const { rateLimitMiddleware } = await import('./rateLimit.js');

    // Exhaust key-e
    for (let i = 0; i < 60; i++) {
      const { req, res, next } = makeMocks('key-e');
      rateLimitMiddleware(req, res as any, next);
    }

    // key-f has its own counter and should still pass
    const { req, res, next } = makeMocks('key-f');
    rateLimitMiddleware(req, res as any, next);
    expect(next).toHaveBeenCalled();
  });
});
