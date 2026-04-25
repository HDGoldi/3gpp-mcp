import type { SpecChunk } from '../shared/types.js';
import { normalizeSpecId } from '../shared/normalize.js';
import type { ParsedPage } from './pdf.js';

const HEADING_RE = /^(\d+(?:\.\d+)*)\s+([A-Z].*)/;
// Matches a bare section number with no title (split across two PDF items)
const SECTION_NUM_RE = /^(\d+(?:\.\d+)*)$/;
const MIN_TOKENS = 50;
const MAX_TOKENS = 2000;
const SPLIT_TARGET = 1500;
const OVERLAP = 150;

function tokenCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function bodyFontSize(pages: ParsedPage[]): number {
  const freq = new Map<number, number>();
  for (const page of pages) {
    for (const item of page.items) {
      const rounded = Math.round(item.fontSize * 10) / 10;
      freq.set(rounded, (freq.get(rounded) ?? 0) + 1);
    }
  }
  let maxCount = 0;
  let maxSize = 12;
  for (const [size, count] of freq) {
    if (count > maxCount) {
      maxCount = count;
      maxSize = size;
    }
  }
  return maxSize;
}

interface RawChunk {
  sectionNumber: string;
  sectionTitle: string;
  pageStart: number;
  lines: string[];
}

function splitLongChunk(chunk: RawChunk, specId: string, release: string): SpecChunk[] {
  const text = chunk.lines.join('\n');
  const words = text.split(/\s+/).filter(Boolean);

  // Try splitting at deepest subsection heading within the text
  const subHeadingRe = /^(\d+(?:\.\d+)+)\s+([A-Z].*)/;
  const lineArr = chunk.lines;
  let bestDepth = 0;
  let bestIdx = -1;
  for (let i = 1; i < lineArr.length; i++) {
    const m = subHeadingRe.exec(lineArr[i]);
    if (m) {
      const depth = m[1].split('.').length;
      if (depth > bestDepth) {
        bestDepth = depth;
        bestIdx = i;
      }
    }
  }

  if (bestIdx > 0) {
    const part1Text = lineArr.slice(0, bestIdx).join('\n');
    const part2Text = lineArr.slice(bestIdx).join('\n');
    const results: SpecChunk[] = [];
    const base = { spec_id: normalizeSpecId(specId), release };
    if (tokenCount(part1Text) >= MIN_TOKENS) {
      const part1: SpecChunk = {
        ...base, id: '',
        section_number: chunk.sectionNumber, section_title: chunk.sectionTitle,
        page_start: chunk.pageStart, verbatim_text: part1Text,
      };
      // Recurse if still too long
      if (tokenCount(part1Text) > MAX_TOKENS) {
        results.push(...splitLongChunk({ ...chunk, lines: lineArr.slice(0, bestIdx) }, specId, release));
      } else {
        results.push(part1);
      }
    }
    const m2 = subHeadingRe.exec(lineArr[bestIdx]);
    if (m2 && tokenCount(part2Text) >= MIN_TOKENS) {
      const part2Chunk: RawChunk = {
        sectionNumber: m2[1], sectionTitle: m2[2],
        pageStart: chunk.pageStart, lines: lineArr.slice(bestIdx),
      };
      if (tokenCount(part2Text) > MAX_TOKENS) {
        results.push(...splitLongChunk(part2Chunk, specId, release));
      } else {
        results.push({
          ...base, id: '',
          section_number: m2[1], section_title: m2[2],
          page_start: chunk.pageStart, verbatim_text: part2Text,
        });
      }
    }
    if (results.length > 0) return results;
  }

  // Fallback: split at ~SPLIT_TARGET tokens with OVERLAP
  const results: SpecChunk[] = [];
  let partNum = 1;
  let start = 0;
  while (start < words.length) {
    const end = Math.min(start + SPLIT_TARGET, words.length);
    const partText = words.slice(start, end).join(' ');
    if (tokenCount(partText) >= MIN_TOKENS) {
      results.push({
        id: '', spec_id: normalizeSpecId(specId), release,
        section_number: `${chunk.sectionNumber}.part${partNum}`,
        section_title: chunk.sectionTitle,
        page_start: chunk.pageStart, verbatim_text: partText,
      });
      partNum++;
    }
    const nextStart = end - OVERLAP;
    start = nextStart > start ? nextStart : end;
    if (end >= words.length) break;
  }
  return results;
}

