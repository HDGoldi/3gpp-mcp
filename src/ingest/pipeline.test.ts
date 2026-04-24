import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { normalizeSpecId, chunkBySection, fetchPdf, upsertChunks } from "./pipeline.js";

// ---------------------------------------------------------------------------
// pdfjs-dist mock — hoisted so the factory can reference it
// ---------------------------------------------------------------------------

const { mockGetDocument } = vi.hoisted(() => ({
  mockGetDocument: vi.fn(),
}));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: mockGetDocument,
}));

// ---------------------------------------------------------------------------
// normalizeSpecId
// ---------------------------------------------------------------------------

describe("normalizeSpecId", () => {
  it('normalizes "TS 29.274" → "TS29274"', () => {
    expect(normalizeSpecId("TS 29.274")).toBe("TS29274");
  });

  it('normalizes "29.274" → "TS29274"', () => {
    expect(normalizeSpecId("29.274")).toBe("TS29274");
  });

  it('normalizes "ts29274" → "TS29274"', () => {
    expect(normalizeSpecId("ts29274")).toBe("TS29274");
  });

  it('is a no-op for already-canonical "TS29274"', () => {
    expect(normalizeSpecId("TS29274")).toBe("TS29274");
  });

  it('normalizes "TS 29.060" → "TS29060"', () => {
    expect(normalizeSpecId("TS 29.060")).toBe("TS29060");
  });

  it('normalizes "29.272" → "TS29272"', () => {
    expect(normalizeSpecId("29.272")).toBe("TS29272");
  });
});

// ---------------------------------------------------------------------------
// chunkBySection — unit tests with synthetic PDF-like data
// ---------------------------------------------------------------------------



function mockPdfLines(
  lines: Array<{ text: string; fontSize: number; pageNum: number }>
) {
  // Build mock page content from lines
  const pageMap = new Map<number, typeof lines>();
  for (const line of lines) {
    if (!pageMap.has(line.pageNum)) pageMap.set(line.pageNum, []);
    pageMap.get(line.pageNum)!.push(line);
  }

  const pages = Array.from(pageMap.entries()).map(([_pageNum, pageLines]) => ({
    getTextContent: async () => ({
      items: pageLines.map((l, idx) => ({
        str: l.text,
        transform: [l.fontSize, 0, 0, l.fontSize, 0, 100 - idx * 15],
      })),
    }),
  }));

  mockGetDocument.mockReturnValue({
    promise: Promise.resolve({
      numPages: pages.length,
      getPage: async (n: number) => pages[n - 1],
    }),
  });
}

