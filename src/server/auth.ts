import { createHash } from 'node:crypto';
import { SupabaseClient } from '@supabase/supabase-js';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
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
