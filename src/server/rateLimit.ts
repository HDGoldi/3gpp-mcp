import type { Request, Response, NextFunction } from 'express';

const RATE_LIMIT = 60;
const WINDOW_MS = 60_000;

interface WindowEntry {
  count: number;
  windowStart: number;
}

const rateLimitMap = new Map<string, WindowEntry>();

export function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const keyId = res.locals.keyId as string;
  const now = Date.now();
  const entry = rateLimitMap.get(keyId);

  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    rateLimitMap.set(keyId, { count: 1, windowStart: now });
    next();
    return;
  }

  if (entry.count >= RATE_LIMIT) {
    const retryAfter = Math.ceil((entry.windowStart + WINDOW_MS - now) / 1000);
    res
      .status(429)
      .set('Retry-After', String(retryAfter))
      .json({ error: 'Rate limit exceeded. 60 req/min per key.', retry_after: retryAfter });
    return;
  }

  entry.count += 1;
  next();
}
