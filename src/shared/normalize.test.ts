import { describe, test, expect } from 'vitest';
import { normalizeSpecId } from './normalize.js';

describe('normalizeSpecId', () => {
  test('"TS 29.274" → "TS29274"', () => {
    expect(normalizeSpecId('TS 29.274')).toBe('TS29274');
  });

  test('"29.274" → "TS29274"', () => {
    expect(normalizeSpecId('29.274')).toBe('TS29274');
  });

  test('"ts29274" → "TS29274"', () => {
    expect(normalizeSpecId('ts29274')).toBe('TS29274');
  });

  test('already canonical "TS29274" → "TS29274"', () => {
    expect(normalizeSpecId('TS29274')).toBe('TS29274');
  });

  test('"TS 29.060" → "TS29060"', () => {
    expect(normalizeSpecId('TS 29.060')).toBe('TS29060');
  });
});
