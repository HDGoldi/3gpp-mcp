import { describe, it, expect, vi } from "vitest";
import { validateAuth, hashToken } from "./auth.js";
import type { IncomingMessage } from "node:http";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(authHeader?: string): IncomingMessage {
  return {
    headers: authHeader ? { authorization: authHeader } : {},
  } as unknown as IncomingMessage;
}

function makeSupabase(row: { id: string; revoked_at: string | null } | null, error = false) {
  const single = vi.fn().mockResolvedValue({
    data: row,
    error: error ? { message: "DB error" } : null,
  });
  const eq = vi.fn().mockReturnValue({ single });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  return { from } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("validateAuth", () => {
  it("returns ok=true for a valid active token", async () => {
    const rawToken = "3gpp_sk_" + "a".repeat(64);
    const hash = hashToken(rawToken);
    const supabase = makeSupabase({ id: "uuid-123", revoked_at: null });

    const result = await validateAuth(makeReq(`Bearer ${rawToken}`), supabase);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.apiKeyId).toBe("uuid-123");
    }
  });

  it("returns 401 for a token with revoked_at set", async () => {
    const rawToken = "3gpp_sk_" + "b".repeat(64);
    const supabase = makeSupabase({ id: "uuid-456", revoked_at: "2026-01-01T00:00:00Z" });

    const result = await validateAuth(makeReq(`Bearer ${rawToken}`), supabase);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.message).toMatch(/revoked/i);
    }
  });

  it("returns 401 for an unknown token (not in DB)", async () => {
    const rawToken = "3gpp_sk_" + "c".repeat(64);
    const supabase = makeSupabase(null, true);

    const result = await validateAuth(makeReq(`Bearer ${rawToken}`), supabase);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
    }
  });

  it("returns 401 when Authorization header is missing", async () => {
    const supabase = makeSupabase(null);

    const result = await validateAuth(makeReq(), supabase);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.message).toMatch(/missing/i);
    }
  });

  it("returns 401 when Authorization header has wrong scheme", async () => {
    const supabase = makeSupabase(null);

    const result = await validateAuth(makeReq("Basic dXNlcjpwYXNz"), supabase);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
    }
  });
});

// ---------------------------------------------------------------------------
// hashToken
// ---------------------------------------------------------------------------

describe("hashToken", () => {
  it("produces a 64-char hex string (SHA-256)", () => {
    const hash = hashToken("3gpp_sk_test");
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });

  it("is deterministic for the same input", () => {
    const token = "3gpp_sk_abc123";
    expect(hashToken(token)).toBe(hashToken(token));
  });

  it("produces different hashes for different tokens", () => {
    expect(hashToken("3gpp_sk_aaa")).not.toBe(hashToken("3gpp_sk_bbb"));
  });
});
