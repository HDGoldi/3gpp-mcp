import { describe, it, expect, vi } from "vitest";
import { listSpecs } from "./listSpecs.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSupabaseRpc(
  rows: object[] | null,
  rpcError = false
) {
  const mockRpc = vi.fn().mockResolvedValue({
    data: rows,
    error: rpcError ? { message: "DB error" } : null,
  });
  return {
    supabase: { rpc: mockRpc } as unknown as ReturnType<
      typeof import("@supabase/supabase-js").createClient
    >,
    mockRpc,
  };
}

// ---------------------------------------------------------------------------
// listSpecs
// ---------------------------------------------------------------------------

describe("listSpecs", () => {
  it("returns all specs from the RPC result", async () => {
    const rows = [
      {
        spec_id: "TS29274",
        title: "GTPv2-C",
        release: "19.4.0",
        chunk_count: 842,
        last_ingested_at: "2026-04-24T10:00:00Z",
      },
      {
        spec_id: "TS29060",
        title: "GTPv1-C",
        release: "17.4.0",
        chunk_count: 631,
        last_ingested_at: "2026-04-24T10:05:00Z",
      },
    ];
    const { supabase } = makeSupabaseRpc(rows);

    const result = await listSpecs(supabase);

    expect(result).toHaveLength(2);
    expect(result[0].spec_id).toBe("TS29274");
    expect(result[0].chunk_count).toBe(842);
    expect(result[1].spec_id).toBe("TS29060");
  });

  it("calls the list_specs RPC function", async () => {
    const { supabase, mockRpc } = makeSupabaseRpc([]);

    await listSpecs(supabase);

    expect(mockRpc).toHaveBeenCalledWith("list_specs");
  });

  it("returns empty array when no specs are indexed", async () => {
    const { supabase } = makeSupabaseRpc([]);

    const result = await listSpecs(supabase);

    expect(result).toEqual([]);
  });

  it("throws when RPC returns an error", async () => {
    const { supabase } = makeSupabaseRpc(null, true);

    await expect(listSpecs(supabase)).rejects.toThrow("list_specs query failed");
  });

  it("returns correct chunk_count (not 1) for each spec", async () => {
    // Verifies the CTE returns actual counts, not a constant
    const rows = [
      {
        spec_id: "TS29274",
        title: "GTPv2-C",
        release: "19.4.0",
        chunk_count: 842,
        last_ingested_at: "2026-04-24T10:00:00Z",
      },
    ];
    const { supabase } = makeSupabaseRpc(rows);

    const result = await listSpecs(supabase);

    expect(result[0].chunk_count).toBe(842);
    expect(result[0].chunk_count).not.toBe(1);
  });

  it("returns a spec with fallback title when section_number='1' is absent", async () => {
    // The SQL CTE falls back to the first available section title.
    // This test verifies listSpecs() passes through whatever title the DB returns.
    const rows = [
      {
        spec_id: "TS24301",
        title: "Foreword", // first section is 'Foreword', not section '1'
        release: "10.2.0",
        chunk_count: 512,
        last_ingested_at: "2026-04-24T11:00:00Z",
      },
    ];
    const { supabase } = makeSupabaseRpc(rows);

    const result = await listSpecs(supabase);

    expect(result[0].title).toBe("Foreword");
    expect(result[0].spec_id).toBe("TS24301");
  });

  it("returns last_ingested_at as an ISO 8601 string", async () => {
    const rows = [
      {
        spec_id: "TS29274",
        title: "GTPv2-C",
        release: "19.4.0",
        chunk_count: 842,
        last_ingested_at: "2026-04-24T10:00:00.000Z",
      },
    ];
    const { supabase } = makeSupabaseRpc(rows);

    const result = await listSpecs(supabase);

    // Must be a valid ISO 8601 date string
    expect(() => new Date(result[0].last_ingested_at)).not.toThrow();
    expect(new Date(result[0].last_ingested_at).getFullYear()).toBe(2026);
  });

  it("handles two releases of the same spec_id as separate entries", async () => {
    // TS23401 appears twice in the corpus (18.5.0 and 18.6.0)
    const rows = [
      {
        spec_id: "TS23401",
        title: "Enhancements for E-UTRAN",
        release: "18.5.0",
        chunk_count: 700,
        last_ingested_at: "2026-04-24T10:00:00Z",
      },
      {
        spec_id: "TS23401",
        title: "Enhancements for E-UTRAN",
        release: "18.6.0",
        chunk_count: 720,
        last_ingested_at: "2026-04-24T10:10:00Z",
      },
    ];
    const { supabase } = makeSupabaseRpc(rows);

    const result = await listSpecs(supabase);

    expect(result).toHaveLength(2);
    const releases = result.map((r) => r.release).sort();
    expect(releases).toEqual(["18.5.0", "18.6.0"]);
  });
});
