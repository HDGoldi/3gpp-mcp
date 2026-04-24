import OpenAI from 'openai';
import type { SpecChunk } from '../shared/types.js';

export async function embedChunks(chunks: SpecChunk[], apiKey: string): Promise<SpecChunk[]> {
  const client = new OpenAI({ apiKey });
  const batchSize = 100;
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const batchIndex = Math.floor(i / batchSize) + 1;
    try {
      const res = await client.embeddings.create({
        model: 'text-embedding-3-small',
        input: batch.map((c) => c.verbatim_text),
      });
      for (let j = 0; j < batch.length; j++) {
        batch[j].embedding = res.data[j].embedding;
      }
    } catch (err) {
      throw new Error(`OpenAI embedding failed on batch ${batchIndex}: ${err instanceof Error ? err.message : err}`);
    }
    if (i + batchSize < chunks.length) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return chunks;
}
