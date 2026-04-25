import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');

export interface ParsedPage {
  pageNumber: number;
  items: { text: string; fontSize: number }[];
}

export async function fetchPdf(
  url: string,
  onRetry?: (attempt: number, err: Error) => void,
): Promise<ArrayBuffer> {
  const delays = [1000, 2000, 4000];
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; 3gpp-mcp-ingest/1.0)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.arrayBuffer();
    } catch (err) {
      if (attempt === 2) throw err;
      onRetry?.(attempt + 1, err as Error);
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  throw new Error('unreachable');
}

export async function parsePdf(data: ArrayBuffer): Promise<ParsedPage[]> {
  const doc = await getDocument({ data }).promise;
  const pages: ParsedPage[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const items = content.items
      .filter((it: any) => 'str' in it)
      .map((it: any) => ({
        text: it.str as string,
        fontSize: Math.abs(it.transform?.[0] ?? 12) as number,
      }));
    pages.push({ pageNumber: i, items });
  }
  return pages;
}
