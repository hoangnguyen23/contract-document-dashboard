import type React from 'react';
import { fold } from '@/lib/text';

/** Marks every occurrence of the search words in `text`, ignoring case and Vietnamese diacritics. */
export function Highlight({ text, words }: { text: string | null | undefined; words: string[] }) {
  if (!text) return null;
  if (words.length === 0) return <>{text}</>;
  const folded = fold(text);
  const marks: [number, number][] = [];
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) marks.push([at, at + word.length]);
  }
  if (marks.length === 0) return <>{text}</>;
  marks.sort((a, b) => a[0] - b[0]);
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of marks) {
    if (end <= cursor) continue;
    const from = Math.max(start, cursor);
    if (from > cursor) parts.push(text.slice(cursor, from));
    parts.push(<mark key={from} className="bg-amber-200/80 dark:bg-amber-400/30 text-inherit rounded-sm">{text.slice(from, end)}</mark>);
    cursor = end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}