describe("chunkBySection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("happy path: extracts sections with correct fields", async () => {
    await mockPdfLines([
      { text: "1 Introduction", fontSize: 14, pageNum: 1 },
      { text: "This document describes GTPv2-C procedures.", fontSize: 10, pageNum: 1 },
      { text: "It covers session management and mobility.", fontSize: 10, pageNum: 1 },
      { text: "Additional context about the protocol scope.", fontSize: 10, pageNum: 1 },
      { text: "More body text to exceed the 50-token minimum threshold.", fontSize: 10, pageNum: 1 },
      { text: "Even more text to ensure we have enough tokens.", fontSize: 10, pageNum: 1 },
      { text: "2 Scope", fontSize: 14, pageNum: 2 },
      { text: "This specification defines the GTPv2-C protocol.", fontSize: 10, pageNum: 2 },
      { text: "It applies to S-GW, P-GW, and MME nodes.", fontSize: 10, pageNum: 2 },
      { text: "The protocol is used for control plane signaling.", fontSize: 10, pageNum: 2 },
      { text: "Additional scope text to meet the minimum token count.", fontSize: 10, pageNum: 2 },
      { text: "More scope content for completeness.", fontSize: 10, pageNum: 2 },
    ]);

    const buffer = new ArrayBuffer(0);
    const chunks = await chunkBySection(buffer, "TS29274", "19.4.0");

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].spec_id).toBe("TS29274");
    expect(chunks[0].release).toBe("19.4.0");
    expect(chunks[0].section_number).toBe("1");
    expect(chunks[0].section_title).toBe("Introduction");
    expect(chunks[0].page_start).toBe(1);
    expect(chunks[0].verbatim_text).toContain("GTPv2-C");
  });

  it("discards or merges chunks < 50 tokens", async () => {
    await mockPdfLines([
      { text: "1 Introduction", fontSize: 14, pageNum: 1 },
      { text: "Short.", fontSize: 10, pageNum: 1 }, // < 50 tokens
      { text: "2 Scope", fontSize: 14, pageNum: 1 },
      { text: "This specification defines the GTPv2-C protocol for LTE networks.", fontSize: 10, pageNum: 1 },
      { text: "It applies to S-GW, P-GW, and MME nodes in the EPC.", fontSize: 10, pageNum: 1 },
      { text: "The protocol handles session management and mobility procedures.", fontSize: 10, pageNum: 1 },
      { text: "Additional text to ensure we exceed the minimum token threshold.", fontSize: 10, pageNum: 1 },
    ]);

    const buffer = new ArrayBuffer(0);
    const chunks = await chunkBySection(buffer, "TS29274", "19.4.0");

    // The short chunk (section 1) should be merged into section 2 or discarded
    // Either way, no standalone chunk should have < 50 tokens of text
    for (const chunk of chunks) {
      const tokenCount = Math.ceil(chunk.verbatim_text.length / 4);
      expect(tokenCount).toBeGreaterThanOrEqual(50);
    }
  });

  it("splits sections > 2000 tokens at subsection heading", async () => {
    // Generate a long section with a subsection heading
    const longBody = "A".repeat(8200); // ~2050 tokens (4 chars/token)
    const subsectionText = "B".repeat(400);

    await mockPdfLines([
      { text: "7 Session Management", fontSize: 14, pageNum: 1 },
      { text: longBody, fontSize: 10, pageNum: 1 },
      { text: "7.1 Create Session", fontSize: 13, pageNum: 2 },
      { text: subsectionText, fontSize: 10, pageNum: 2 },
    ]);

    const buffer = new ArrayBuffer(0);
    const chunks = await chunkBySection(buffer, "TS29274", "19.4.0");

    // Should have split — at least 2 chunks from section 7
    const sec7Chunks = chunks.filter((c) => c.section_number.startsWith("7"));
    expect(sec7Chunks.length).toBeGreaterThanOrEqual(2);
  });

  it("splits sections > 2000 tokens with 150-token overlap when no subsection exists", async () => {
    // Generate a long section with no subsection headings.
    // Use many body lines (fontSize=10) so 10 is clearly the mode over the
    // single heading line (fontSize=18). Each body line ~120 chars = ~30 tokens.
    // 100 lines × 30 tokens = ~3000 tokens > 2000 → triggers overlap split.
    const bodyLine = "This is body text for the procedures section. ";
    const bodyLines = Array.from({ length: 100 }, (_, i) => ({
      text: bodyLine.repeat(3),
      fontSize: 10,
      pageNum: 1 + Math.floor(i / 20),
    }));

    await mockPdfLines([
      { text: "5 Procedures", fontSize: 18, pageNum: 1 },
      ...bodyLines,
    ]);

    const buffer = new ArrayBuffer(0);
    const chunks = await chunkBySection(buffer, "TS29274", "19.4.0");

    const sec5Chunks = chunks.filter((c) => c.section_number.startsWith("5"));
    // Should be split into multiple parts
    expect(sec5Chunks.length).toBeGreaterThanOrEqual(2);
    // Each part should reference the parent section
    for (const chunk of sec5Chunks) {
      expect(chunk.section_number).toMatch(/^5/);
    }
  });
});

// ---------------------------------------------------------------------------
// fetchPdf — retry behavior
// ---------------------------------------------------------------------------

// No-op sleep for tests — avoids real delays and fake-timer unhandled rejection issues
const noSleep = () => Promise.resolve();

