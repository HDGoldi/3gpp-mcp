/**
 * Real-PDF fixture test (critical).
 *
 * This test file does NOT mock pdfjs-dist. It validates that the font-size
 * heuristic in chunkBySection() correctly identifies section boundaries in
 * an actual 3GPP PDF (TS29274).
 *
 * The test downloads TS29274 from ETSI on first run and caches it at
 * test/fixtures/TS29274.pdf. Subsequent runs use the cached file.
 *
 * If the network is unavailable and no fixture exists, the test is skipped.
 */

import { describe, it, expect } from "vitest";
import { chunkBySection } from "../src/ingest/pipeline.js";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(__dirname, "fixtures/TS29274.pdf");
const ETSI_URL =
  "https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf";

describe("chunkBySection — real PDF fixture (TS29274)", () => {
  it("extracts section 7.2.3 with correct section_number, non-empty verbatim_text, and page_start > 0", async () => {
    let buffer: ArrayBuffer;

    // Try cached fixture first
    try {
      const fileBuffer = await fs.readFile(fixturePath);
      buffer = fileBuffer.buffer.slice(
        fileBuffer.byteOffset,
        fileBuffer.byteOffset + fileBuffer.byteLength
      ) as ArrayBuffer;
    } catch {
      // Download from ETSI
      let res: Response;
      try {
        res = await fetch(ETSI_URL);
      } catch {
        console.warn(
          "Network unavailable — skipping real-PDF fixture test. " +
            "Run with network access or place TS29274.pdf in test/fixtures/."
        );
        return;
      }
      if (!res.ok) {
        console.warn(
          `ETSI returned ${res.status} — skipping real-PDF fixture test.`
        );
        return;
      }
      buffer = await res.arrayBuffer();
      // Cache for future runs
      await fs.mkdir(path.dirname(fixturePath), { recursive: true });
      await fs.writeFile(fixturePath, Buffer.from(buffer));
    }

    const chunks = await chunkBySection(buffer, "TS29274", "19.4.0");

    expect(chunks.length).toBeGreaterThan(0);

    // Find section 7.2.3 (exact match or sub-split like 7.2.3.1)
    const target = chunks.find(
      (c) => c.section_number === "7.2.3" || c.section_number.startsWith("7.2.3.")
    );

    expect(target).toBeDefined();
    if (target) {
      expect(target.section_number).toMatch(/^7\.2\.3/);
      expect(target.verbatim_text.trim().length).toBeGreaterThan(0);
      expect(target.page_start).toBeGreaterThan(0);
    }
  }, 120_000); // 120s: allows for PDF download + parsing of a large spec
});
