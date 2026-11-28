import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
const MAX_PAGES = 120;
const MAX_PAGE_TEXT = 100_000;
const MAX_TOTAL_TEXT = 1_000_000;
const MAX_EXCERPTS = 12;
const MAX_EXCERPT_LENGTH = 1_000;

interface PdfLine {
  value: string;
  // Ordinal of the extracted line on the page, rather than a PDF coordinate.
  line: number;
}
interface ExtractedPage {
  page: number;
  lines: PdfLine[];
  uncertainEncoding: boolean;
}
export interface PageComparison {
  page: number;
  status: 'text-matches' | 'text-differs' | 'page-added' | 'page-removed' | 'indeterminate';
  approvedLineCount?: number;
  signedLineCount?: number;
  approvedExcerpts: PdfLine[];
  signedExcerpts: PdfLine[];
  orderOnly?: boolean;
  containsPriorityClause?: boolean;
}

const PRIORITY_TERMS = /phí|phat|phạt|thanh toán|hiệu lực|thời hạn|ủy quyền|đại diện|chấm dứt|mã số thuế|tài khoản|signatur|effective|termination|fee|payment/iu;

async function readPdf(bytes: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted();
  const task = getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, useSystemFonts: false,
    disableFontFace: true, stopAtErrors: true });
  const cancel = () => { void task.destroy().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const document = await task.promise;
    if (document.numPages > MAX_PAGES) throw new Error(`Chỉ đối chiếu PDF có tối đa ${MAX_PAGES} trang.`);
    const pages: ExtractedPage[] = [];
    let totalLength = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      signal.throwIfAborted();
      const page = await document.getPage(pageNumber);
      try {
        const content = await page.getTextContent({ disableNormalization: true });
        let length = 0;
        let uncertainEncoding = false;
        let parts: string[] = [];
        let previousY: number | undefined;
        let previousEndX: number | undefined;
        const lines: PdfLine[] = [];
        const finishLine = () => {
          const value = parts.join('').normalize('NFC').replace(/\s+/gu, ' ').trim();
          if (value.length) lines.push({ value, line: lines.length + 1 });
          parts = [];
          previousEndX = undefined;
        };
        for (const item of content.items) {
          if (!('str' in item)) continue;
          length += item.str.length;
          uncertainEncoding ||= /[\uFFFD\uE000-\uF8FF]/u.test(item.str);
          if (length > MAX_PAGE_TEXT || length + totalLength > MAX_TOTAL_TEXT) {
            throw new Error('PDF có quá nhiều nội dung chữ để đối chiếu trong trình duyệt.');
          }
          const [,,,, x, y] = item.transform;
          if (previousY !== undefined && Math.abs(y - previousY) > 2 && parts.length) finishLine();
          if (previousEndX !== undefined && x - previousEndX > 1) parts.push(' ');
          parts.push(item.str);
          previousY = y;
          previousEndX = x + item.width;
          if (item.hasEOL) finishLine();
        }
        finishLine();
        pages.push({ page: pageNumber, lines, uncertainEncoding });
        totalLength += length;
      } finally {
        page.cleanup();
      }
    }
    return pages;
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted) await task.destroy();
  }
}

// A multiset preserves repeated clauses when determining additions and removals.
function unmatched(source: PdfLine[], other: PdfLine[]) {
  const counts = new Map<string, number>();
  for (const { value } of other) counts.set(value, (counts.get(value) ?? 0) + 1);
  return source.filter(({ value }) => {
    const count = counts.get(value) ?? 0;
    if (!count) return true;
    counts.set(value, count - 1);
    return false;
  });
}

function excerpts(lines: PdfLine[]) {
  const priority = lines.filter(item => PRIORITY_TERMS.test(item.value));
  const ordinary = lines.filter(item => !PRIORITY_TERMS.test(item.value));
  return [...priority, ...ordinary].slice(0, MAX_EXCERPTS).sort((a, b) => a.line - b.line)
    .map(line => line.value.length > MAX_EXCERPT_LENGTH
      ? { ...line, value: `${line.value.slice(0, MAX_EXCERPT_LENGTH)}…` }
      : line);
}

export async function compareContractPdfs(approved: Uint8Array, signed: Uint8Array, signal: AbortSignal): Promise<PageComparison[]> {
  const originalPages = await readPdf(approved, signal);
  const signedPages = await readPdf(signed, signal);
  return comparePages(originalPages, signedPages);
}

export async function compareScannedPdfs(approved: Uint8Array, signed: Uint8Array, signal: AbortSignal): Promise<PageComparison[]> {
  const { readDocument } = await import('../ocr/readDocument');
  async function read(bytes: Uint8Array): Promise<ExtractedPage[]> {
    const file = new File([new Uint8Array(bytes)], 'contract.pdf', { type: 'application/pdf' });
    const pages = await readDocument(file, signal, () => {});
    return pages.map(({ page, text }) => ({ page, uncertainEncoding: false, lines: text.split(/\r?\n/u)
      .map((line, index) => ({ value: line.normalize('NFC').replace(/\s+/gu, ' ').trim(), line: index + 1 }))
      .filter(line => line.value) }));
  }
  return comparePages(await read(approved), await read(signed));
}

function comparePages(originalPages: ExtractedPage[], signedPages: ExtractedPage[]): PageComparison[] {
  return Array.from({ length: Math.max(originalPages.length, signedPages.length) }, (_, index) => {
    const original = originalPages[index];
    const submitted = signedPages[index];
    const base = { page: index + 1, approvedExcerpts: [], signedExcerpts: [] };
    if (!original) return { ...base, status: 'page-added', signedExcerpts: excerpts(submitted.lines) };
    if (!submitted) return { ...base, status: 'page-removed', approvedExcerpts: excerpts(original.lines) };
    if (!original.lines.length || !submitted.lines.length || original.uncertainEncoding || submitted.uncertainEncoding) {
      return { ...base, status: 'indeterminate' };
    }
    if (original.lines.length === submitted.lines.length && original.lines.every((line, i) => line.value === submitted.lines[i].value)) {
      return { ...base, status: 'text-matches' };
    }
    const removed = unmatched(original.lines, submitted.lines);
    const added = unmatched(submitted.lines, original.lines);
    return { ...base, status: 'text-differs', approvedLineCount: removed.length, signedLineCount: added.length,
      approvedExcerpts: excerpts(removed), signedExcerpts: excerpts(added),
      orderOnly: !removed.length && !added.length,
      containsPriorityClause: [...removed, ...added].some(item => PRIORITY_TERMS.test(item.value)),
    };
  });
}
