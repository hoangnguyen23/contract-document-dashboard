import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Highlight } from './Highlight';

const html = (text: string, words: string[]) =>
  renderToStaticMarkup(<Highlight text={text} words={words} />).replace(/ class="[^"]*"/g, '');

describe('Highlight', () => {
  it('marks words regardless of case and diacritics', () => {
    expect(html('Giấy Ủy quyền', ['uy', 'quyen'])).toBe('Giấy <mark>Ủy</mark> <mark>quyền</mark>');
  });

  it('merges overlapping matches and leaves text without matches alone', () => {
    expect(html('hopdong', ['hop', 'opd'])).toBe('<mark>hop</mark><mark>d</mark>ong');
    expect(html('Biên bản', ['xyz'])).toBe('Biên bản');
    expect(html('Biên bản', [])).toBe('Biên bản');
  });
});
