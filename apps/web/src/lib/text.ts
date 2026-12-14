/**
 * Lowercases and strips Vietnamese diacritics one character at a time, so the result has the
 * same length as the input and positions found in it can be mapped back to the original text.
 */
export function fold(value: string): string {
  let out = '';
  for (const ch of value) {
    if (ch === 'đ' || ch === 'Đ') { out += 'd'; continue; }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    out += (base.length === 1 ? base : ch).toLowerCase().slice(0, ch.length);
  }
  return out;
}

/** The distinct words of a search query, folded. */
export function queryWords(query: string | undefined | null): string[] {
  return [...new Set(fold(query ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
}
