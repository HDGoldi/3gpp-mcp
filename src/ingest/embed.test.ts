import { describe, test, expect, vi, beforeEach } from 'vitest';
import { embedChunks } from './embed.js';
import type { SpecChunk } from '../shared/types.js';

const mockCreate = vi.fn();

vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    embeddings: { create: mockCreate },
  })),
}));

function makeChunk(id: string): SpecChunk {
  return {
    id, spec_id: 'TS29274', release: '19.4.0',
    section_number: '7.1', section_title: 'Test',
    page_start: 1, verbatim_text: `text for ${id}`,
  };
}

describe('embedChunks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockImplementation(({ input }: { input: string[] }) => ({
      data: input.map(() => ({ embedding: new Array(1536).fill(0.1) })),
    }));
  });

  test('batches chunks in groups of 100', async () => {
    const chunks = Array.from({ length: 250 }, (_, i) => makeChunk(`c${i}`));
    await embedChunks(chunks, 'key');
    expect(mockCreate).toHaveBeenCalledTimes(3);
  });

  test('populates embedding field on each chunk', async () => {
    const chunks = [makeChunk('a'), makeChunk('b')];
    const result = await embedChunks(chunks, 'key');
    expect(result[0].embedding).toBeDefined();
    expect(result[0].embedding!.length).toBe(1536);
    expect(result[1].embedding).toBeDefined();
  });

  test('throws descriptive error on OpenAI failure', async () => {
    mockCreate.mockRejectedValue(new Error('rate limit'));
    const chunks = [makeChunk('a')];
    await expect(embedChunks(chunks, 'key')).rejects.toThrow('batch 1');
  });
});
