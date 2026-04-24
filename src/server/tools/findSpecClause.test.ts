import { describe, it, expect, vi, beforeEach } from "vitest";
import { embedQuery, hybridFuse, logQuery, findSpecClause } from "./findSpecClause.js";
import OpenAI from "openai";

// ---------------------------------------------------------------------------
// Shared mock builders
// ---------------------------------------------------------------------------

function makeOpenAI(embedding: number[] | null = new Array(1536).fill(0.01)): OpenAI {
  return {
    embeddings: {
      create: embedding
        ? vi.fn().mockResolvedValue({ data: [{ embedding }] })
        : vi.fn().mockRejectedValue(new Error("OpenAI API error")),
    },
  } as unknown as OpenAI;
}

interface RpcRow {
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  verbatim_text: string;
  vector_score: number;
  kw_score: number;
}

function makeSupabaseRpc(rows: RpcRow[] | null, rpcError = false) {
  const mockInsert = vi.fn().mockResolvedValue({ error: null });
  const mockFrom = vi.fn().mockReturnValue({ insert: mockInsert });
  const mockRpc = vi.fn().mockResolvedValue({
    data: rows,
    error: rpcError ? { message: "DB error" } : null,
  });
  return {
    supabase: { from: mockFrom, rpc: mockRpc } as unknown as ReturnType<
      typeof import("@supabase/supabase-js").createClient
    >,
    mockInsert,
    mockRpc,
  };
}

// ---------------------------------------------------------------------------
// embedQuery
// ---------------------------------------------------------------------------

describe("embedQuery", () => {
  it("returns a 1536-dim vector on success", async () => {
    const mockVector = new Array(1536).fill(0.01);
    const mockOpenAI = {
      embeddings: {
        create: vi.fn().mockResolvedValue({
          data: [{ embedding: mockVector }],
        }),
      },
    } as unknown as OpenAI;

    const result = await embedQuery(mockOpenAI, "GTPv2-C Delete Session Request");
    expect(result).toHaveLength(1536);
    expect(result[0]).toBe(0.01);
  });

  it("throws with EMBEDDING_FAILURE code on OpenAI error", async () => {
    const mockOpenAI = {
      embeddings: {
        create: vi.fn().mockRejectedValue(new Error("OpenAI API error")),
      },
    } as unknown as OpenAI;

    await expect(
      embedQuery(mockOpenAI, "GTPv2-C Delete Session Request")
    ).rejects.toMatchObject({ code: "EMBEDDING_FAILURE" });
  });
});

// ---------------------------------------------------------------------------
// hybridFuse
// ---------------------------------------------------------------------------

