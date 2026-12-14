import { describe, expect, it } from 'vitest';
import { imagesToPdf } from './imagesToPdf';

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

describe('imagesToPdf', () => {
  it('puts one JPEG per page with a valid cross-reference table', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const pdf = imagesToPdf([{ bytes: jpeg, width: 1200, height: 1700 }, { bytes: jpeg, width: 1700, height: 1200 }]);
    const s = text(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('/Count 2');
    expect(s.match(/\/Filter \/DCTDecode/g)).toHaveLength(2);
    expect(s).toContain('/MediaBox [0 0 595 842]');
    expect(s).toContain('/MediaBox [0 0 842 595]');

    // Every xref entry points at the start of its object.
    const xrefAt = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const entries = s.slice(xrefAt).split('\n').slice(3, 3 + 7).map((line) => Number(line.slice(0, 10)));
    entries.forEach((offset, i) => expect(s.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });

  it('refuses an empty list', () => {
    expect(() => imagesToPdf([])).toThrow();
  });
});
