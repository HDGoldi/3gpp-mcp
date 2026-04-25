import OpenAI from 'openai';
import type { SpecChunk } from '../shared/types.js';

export async function embedChunks(
  chunks: SpecChunk[],
  apiKey: string,
  onRetry?: (attempt: number, err: Error) => void,
): Promise<SpecChunk[]> {
  const client = new OpenAI({ apiKey });
  const batchSize = 100;
  const delays = [2000, 4000, 8000];

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const batchIndex = Math.floor(i / batchSize) + 1;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await client.embeddings.create({
          model: 'text-embedding-3-small',
          input: batch.map((c) => c.verbatim_text),
        });
        for (let j = 0; j < batch.length; j++) {
          batch[j].embedding = res.data[j].embedding;
        }
        break; // success — exit retry loop
      } catch (err) {
        if (attempt === 2) {
          throw new Error(`OpenAI embedding failed on batch ${batchIndex} after 3 attempts: ${err instanceof Error ? err.message : err}`);
        }
        onRetry?.(attempt + 1, err instanceof Error ? err : new Error(String(err)));
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
    }

    if (i + batchSize < chunks.length) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return chunks;
}
