import { createClient } from '@supabase/supabase-js';
import { loadConfig } from '../shared/config.js';
import { normalizeSpecId } from '../shared/normalize.js';
import { CORPUS } from './corpus.js';
import { fetchPdf, parsePdf } from './pdf.js';
import { chunkBySection } from './chunker.js';
import { embedChunks } from './embed.js';
import { upsertChunks } from './upsert.js';

async function main() {
  const config = loadConfig();
  const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey);

  const total = CORPUS.length;
  let success = 0;
  let totalChunks = 0;
  const skippedIds: string[] = [];

  for (let n = 0; n < total; n++) {
    const entry = CORPUS[n];
    const specId = normalizeSpecId(entry.specId);
    const label = `[${n + 1}/${total}] ${specId} Rel-${entry.release}`;
    const t0 = Date.now();

    try {
      // Fetch PDF
      let data: ArrayBuffer;
      try {
        data = await fetchPdf(entry.url, (attempt, err) => {
          console.log(`${label}: fetch failed (attempt ${attempt}/3, retrying...)`);
        });
      } catch {
        console.log(`${label}: fetch failed (attempt 3/3) — SKIPPED`);
        skippedIds.push(specId);
        continue;
      }

      const sizeMB = (data.byteLength / 1_048_576).toFixed(1);
      const pages = await parsePdf(data);
      const chunks = chunkBySection(pages, entry.specId, entry.release);

      // OBS-02: Assert chunk count is in expected range
      if (chunks.length < 50 || chunks.length > 1000) {
        console.warn(`[OBS-02] ${specId} chunk count ${chunks.length} outside expected 50–1000 range — check bodyFontSize heuristic`);
      }

      const batches = Math.ceil(chunks.length / 100);
      await embedChunks(chunks, config.openaiApiKey, (attempt, err) => {
        console.log(`${label}: embed retry ${attempt}/3 — ${err.message}`);
      });
      await upsertChunks(chunks, supabase);

      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `${label}: fetched (${sizeMB}MB) → ${chunks.length} chunks → embedded (${batches} batches) → upserted • done (${elapsed}s)`,
      );
      success++;
      totalChunks += chunks.length;
    } catch (err) {
      console.error(`${label}: ERROR — ${err instanceof Error ? err.message : err}`);
      skippedIds.push(specId);
    }
  }

  const skipped = skippedIds.length;
  const skippedSuffix = skipped > 0 ? ` (${skippedIds.join(', ')} — fetch failed)` : '';
  console.log(
    `Done: ${success}/${total} specs ingested. ${skipped} skipped${skippedSuffix}. Total: ${totalChunks} chunks.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