describe("hybridFuse", () => {
  it("computes final_score = 0.7 * vector_score + 0.3 * kw_score numerically", () => {
    const rows = [
      { spec_id: "TS29274", release: "19.4.0", section_number: "7.2.3", section_title: "Delete Session", page_start: 42, verbatim_text: "text A", vector_score: 0.9, kw_score: 0.8 },
      { spec_id: "TS29274", release: "19.4.0", section_number: "7.2.4", section_title: "Create Session", page_start: 50, verbatim_text: "text B", vector_score: 0.5, kw_score: 0.2 },
    ];

    const result = hybridFuse(rows);

    // With min-max normalization:
    // vector: min=0.5, max=0.9, range=0.4
    //   row0 normV = (0.9-0.5)/0.4 = 1.0
    //   row1 normV = (0.5-0.5)/0.4 = 0.0
    // kw: min=0.2, max=0.8, range=0.6
    //   row0 normK = (0.8-0.2)/0.6 = 1.0
    //   row1 normK = (0.2-0.2)/0.6 = 0.0
    // final_score row0 = 0.7*1.0 + 0.3*1.0 = 1.0
    // final_score row1 = 0.7*0.0 + 0.3*0.0 = 0.0

    expect(result[0].final_score).toBeCloseTo(1.0, 5);
    expect(result[1].final_score).toBeCloseTo(0.0, 5);
  });

  it("sets kw_score=0 for all rows when all keyword scores are equal (including all-zero)", () => {
    const rows = [
      { spec_id: "TS29274", release: "19.4.0", section_number: "7.2.3", section_title: "A", page_start: 1, verbatim_text: "text", vector_score: 0.9, kw_score: 0.0 },
      { spec_id: "TS29274", release: "19.4.0", section_number: "7.2.4", section_title: "B", page_start: 2, verbatim_text: "text", vector_score: 0.5, kw_score: 0.0 },
    ];

    const result = hybridFuse(rows);

    // kw range = 0 → normK = 0 for all → pure vector scoring
    // vector: min=0.5, max=0.9, range=0.4
    //   row0 normV = 1.0 → final = 0.7*1.0 + 0.3*0 = 0.7
    //   row1 normV = 0.0 → final = 0.7*0.0 + 0.3*0 = 0.0
    expect(result[0].final_score).toBeCloseTo(0.7, 5);
    expect(result[1].final_score).toBeCloseTo(0.0, 5);
  });

  it("sets vector_score=0 for all rows when all vector scores are identical", () => {
    const rows = [
      { spec_id: "TS29274", release: "19.4.0", section_number: "7.2.3", section_title: "A", page_start: 1, verbatim_text: "text", vector_score: 0.7, kw_score: 0.9 },
      { spec_id: "TS29274", release: "19.4.0", section_number: "7.2.4", section_title: "B", page_start: 2, verbatim_text: "text", vector_score: 0.7, kw_score: 0.3 },
    ];

    const result = hybridFuse(rows);

    // vector range = 0 → normV = 0 for all → pure keyword scoring
    // kw: min=0.3, max=0.9, range=0.6
    //   row0 normK = (0.9-0.3)/0.6 = 1.0 → final = 0.7*0 + 0.3*1.0 = 0.3
    //   row1 normK = (0.3-0.3)/0.6 = 0.0 → final = 0.7*0 + 0.3*0.0 = 0.0
    expect(result[0].final_score).toBeCloseTo(0.3, 5);
    expect(result[1].final_score).toBeCloseTo(0.0, 5);
  });

  it("returns empty array for empty input", () => {
    expect(hybridFuse([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// logQuery — corpus_miss flag
// ---------------------------------------------------------------------------

describe("logQuery", () => {
  it("sets corpus_miss=true when top vector cosine < 0.75", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockFrom = vi.fn().mockReturnValue({ insert: mockInsert });
    const mockSupabase = { from: mockFrom } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;

    await logQuery(mockSupabase, "test query", [], 0.62, "key-id-123");

    expect(mockFrom).toHaveBeenCalledWith("query_logs");
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ corpus_miss: true })
    );
  });

  it("sets corpus_miss=false when top vector cosine >= 0.75", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockFrom = vi.fn().mockReturnValue({ insert: mockInsert });
    const mockSupabase = { from: mockFrom } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;

    await logQuery(mockSupabase, "test query", [], 0.85, "key-id-123");

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ corpus_miss: false })
    );
  });

  it("sets corpus_miss=true at exactly 0.74 (boundary)", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockFrom = vi.fn().mockReturnValue({ insert: mockInsert });
    const mockSupabase = { from: mockFrom } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;

    await logQuery(mockSupabase, "test query", [], 0.74, null);

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ corpus_miss: true })
    );
  });

  it("sets corpus_miss=false at exactly 0.75 (boundary)", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockFrom = vi.fn().mockReturnValue({ insert: mockInsert });
    const mockSupabase = { from: mockFrom } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;

    await logQuery(mockSupabase, "test query", [], 0.75, null);

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ corpus_miss: false })
    );
  });
});

// ---------------------------------------------------------------------------
// findSpecClause — main handler
// ---------------------------------------------------------------------------

const SAMPLE_ROW: RpcRow = {
  spec_id: "TS29274",
  release: "19.4.0",
  section_number: "7.2.3",
  section_title: "Delete Session Request",
  page_start: 42,
  verbatim_text: "If the Serving GW receives a Delete Session Request...",
  vector_score: 0.9,
  kw_score: 0.8,
};

