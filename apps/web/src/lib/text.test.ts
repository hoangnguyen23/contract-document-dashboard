import { describe, expect, it } from 'vitest';
import { fold, queryWords } from './text';

describe('fold', () => {
  it('removes Vietnamese diacritics and keeps the length', () => {
    const text = 'Giấy Ủy Quyền Đặc Biệt';
    expect(fold(text)).toBe('giay uy quyen dac biet');
    expect(fold(text)).toHaveLength(text.length);
  });

  it('matches the server for decomposed input', () => {
    expect(fold('Hợp đồng'.normalize('NFD')).replace(/[̀-ͯ]/g, '')).toBe('hop dong');
  });
});

describe('queryWords', () => {
  it('splits on punctuation and drops duplicates like the server does', () => {
    expect(queryWords('  Hợp đồng, HOP dong; 15/2026 ')).toEqual(['hop', 'dong', '15', '2026']);
    expect(queryWords('')).toEqual([]);
    expect(queryWords(undefined)).toEqual([]);
  });
});
