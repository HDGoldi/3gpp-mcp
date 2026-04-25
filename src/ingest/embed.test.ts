import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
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
    vi.useFakeTimers();
    mockCreate.mockImplementation(({ input }: { input: string[] }) => ({
      data: input.map(() => ({ embedding: new Array(1536).fill(0.1) })),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('batches chunks in groups of 100', async () => {
    const chunks = Array.from({ length: 250 }, (_, i) => makeChunk(`c${i}`));
    const promise = embedChunks(chunks, 'key');
    await vi.runAllTimersAsync();
    await promise;
    expect(mockCreate).toHaveBeenCalledTimes(3);
  });

  test('populates embedding field on each chunk', async () => {
    const chunks = [makeChunk('a'), makeChunk('b')];
    const promise = embedChunks(chunks, 'key');
    await vi.runAllTimersAsync();
    const result = await promise;
    expect(result[0].embedding).toBeDefined();
    expect(result[0].embedding!.length).toBe(1536);
    expect(result[1].embedding).toBeDefined();
  });

  test('throws descriptive error after 3 failed attempts', async () => {
    mockCreate.mockRejectedValue(new Error('rate limit'));
    const chunks = [makeChunk('a')];
    // Attach rejection handler before running timers to avoid unhandled rejection warning
    const promise = embedChunks(chunks, 'key');
    const assertion = expect(promise).rejects.toThrow('batch 1 after 3 attempts');
    await vi.runAllTimersAsync();
    await assertion;
  });

  test('retries and succeeds on second attempt', async () => {
    mockCreate
      .mockRejectedValueOnce(new Error('rate limit'))
      .mockImplementation(({ input }: { input: string[] }) => ({
        data: input.map(() => ({ embedding: new Array(1536).fill(0.1) })),
      }));
    const chunks = [makeChunk('a')];
    const promise = embedChunks(chunks, 'key');
    await vi.runAllTimersAsync();
    const result = await promise;
    expect(result[0].embedding).toBeDefined();
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('calls onRetry callback on retry', async () => {
    mockCreate
      .mockRejectedValueOnce(new Error('rate limit'))
      .mockImplementation(({ input }: { input: string[] }) => ({
        data: input.map(() => ({ embedding: new Array(1536).fill(0.1) })),
      }));
    const onRetry = vi.fn();
    const chunks = [makeChunk('a')];
    const promise = embedChunks(chunks, 'key', onRetry);
    await vi.runAllTimersAsync();
    await promise;
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error));
  });
});
