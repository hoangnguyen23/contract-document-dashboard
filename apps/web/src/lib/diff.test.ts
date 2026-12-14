import { describe, expect, it } from 'vitest';
import { diffWords } from './diff';

const render = (parts: ReturnType<typeof diffWords>) =>
  parts.map((p) => (p.type === 'same' ? p.text : p.type === 'added' ? `[+${p.text}]` : `[-${p.text}]`)).join('');

describe('diffWords', () => {
  it('finds changed words', () => {
    expect(render(diffWords('Hạn mức 500 triệu đồng', 'Hạn mức 700 triệu đồng'))).toBe('Hạn mức [-500 ][+700 ]triệu đồng');
  });

  it('handles additions and removals at the ends', () => {
    expect(render(diffWords('a b', 'a b c'))).toBe('a b [+c]');
    expect(render(diffWords('', 'mới'))).toBe('[+mới]');
    expect(render(diffWords('cũ', ''))).toBe('[-cũ]');
    expect(render(diffWords('giống nhau', 'giống nhau'))).toBe('giống nhau');
  });

  it('keeps the original text when both sides are joined', () => {
    const before = 'Điều 1. Bên A cung cấp dịch vụ.\nĐiều 2. Phí 0,1%.';
    const after = 'Điều 1. Bên A cung cấp dịch vụ thu hộ.\nĐiều 2. Phí 0,2%.\nĐiều 3. Hiệu lực.';
    const parts = diffWords(before, after);
    expect(parts.filter((p) => p.type !== 'added').map((p) => p.text).join('')).toBe(before);
    expect(parts.filter((p) => p.type !== 'removed').map((p) => p.text).join('')).toBe(after);
  });
});