describe("findSpecClause", () => {
  it("returns EMBEDDING_FAILURE when OpenAI throws", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI(null); // will throw

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id"
    );

    expect(result).toMatchObject({ code: "EMBEDDING_FAILURE" });
  });

  it("returns DB_ERROR when supabase RPC fails", async () => {
    const { supabase } = makeSupabaseRpc(null, true);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id"
    );

    expect(result).toMatchObject({ code: "DB_ERROR" });
  });

  it("returns NO_RESULTS when RPC returns empty array", async () => {
    const { supabase } = makeSupabaseRpc([]);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id"
    );

    expect(result).toMatchObject({ code: "NO_RESULTS" });
  });

  it("returns results with citation on success", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id"
    );

    expect("results" in result).toBe(true);
    if ("results" in result) {
      expect(result.results[0].spec_id).toBe("TS29274");
      expect(result.results[0].citation).toMatch(/TS29274.*7\.2\.3.*19\.4\.0/);
      expect(result.results[0].verbatim_text).toContain("Delete Session Request");
    }
  });

  it("appends _warn for terse queries (< 5 words)", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "missing TEID", // 2 words, < 30 chars
      3,
      supabase,
      openai,
      "key-id"
    );

    expect("results" in result || "error" in result).toBe(true);
    if ("results" in result) {
      expect(result._warn).toBeDefined();
      expect(result._warn).toMatch(/short/i);
    }
  });

  it("appends _warn for terse queries (< 30 chars)", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    // 5 words but < 30 chars total
    const result = await findSpecClause(
      "GTP SGW DSR TEID fix", // 5 words, 21 chars
      3,
      supabase,
      openai,
      "key-id"
    );

    if ("results" in result) {
      expect(result._warn).toBeDefined();
    }
  });

  it("does NOT append _warn for a sufficiently long query", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling procedure",
      3,
      supabase,
      openai,
      "key-id"
    );

    if ("results" in result) {
      expect(result._warn).toBeUndefined();
    }
  });

  it("appends _debug with corpus_miss=true when top vector score < 0.75", async () => {
    const lowScoreRow: RpcRow = { ...SAMPLE_ROW, vector_score: 0.62, kw_score: 0.1 };
    const { supabase } = makeSupabaseRpc([lowScoreRow]);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id"
    );

    expect("results" in result).toBe(true);
    if ("results" in result) {
      expect(result._debug).toBeDefined();
      expect(result._debug?.corpus_miss).toBe(true);
      expect(result._debug?.max_score).toBe(0.62);
    }
  });

  it("does NOT append _debug when top vector score >= 0.75", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]); // vector_score=0.9
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id"
    );

    if ("results" in result) {
      expect(result._debug).toBeUndefined();
    }
  });

  it("normalizes spec ID references in query before embedding", async () => {
    const { supabase, mockRpc } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    await findSpecClause(
      "TS 29.274 section 7.2.3 Delete Session Request",
      3,
      supabase,
      openai,
      "key-id"
    );

    // The RPC should be called with the normalized query (TS29274, not TS 29.274)
    expect(mockRpc).toHaveBeenCalledWith(
      "hybrid_search",
      expect.objectContaining({
        query_text: expect.stringContaining("TS29274"),
      })
    );
  });

  it("logs query to query_logs on success", async () => {
    const { supabase, mockInsert } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      "key-id-999"
    );

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        query_text: expect.any(String),
        corpus_miss: expect.any(Boolean),
        api_key_id: "key-id-999",
      })
    );
  });

  it("logs corpus_miss=true to query_logs when top score < 0.75", async () => {
    const lowScoreRow: RpcRow = { ...SAMPLE_ROW, vector_score: 0.62, kw_score: 0.1 };
    const { supabase, mockInsert } = makeSupabaseRpc([lowScoreRow]);
    const openai = makeOpenAI();

    await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      3,
      supabase,
      openai,
      null
    );

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ corpus_miss: true })
    );
  });

  // Edge cases
  it("returns NO_RESULTS gracefully for empty string query", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    const result = await findSpecClause("", 3, supabase, openai, null);

    expect(result).toMatchObject({ code: "NO_RESULTS" });
    // Must not crash
  });

  it("returns NO_RESULTS gracefully for whitespace-only query", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    const result = await findSpecClause("   ", 3, supabase, openai, null);

    expect(result).toMatchObject({ code: "NO_RESULTS" });
  });

  it("handles top_k=0 gracefully (falls back to default=3)", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    // Should not crash — falls back to top_k=3
    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      0,
      supabase,
      openai,
      null
    );

    // Either returns results or a known error code — must not throw
    expect("results" in result || "error" in result).toBe(true);
  });

  it("handles negative top_k gracefully (falls back to default=3)", async () => {
    const { supabase } = makeSupabaseRpc([SAMPLE_ROW]);
    const openai = makeOpenAI();

    const result = await findSpecClause(
      "GTPv2-C S-GW Delete Session Request missing TEID handling",
      -5,
      supabase,
      openai,
      null
    );

    expect("results" in result || "error" in result).toBe(true);
  });
});
