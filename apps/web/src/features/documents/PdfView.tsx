import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { fold } from '@/lib/text';

GlobalWorkerOptions.workerSrc = pdfWorker;

/** Marks every occurrence of the words inside one text-layer span, the way pdf.js's own find bar does. */
function markSpan(span: HTMLElement, words: string[]): HTMLElement[] {
  const text = span.dataset.text ?? span.textContent ?? '';
  span.dataset.text = text;
  const folded = fold(text);
  const ranges: [number, number][] = [];
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) ranges.push([at, at + word.length]);
  }
  span.textContent = text;
  if (ranges.length === 0) return [];
  ranges.sort((a, b) => a[0] - b[0]);
  span.textContent = '';
  const marks: HTMLElement[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (end <= cursor) continue;
    const from = Math.max(start, cursor);
    if (from > cursor) span.append(text.slice(cursor, from));
    const mark = document.createElement('span');
    mark.className = 'highlight appended';
    mark.textContent = text.slice(from, end);
    span.append(mark);
    marks.push(mark);
    cursor = end;
  }
  if (cursor < text.length) span.append(text.slice(cursor));
  return marks;
}

interface PageState { width: number; height: number }

/**
 * Renders a PDF with pdf.js so search words can be highlighted in place. Pages render lazily when they
 * scroll into view, so long files stay light. `onMatches` reports the highlighted elements in page order.
 */
export function PdfView({ url, words, onMatches, className, overlay }: {
  url: string;
  words: string[];
  onMatches?: (marks: HTMLElement[]) => void;
  className?: string;
  /** Drawn over each page (page notes); kept outside the element pdf.js repaints. */
  overlay?: (page: number) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PageState[]>([]);
  const [error, setError] = useState(false);
  const [width, setWidth] = useState(0);
  const rendered = useRef(new Map<number, HTMLElement[]>());
  const wordsRef = useRef(words);
  const onMatchesRef = useRef(onMatches);
  wordsRef.current = words;
  onMatchesRef.current = onMatches;

  useEffect(() => {
    let cancelled = false;
    const task = getDocument({ url, withCredentials: true });
    rendered.current = new Map();
    setPdf(null);
    setError(false);
    task.promise.then(async (doc) => {
      const sizes: PageState[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const viewport = (await doc.getPage(i)).getViewport({ scale: 1 });
        sizes.push({ width: viewport.width, height: viewport.height });
      }
      if (!cancelled) { setPages(sizes); setPdf(doc); }
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; void task.destroy(); };
  }, [url]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth - 28));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const report = () => {
    const all = [...rendered.current.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, marks]) => marks);
    onMatchesRef.current?.(all);
  };

  // Re-mark already rendered pages when the words change.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    element.querySelectorAll<HTMLElement>('[data-page]').forEach((page) => {
      const number = Number(page.dataset.page);
      if (!rendered.current.has(number)) return;
      const marks = [...page.querySelectorAll<HTMLElement>('.textLayer > span, .textLayer .markedContent > span')]
        .flatMap((span) => markSpan(span, words));
      rendered.current.set(number, marks);
    });
    report();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words.join(' ')]);

  useEffect(() => {
    const element = scroller.current;
    if (!pdf || !element || width <= 0) return;
    rendered.current = new Map();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const holder = entry.target as HTMLElement;
        observer.unobserve(holder);
        void renderPage(holder);
      }
    }, { root: element, rootMargin: '600px 0px' });

    async function renderPage(holder: HTMLElement) {
      const number = Number(holder.dataset.page);
      const page = await pdf!.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const scale = width / base.width;
      const viewport = page.getViewport({ scale });
      const ratio = window.devicePixelRatio || 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const layer = document.createElement('div');
      layer.className = 'textLayer';
      holder.replaceChildren(canvas, layer);
      holder.style.setProperty('--scale-factor', String(scale));
      holder.style.setProperty('--total-scale-factor', String(scale));
      await page.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] }).promise;
      const text = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
      await text.render();
      rendered.current.set(number, text.textDivs.flatMap((span) => markSpan(span, wordsRef.current)));
      report();
    }

    element.querySelectorAll('[data-page]').forEach((holder) => observer.observe(holder));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, width]);

  if (error) return <p className="p-6 text-sm text-rose-600">Không mở được tệp PDF để xem trước. Bạn vẫn có thể tải xuống.</p>;
  return (
    <div ref={scroller} className={`overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-950 p-3 space-y-3 ${className ?? 'h-[70vh]'}`}>
      {!pdf && <p className="text-sm text-slate-500">Đang mở tệp…</p>}
      {pdf && width > 0 && pages.map((size, i) => (
        <div key={i} className="relative mx-auto" style={{ width, height: (size.height * width) / size.width }}>
          <div data-page={i + 1} className="absolute inset-0 bg-white shadow"
            style={{ ['--scale-round-x' as string]: '1px', ['--scale-round-y' as string]: '1px' }} />
          {overlay?.(i + 1)}
        </div>
      ))}
    </div>
  );
}
