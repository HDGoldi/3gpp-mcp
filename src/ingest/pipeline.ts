/**
 * Ingestion pipeline: fetch PDFs from ETSI, chunk by section boundary,
 * embed with OpenAI, upsert to Supabase.
 *
 * Usage: npm run ingest [--validation | --full]
 *   --validation  Ingest only the 3 validation specs (default)
 *   --full        Ingest all 24 specs
 */

import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { FULL_CORPUS, VALIDATION_CORPUS, type SpecEntry } from "./corpus.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Chunk {
  spec_id: string;
  release: string;
  section_number: string;
  section_title: string;
  page_start: number;
  verbatim_text: string;
}

interface PdfLine {
  text: string;
  fontSize: number;
  pageNum: number;
}

// ---------------------------------------------------------------------------
// Spec ID normalization
// ---------------------------------------------------------------------------

/**
 * Normalize a spec ID to canonical form: strip spaces/dots, uppercase TS prefix.
 * Examples: "TS 29.274" → "TS29274", "29.274" → "TS29274", "ts29274" → "TS29274"
 */
export function normalizeSpecId(raw: string): string {
  // Remove all spaces and dots
  let s = raw.replace(/[\s.]/g, "");
  // Uppercase
  s = s.toUpperCase();
  // Ensure TS prefix
  if (!s.startsWith("TS")) {
    s = "TS" + s;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Token counting (approximate: 1 token ≈ 4 chars)
// ---------------------------------------------------------------------------

function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ---------------------------------------------------------------------------
// PDF fetching with retry
// ---------------------------------------------------------------------------

/**
 * Fetch a PDF from a URL with up to 3 retries using exponential backoff.
 * Returns the raw ArrayBuffer on success, throws on final failure.
 *
 * @param sleepFn - Injectable sleep function (defaults to real sleep; pass
 *   `() => Promise.resolve()` in tests to skip delays without fake timers).
 */
export async function fetchPdf(
  url: string,
  specLabel: string,
  index: number,
  total: number,
  sleepFn: (ms: number) => Promise<void> = sleep
): Promise<ArrayBuffer> {
  const MAX_ATTEMPTS = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      return await res.arrayBuffer();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_ATTEMPTS) {
        process.stderr.write(
          `[${index}/${total}] ${specLabel}: fetch failed (attempt ${attempt}/${MAX_ATTEMPTS}, retrying...)\n`
        );
        await sleepFn(Math.pow(2, attempt) * 1000);
      } else {
        process.stdout.write(
          `[${index}/${total}] ${specLabel}: fetch failed (attempt ${MAX_ATTEMPTS}/${MAX_ATTEMPTS}) — SKIPPED\n`
        );
      }
    }
  }

  throw lastError ?? new Error("fetch failed");
}

// ---------------------------------------------------------------------------
// PDF parsing and section-boundary chunking
// ---------------------------------------------------------------------------

/**
 * Parse a PDF buffer and extract text lines with font size and page number.
 * Uses pdfjs-dist legacy build. In Node.js, pdfjs uses a fake worker that
 * dynamically imports the worker bundle — we point workerSrc at the bundled
 * worker file so the import resolves correctly.
 */
async function extractLines(buffer: ArrayBuffer): Promise<PdfLine[]> {
  // Import pdfjs-dist — using dynamic import so Vitest can mock it in tests.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjsLib: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Point to the bundled worker so the fake-worker dynamic import resolves.
  // In Node.js, pdfjs sets #isWorkerDisabled=true and uses _setupFakeWorkerGlobal
  // which does import(workerSrc). The default "./pdf.worker.mjs" is relative to
  // cwd; we use the absolute path from the package instead.
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const workerPath = require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerPath;
  }

  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) })
    .promise;
  const lines: PdfLine[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    // Group items into lines by approximate y-position (within 2pt tolerance).
    // 3GPP PDFs often split section numbers and titles into separate text items
    // on the same line — we must merge them before heading detection.
    const lineMap = new Map<
      number,
      { text: string; fontSize: number; y: number }
    >();

    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const transform = item.transform as number[];
      const rawY = transform[5];
      // Round to nearest 2pt to group items on the same visual line
      const y = Math.round(rawY / 2) * 2;
      const fontSize = Math.abs(transform[3]) || Math.abs(transform[0]) || 12;

      if (lineMap.has(y)) {
        const existing = lineMap.get(y)!;
        // Append with a space separator if needed
        const sep = existing.text.endsWith(" ") || item.str.startsWith(" ") ? "" : " ";
        existing.text += sep + item.str;
        // Keep the largest font size seen on this line (heading font dominates)
        if (fontSize > existing.fontSize) existing.fontSize = fontSize;
      } else {
        lineMap.set(y, { text: item.str, fontSize, y });
      }
    }

    // Sort by descending y (top of page first)
    const sorted = Array.from(lineMap.values()).sort((a, b) => b.y - a.y);
    for (const l of sorted) {
      lines.push({ text: l.text.trim(), fontSize: l.fontSize, pageNum });
    }
  }

  return lines;
}