describe("fetchPdf", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns buffer on first successful fetch", async () => {
    const mockBuffer = new ArrayBuffer(100);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => mockBuffer,
    }));

    const result = await fetchPdf("https://example.com/spec.pdf", "TS29274 Rel-19.4.0", 1, 1, noSleep);
    expect(result).toBe(mockBuffer);
  });

  it("retries 3 times and throws on final failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    await expect(
      fetchPdf("https://example.com/spec.pdf", "TS29274 Rel-19.4.0", 1, 1, noSleep)
    ).rejects.toThrow("Network error");

    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3);
  });

  it("succeeds on second attempt after first failure", async () => {
    const mockBuffer = new ArrayBuffer(50);
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error("Timeout"))
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => mockBuffer,
      });
    vi.stubGlobal("fetch", mockFetch);

    const result = await fetchPdf("https://example.com/spec.pdf", "TS29274 Rel-19.4.0", 1, 1, noSleep);
    expect(result).toBe(mockBuffer);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("retries on HTTP non-ok response (e.g. 404) and throws after 3 attempts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
    }));

    await expect(
      fetchPdf("https://example.com/spec.pdf", "TS29274 Rel-19.4.0", 1, 1, noSleep)
    ).rejects.toThrow("HTTP 404");

    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3);
  });

  it("succeeds on second attempt after HTTP 503 response", async () => {
    const mockBuffer = new ArrayBuffer(50);
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, statusText: "Service Unavailable" })
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => mockBuffer });
    vi.stubGlobal("fetch", mockFetch);

    const result = await fetchPdf("https://example.com/spec.pdf", "TS29274 Rel-19.4.0", 1, 1, noSleep);
    expect(result).toBe(mockBuffer);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// upsertChunks — idempotency
// ---------------------------------------------------------------------------

describe("upsertChunks", () => {
  it("calls supabase upsert with onConflict on (spec_id, release, section_number)", async () => {
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const mockFrom = vi.fn().mockReturnValue({ upsert: mockUpsert });
    const mockSupabase = { from: mockFrom } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;

    const chunks = [
      {
        spec_id: "TS29274",
        release: "19.4.0",
        section_number: "7.2.3",
        section_title: "Delete Session Request",
        page_start: 42,
        verbatim_text: "If the Serving GW receives a Delete Session Request...",
      },
    ];
    const embeddings = [new Array(1536).fill(0.1)];

    await upsertChunks(mockSupabase, chunks, embeddings);

    expect(mockFrom).toHaveBeenCalledWith("spec_chunks");
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          spec_id: "TS29274",
          release: "19.4.0",
          section_number: "7.2.3",
        }),
      ]),
      { onConflict: "spec_id,release,section_number" }
    );
  });

  it("is idempotent: upserting same chunk twice calls upsert with conflict resolution", async () => {
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const mockFrom = vi.fn().mockReturnValue({ upsert: mockUpsert });
    const mockSupabase = { from: mockFrom } as unknown as ReturnType<typeof import("@supabase/supabase-js").createClient>;

    const chunk = {
      spec_id: "TS29274",
      release: "19.4.0",
      section_number: "7.2.3",
      section_title: "Delete Session Request",
      page_start: 42,
      verbatim_text: "If the Serving GW receives a Delete Session Request...",
    };
    const embedding = [new Array(1536).fill(0.1)];

    await upsertChunks(mockSupabase, [chunk], embedding);
    await upsertChunks(mockSupabase, [chunk], embedding);

    // Both calls use onConflict — DB handles deduplication
    expect(mockUpsert).toHaveBeenCalledTimes(2);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.anything(),
      { onConflict: "spec_id,release,section_number" }
    );
  });
});

// ---------------------------------------------------------------------------
// Real-PDF fixture test
// Lives in test/fixtures/pipeline.realPdf.test.ts (no pdfjs mock) — see that
// file for the critical font-size heuristic validation on a real 3GPP PDF.
// ---------------------------------------------------------------------------
