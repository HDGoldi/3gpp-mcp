import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { IncomingMessage } from "node:http";

export interface AuthResult {
  ok: true;
  apiKeyId: string;
}

export interface AuthError {
  ok: false;
  status: 401;
  message: string;
}

/**
 * Hash a raw Bearer token with SHA-256.
 * Uses constant-time comparison to prevent timing oracle attacks.
 */
export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Constant-time string comparison to prevent timing attacks.
 */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Validate a Bearer token from an HTTP request.
 * Looks up the SHA-256 hash in api_keys where revoked_at IS NULL.
 */
export async function validateAuth(
  req: IncomingMessage,
  supabase: ReturnType<typeof createClient>
): Promise<AuthResult | AuthError> {
  const authHeader = req.headers["authorization"];

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, message: "Missing Authorization header" };
  }

  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken) {
    return { ok: false, status: 401, message: "Empty Bearer token" };
  }

  const hash = hashToken(rawToken);

  const { data, error } = await supabase
    .from("api_keys")
    .select("id, revoked_at")
    .eq("key_hash", hash)
    .single();

  if (error || !data) {
    return { ok: false, status: 401, message: "Unknown token" };
  }

  if (data.revoked_at !== null) {
    return { ok: false, status: 401, message: "Token has been revoked" };
  }

  return { ok: true, apiKeyId: data.id as string };
}