// Matches numbered 3GPP headings: "7.2.3 Some Title" or "1 Introduction"
// The title must start with an uppercase letter.
const HEADING_RE = /^(\d+(?:\.\d+)*)\s+([A-Z][^\n]*)$/;

// Table-of-contents entries look like headings but have trailing dots/page numbers.
// e.g. "7.2.3 Delete Session Request .............. 42"
// We exclude these to avoid treating ToC lines as section boundaries.
const TOC_RE = /\.{3,}|\s+\d+\s*$/;

/**
 * Determine the body font size from a sample of lines (mode of font sizes).
 */
function detectBodyFontSize(lines: PdfLine[]): number {
  const freq = new Map<number, number>();
  for (const l of lines) {
    const rounded = Math.round(l.fontSize * 2) / 2; // round to 0.5
    freq.set(rounded, (freq.get(rounded) ?? 0) + 1);
  }
  let maxCount = 0;
  let bodySize = 10;
  for (const [size, count] of freq) {
    if (count > maxCount) {
      maxCount = count;
      bodySize = size;
    }
  }
  return bodySize;
}

/**
 * Chunk a PDF buffer by section boundaries.
 *
 * Heading detection strategy:
 * 1. Primary: line matches /^\d+(\.\d+)*\s+[A-Z].../ AND is not a ToC entry
 *    (ToC entries have trailing dots or page numbers).
 * 2. Secondary: font size > body font size + 0.5 (used as a tiebreaker when
 *    the regex alone would produce too many false positives).
 *
 * In practice, 3GPP PDFs from ETSI use the same font size for headings and
 * body text (bold formatting, not size), so we rely primarily on the regex.
 *
 * Returns an array of Chunk objects ready for embedding and upsert.
 */
export async function chunkBySection(
  buffer: ArrayBuffer,
  specId: string,
  release: string
): Promise<Chunk[]> {
  const lines = await extractLines(buffer);
  const bodyFontSize = detectBodyFontSize(lines);

  const chunks: Chunk[] = [];
  let currentSection: string | null = null;
  let currentTitle = "";
  let currentPageStart = 1;
  let currentText = "";
  // Track whether we've passed the table of contents (ToC).
  // The ToC contains heading-like lines but we don't want to split on them.
  // We detect the end of the ToC by finding the first heading that appears
  // AFTER we've already seen body text (non-ToC content).
  let pastToC = false;
  let bodyLinesSeen = 0;

  function flushChunk() {
    if (!currentSection) return;
    const text = currentText.trim();
    if (!text) return;

    // Discard chunks < 50 tokens (false-positive heading splits)
    if (countTokens(text) < 50) {
      // Merge into previous chunk if possible
      if (chunks.length > 0) {
        chunks[chunks.length - 1].verbatim_text += "\n" + text;
      }
      return;
    }

    // Split long sections (> 2000 tokens)
    if (countTokens(text) > 2000) {
      splitLongSection(
        text,
        currentSection,
        currentTitle,
        currentPageStart,
        specId,
        release,
        chunks
      );
    } else {
      chunks.push({
        spec_id: specId,
        release,
        section_number: currentSection,
        section_title: currentTitle,
        page_start: currentPageStart,
        verbatim_text: text,
      });
    }
  }

  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;

    // Check if this line looks like a section heading
    const headingMatch = HEADING_RE.exec(text);
    const isToCEntry = headingMatch ? TOC_RE.test(text) : false;
    const isLargerFont = line.fontSize > bodyFontSize + 0.5;

    // A line is a real heading if:
    // - It matches the heading regex AND is not a ToC entry
    // - AND either: font is larger than body, OR we've already seen enough body text
    //   (meaning we're past the ToC and this is a real section heading)
    const isHeading =
      headingMatch &&
      !isToCEntry &&
      (isLargerFont || pastToC);

    if (isHeading && headingMatch) {
      flushChunk();
      currentSection = headingMatch[1];
      currentTitle = headingMatch[2].trim();
      currentPageStart = line.pageNum;
      currentText = "";
      pastToC = true; // Once we hit a real heading, we're past the ToC
    } else {
      // Count non-heading, non-ToC body lines to detect when we're past the ToC
      if (!isToCEntry && !headingMatch) {
        bodyLinesSeen++;
        // After seeing 50 body lines, assume we're past the ToC
        if (bodyLinesSeen > 50) pastToC = true;
      }
      currentText += (currentText ? "\n" : "") + text;
    }
  }

  flushChunk();
  return chunks;
}