export function chunkBySection(pages: ParsedPage[], specId: string, release: string): SpecChunk[] {
  const bfs = bodyFontSize(pages);
  const rawChunks: RawChunk[] = [];
  let current: RawChunk | null = null;
  // Pending split-heading state: some PDFs emit the section number and title
  // as two separate PDF text items at large font (e.g. "4.3" then "General").
  let pendingNum: string | null = null;
  let pendingPage = 0;

  for (const page of pages) {
    for (const item of page.items) {
      const trimmed = item.text.trim();
      const isLarge = item.fontSize > bfs;

      // Case 1: combined "4.3.1 General" in a single item (original behaviour)
      if (isLarge && HEADING_RE.test(trimmed)) {
        pendingNum = null; // clear any pending number
        if (current) rawChunks.push(current);
        const m = HEADING_RE.exec(trimmed)!;
        current = {
          sectionNumber: m[1],
          sectionTitle: m[2],
          pageStart: page.pageNumber,
          lines: [item.text],
        };
        continue;
      }

      // Case 2: bare section number at large font — hold it, wait for title
      if (isLarge && SECTION_NUM_RE.test(trimmed)) {
        pendingNum = trimmed;
        pendingPage = page.pageNumber;
        continue;
      }

      // Case 3: title follows a pending section number at large font
      // Reject ToC entries (dot leaders like "General ..........20") — they
      // contain runs of dots and a trailing page number
      const isTocEntry = /\.{3,}|\.+\s*\d+\s*$/.test(trimmed);
      if (pendingNum !== null && isLarge && trimmed.length > 0 && /^[A-Z]/.test(trimmed) && !isTocEntry) {
        if (current) rawChunks.push(current);
        current = {
          sectionNumber: pendingNum,
          sectionTitle: trimmed,
          pageStart: pendingPage,
          lines: [`${pendingNum} ${trimmed}`],
        };
        pendingNum = null;
        continue;
      }

      // Case 4: anything else at large font that didn't match — clear pending
      if (isLarge && trimmed.length > 0) {
        pendingNum = null;
      }

      if (current) {
        current.lines.push(item.text);
      }
    }
  }
  if (current) rawChunks.push(current);

  // De-duplication guard
  const seen = new Set<string>();
  const deduped: RawChunk[] = [];
  for (const chunk of rawChunks) {
    if (seen.has(chunk.sectionNumber)) {
      console.error(`[chunker] duplicate section_number ${chunk.sectionNumber}, keeping first`);
      continue;
    }
    seen.add(chunk.sectionNumber);
    deduped.push(chunk);
  }

  const nid = normalizeSpecId(specId);
  const results: SpecChunk[] = [];

  for (const chunk of deduped) {
    const text = chunk.lines.join('\n');
    const tc = tokenCount(text);

    // Chunk guard: discard tiny chunks
    if (tc < MIN_TOKENS) continue;

    // Long section split
    if (tc > MAX_TOKENS) {
      results.push(...splitLongChunk(chunk, specId, release));
      continue;
    }

    results.push({
      id: '',
      spec_id: nid,
      release,
      section_number: chunk.sectionNumber,
      section_title: chunk.sectionTitle,
      page_start: chunk.pageStart,
      verbatim_text: text,
    });
  }

  // Post-split de-duplication: remove collisions from split chunks
  const finalSeen = new Set<string>();
  const final: SpecChunk[] = [];
  for (const c of results) {
    if (finalSeen.has(c.section_number)) {
      console.error(`[chunker] post-split duplicate section_number ${c.section_number}, keeping first`);
      continue;
    }
    finalSeen.add(c.section_number);
    final.push(c);
  }

  return final;
}
