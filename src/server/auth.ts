import { createHash } from 'node:crypto';
import { SupabaseClient } from '@supabase/supabase-js';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// AUTH-02: In-memory token cache with 5-min TTL — cache key is SHA-256 hash (never raw token)
interface CacheEntry {
  valid: boolean;
  keyId?: string;
  expiry: number;
}

const TTL_MS = 5 * 60 * 1000;
const tokenCache = new Map<string, CacheEntry>();

export async function validateTokenCached(
  token: string,
  supabase: SupabaseClient,
): Promise<{ valid: boolean; keyId?: string }> {
  const hash = hashToken(token);
  const cached = tokenCache.get(hash);
  if (cached && Date.now() < cached.expiry) {
    return { valid: cached.valid, keyId: cached.keyId };
  }
  if (cached) tokenCache.delete(hash); // expired — evict
  const result = await validateToken(token, supabase);
  tokenCache.set(hash, { ...result, expiry: Date.now() + TTL_MS });
  return result;
}

export async function validateToken(
  token: string,
  supabase: SupabaseClient
): Promise<{ valid: boolean; keyId?: string }> {
  const hash = hashToken(token);
  const { data, error } = await supabase
    .from('api_keys')
    .select('id, revoked_at')
    .eq('key_hash', hash)
    .single();

  if (error || !data) return { valid: false };
  if (data.revoked_at) return { valid: false };
  return { valid: true, keyId: data.id };
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}