/**
 * Split a section > 2000 tokens at the deepest subsection heading found in
 * the text, or at 1500 tokens with 150-token overlap if no subsection exists.
 */
function splitLongSection(
  text: string,
  sectionNumber: string,
  sectionTitle: string,
  pageStart: number,
  specId: string,
  release: string,
  out: Chunk[]
): void {
  // Try to find subsection headings within the text
  const subHeadingRe = /^(\d+(?:\.\d+)+)\s+([A-Z][^\n]*)$/gm;
  const subMatches: { index: number; number: string; title: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = subHeadingRe.exec(text)) !== null) {
    // Only accept headings that are children of the current section
    if (m[1].startsWith(sectionNumber + ".")) {
      subMatches.push({ index: m.index, number: m[1], title: m[2] });
    }
  }

  if (subMatches.length > 0) {
    // Split at subsection boundaries
    const boundaries = [0, ...subMatches.map((s) => s.index), text.length];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const slice = text.slice(boundaries[i], boundaries[i + 1]).trim();
      if (!slice || countTokens(slice) < 50) continue;
      const sub = i === 0 ? null : subMatches[i - 1];
      out.push({
        spec_id: specId,
        release,
        section_number: sub ? sub.number : sectionNumber,
        section_title: sub ? sub.title : sectionTitle,
        page_start: pageStart,
        verbatim_text: slice,
      });
    }
    return;
  }

  // No subsection headings — split at 1500 tokens with 150-token overlap
  const SPLIT_TOKENS = 1500;
  const OVERLAP_TOKENS = 150;
  const CHARS_PER_TOKEN = 4;
  const splitChars = SPLIT_TOKENS * CHARS_PER_TOKEN;
  const overlapChars = OVERLAP_TOKENS * CHARS_PER_TOKEN;

  let start = 0;
  let partIndex = 0;
  while (start < text.length) {
    const end = Math.min(start + splitChars, text.length);
    const slice = text.slice(start, end).trim();
    if (slice && countTokens(slice) >= 50) {
      out.push({
        spec_id: specId,
        release,
        section_number: `${sectionNumber}.${partIndex + 1}`,
        section_title: `${sectionTitle} (part ${partIndex + 1})`,
        page_start: pageStart,
        verbatim_text: slice,
      });
      partIndex++;
    }
    if (end >= text.length) break;
    start = end - overlapChars;
  }
}

// ---------------------------------------------------------------------------
// Embedding
// ---------------------------------------------------------------------------

const BATCH_SIZE = 100;
const INTER_BATCH_DELAY_MS = 100;

/**
 * Embed an array of chunks in batches of 100.
 * Returns parallel array of embedding vectors.
 */
export async function embedChunks(
  openai: OpenAI,
  chunks: Chunk[]
): Promise<number[][]> {
  const embeddings: number[][] = [];

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const response = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: batch.map((c) => c.verbatim_text),
    });
    for (const item of response.data) {
      embeddings.push(item.embedding);
    }
    if (i + BATCH_SIZE < chunks.length) {
      await sleep(INTER_BATCH_DELAY_MS);
    }
  }

  return embeddings;
}

