/**
 * Normalize a 3GPP spec identifier to canonical form.
 * "TS 29.274" → "TS29274", "29.274" → "TS29274", "ts29274" → "TS29274"
 */
export function normalizeSpecId(input: string): string {
  let s = input.replace(/[\s.]/g, '').toUpperCase();
  if (/^\d/.test(s)) s = 'TS' + s;
  return s;
}
