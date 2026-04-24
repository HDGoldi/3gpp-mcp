import { describe, test, expect } from 'vitest';
import { chunkBySection } from './chunker.js';
import type { ParsedPage } from './pdf.js';

function makePage(pageNumber: number, items: { text: string; fontSize: number }[]): ParsedPage {
  return { pageNumber, items };
}

/** Generate body text items at body font size */
function bodyItems(wordCount: number, fontSize: number): { text: string; fontSize: number }[] {
  const words = Array.from({ length: wordCount }, (_, i) => `word${i}`);
  // Split into lines of ~15 words
  const items: { text: string; fontSize: number }[] = [];
  for (let i = 0; i < words.length; i += 15) {
    items.push({ text: words.slice(i, i + 15).join(' '), fontSize });
  }
  return items;
}

describe('chunkBySection', () => {
  test('detects section boundaries by font size + heading regex', () => {
    const pages: ParsedPage[] = [
      makePage(1, [
        { text: '7.2 Some Section Title', fontSize: 14 },
        ...bodyItems(80, 10),
        { text: '7.3 Another Section', fontSize: 14 },
        ...bodyItems(80, 10),
      ]),
    ];
    const chunks = chunkBySection(pages, 'TS29274', 'Rel-19');
    expect(chunks.length).toBe(2);
    expect(chunks[0].section_number).toBe('7.2');
    expect(chunks[0].section_title).toBe('Some Section Title');
    expect(chunks[0].page_start).toBe(1);
    expect(chunks[1].section_number).toBe('7.3');
    expect(chunks[1].section_title).toBe('Another Section');
  });

  test('chunk guard: discards chunks with < 50 tokens', () => {
    const pages: ParsedPage[] = [
      makePage(1, [
        { text: '1.1 Tiny Section', fontSize: 14 },
        ...bodyItems(10, 10), // only ~10 words
        { text: '1.2 Normal Section', fontSize: 14 },
        ...bodyItems(80, 10),
      ]),
    ];
    const chunks = chunkBySection(pages, 'TS29274', 'Rel-19');
    expect(chunks.every((c) => c.section_number !== '1.1')).toBe(true);
    expect(chunks.some((c) => c.section_number === '1.2')).toBe(true);
  });

  test('long section split: >2000 tokens splits at subsection heading', () => {
    const pages: ParsedPage[] = [
      makePage(1, [
        { text: '5.1 Long Section', fontSize: 14 },
        ...bodyItems(1000, 10),
        { text: '5.1.1 Subsection Inside', fontSize: 14 },
        ...bodyItems(1200, 10),
      ]),
    ];
    const chunks = chunkBySection(pages, 'TS29274', 'Rel-19');
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.some((c) => c.section_number === '5.1')).toBe(true);
    expect(chunks.some((c) => c.section_number === '5.1.1')).toBe(true);
  });

  test('long section split: >2000 tokens no subsection → splits at ~1500 with overlap', () => {
    const pages: ParsedPage[] = [
      makePage(1, [
        { text: '6.1 Very Long Section', fontSize: 14 },
        ...bodyItems(2500, 10),
      ]),
    ];
    const chunks = chunkBySection(pages, 'TS29274', 'Rel-19');
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.some((c) => c.section_number.includes('.part'))).toBe(true);
  });

  test('de-duplication: duplicate section_number keeps first', () => {
    const pages: ParsedPage[] = [
      makePage(1, [
        { text: '3.1 First Occurrence', fontSize: 14 },
        ...bodyItems(80, 10),
      ]),
      makePage(2, [
        { text: '3.1 Duplicate Occurrence', fontSize: 14 },
        ...bodyItems(80, 10),
      ]),
    ];
    const chunks = chunkBySection(pages, 'TS29274', 'Rel-19');
    const matching = chunks.filter((c) => c.section_number === '3.1');
    expect(matching.length).toBe(1);
    expect(matching[0].section_title).toBe('First Occurrence');
  });

  test('normalizes spec_id', () => {
    const pages: ParsedPage[] = [
      makePage(1, [
        { text: '2.1 A Section', fontSize: 14 },
        ...bodyItems(80, 10),
      ]),
    ];
    const chunks = chunkBySection(pages, 'TS 29.274', 'Rel-19');
    expect(chunks.every((c) => c.spec_id === 'TS29274')).toBe(true);
  });
});