/**
 * Embed a single query string for search.
 */
export async function embedQuery(
  openai: OpenAI,
  query: string
): Promise<number[]> {
  const response = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: query,
  });
  return response.data[0].embedding;
}

// ---------------------------------------------------------------------------
// Upsert to Supabase
// ---------------------------------------------------------------------------

/**
 * Upsert chunks into spec_chunks. Idempotent on (spec_id, release, section_number).
 */
export async function upsertChunks(
  supabase: ReturnType<typeof createClient>,
  chunks: Chunk[],
  embeddings: number[][]
): Promise<void> {
  const rows = chunks.map((chunk, i) => ({
    spec_id: chunk.spec_id,
    release: chunk.release,
    section_number: chunk.section_number,
    section_title: chunk.section_title,
    page_start: chunk.page_start,
    verbatim_text: chunk.verbatim_text,
    embedding: JSON.stringify(embeddings[i]),
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from("spec_chunks")
    .upsert(rows, { onConflict: "spec_id,release,section_number" });

  if (error) {
    throw new Error(`Supabase upsert failed: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Main ingestion runner
// ---------------------------------------------------------------------------

async function ingest(specs: SpecEntry[]): Promise<void> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (!supabaseUrl || !supabaseKey || !openaiKey) {
    console.error(
      "Missing required environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY"
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const openai = new OpenAI({ apiKey: openaiKey });

  const total = specs.length;
  let successCount = 0;
  let skippedCount = 0;
  const skippedIds: string[] = [];
  let totalChunks = 0;

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const label = `${spec.specId} Rel-${spec.release}`;
    const n = i + 1;
    const t0 = Date.now();

    let buffer: ArrayBuffer;
    try {
      buffer = await fetchPdf(spec.url, label, n, total);
    } catch {
      skippedCount++;
      skippedIds.push(spec.specId);
      continue;
    }

    const sizeMB = (buffer.byteLength / 1024 / 1024).toFixed(1);

    let chunks: Chunk[];
    try {
      chunks = await chunkBySection(buffer, spec.specId, spec.release);
    } catch (err) {
      process.stderr.write(`[${n}/${total}] ${label}: chunking failed — ${err}\n`);
      skippedCount++;
      skippedIds.push(spec.specId);
      continue;
    }

    const numBatches = Math.ceil(chunks.length / BATCH_SIZE);

    let embeddings: number[][];
    try {
      embeddings = await embedChunks(openai, chunks);
    } catch (err) {
      process.stderr.write(`[${n}/${total}] ${label}: embedding failed — ${err}\n`);
      skippedCount++;
      skippedIds.push(spec.specId);
      continue;
    }

    try {
      await upsertChunks(supabase, chunks, embeddings);
    } catch (err) {
      process.stderr.write(`[${n}/${total}] ${label}: upsert failed — ${err}\n`);
      skippedCount++;
      skippedIds.push(spec.specId);
      continue;
    }

    const seconds = ((Date.now() - t0) / 1000).toFixed(1);
    process.stdout.write(
      `[${n}/${total}] ${label}: fetched (${sizeMB}MB) → ${chunks.length} chunks → embedded (${numBatches} batches) → upserted • done (${seconds}s)\n`
    );

    successCount++;
    totalChunks += chunks.length;
  }

  const skippedSummary =
    skippedCount > 0 ? ` ${skippedCount} skipped (${skippedIds.join(", ")} — fetch failed).` : "";
  process.stdout.write(
    `Done: ${successCount}/${total} specs ingested.${skippedSummary} Total: ${totalChunks} chunks.\n`
  );
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// CLI entry point — only runs when this file is executed directly, not when
// imported by tests or other modules.
// ---------------------------------------------------------------------------

const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith("pipeline.ts") ||
    process.argv[1].endsWith("pipeline.js"));

if (isMain) {
  const args = process.argv.slice(2);
  const useFullCorpus = args.includes("--full");
  const corpus = useFullCorpus ? FULL_CORPUS : VALIDATION_CORPUS;

  ingest(corpus).catch((err) => {
    console.error("Ingestion failed:", err);
    process.exit(1);
  });
}
