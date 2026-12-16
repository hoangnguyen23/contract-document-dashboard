import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { Highlight } from '@/components/ui/Highlight';
import { Select } from '@/components/ui/Form';
import { archiveApi } from '@/lib/archiveApi';
import { diffWords } from '@/lib/diff';
import { formatDateTime, formatSize, ocrLabels } from '@/lib/format';
import type { DocumentSummary, DocumentVersion } from '@/types/archive';
import { PdfView } from './PdfView';

/** Find-in-document bar: counts matches and steps through them. */
export function FindBar({ value, onChange, marks, note }: {
  value: string;
  onChange: (value: string) => void;
  marks: HTMLElement[];
  note?: string;
}) {
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(0); }, [marks]);
  useEffect(() => {
    marks.forEach((m, i) => m.classList.toggle('selected', i === index));
  }, [marks, index]);

  function go(step: number) {
    if (marks.length === 0) return;
    const next = (index + step + marks.length) % marks.length;
    setIndex(next);
    marks[next].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative flex-1 min-w-[12rem]">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Tìm trong tài liệu (không cần dấu)"
          aria-label="Tìm trong tài liệu"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1); } }}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      {value.trim() && (
        <span className="text-xs text-slate-500 tabular-nums" role="status">
          {marks.length ? `${index + 1}/${marks.length} kết quả` : 'Không thấy'}
        </span>
      )}
      <button type="button" aria-label="Kết quả trước" onClick={() => go(-1)} disabled={!marks.length}
        className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"><ChevronUp className="w-4 h-4" /></button>
      <button type="button" aria-label="Kết quả sau" onClick={() => go(1)} disabled={!marks.length}
        className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"><ChevronDown className="w-4 h-4" /></button>
      {note && <p className="basis-full text-xs text-slate-500 dark:text-slate-400">{note}</p>}
    </div>
  );
}

/** The extracted text of a version (PDF text layer or OCR), with the find words marked. */
export function TextPanel({ doc, version, words, onMatches }: {
  doc: DocumentSummary;
  version: DocumentVersion;
  words: string[];
  onMatches: (marks: HTMLElement[]) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const text = useQuery({
    queryKey: ['document-text', doc.id, version.versionNo, version.ocrStatus],
    queryFn: () => archiveApi.versionText(doc.id, version.versionNo),
    enabled: version.scanStatus !== 'INFECTED',
  });
  const key = words.join(' ');
  useEffect(() => {
    onMatches(box.current ? [...box.current.querySelectorAll<HTMLElement>('mark')] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text.data, key]);

  const empty = version.ocrStatus === 'PENDING'
    ? 'Máy chủ đang đọc chữ trong tệp này. Nội dung sẽ hiện sau ít giây.'
    : version.ocrStatus === 'FAILED' ? 'Không đọc được chữ trong tệp này.' : 'Tệp này không có nội dung chữ để tìm kiếm.';
  return (
    <div ref={box} className="h-[70vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
      {text.isLoading ? 'Đang tải nội dung…' : text.data?.text ? <Highlight text={text.data.text} words={words} /> : <span className="text-slate-500">{empty}</span>}
    </div>
  );
}

export function FilePreview({ doc, version, words, onMatches, height = 'h-[70vh]', overlay }: {
  doc: DocumentSummary;
  version: DocumentVersion;
  words: string[];
  onMatches?: (marks: HTMLElement[]) => void;
  height?: string;
  overlay?: (page: number) => ReactNode;
}) {
  if (version.scanStatus === 'PENDING' || version.scanStatus === 'INFECTED')
    return (
      <div className={`flex items-center justify-center rounded-xl border border-dashed text-sm p-6 text-center ${height} ${version.scanStatus === 'INFECTED' ? 'border-rose-300 text-rose-600' : 'border-slate-300 dark:border-slate-700 text-slate-500'}`}>
        {version.scanStatus === 'INFECTED' ? 'Tệp bị phát hiện mã độc nên không thể mở.' : 'Tệp đang được quét virus. Bản xem trước sẽ hiện khi quét xong.'}
      </div>
    );
  const url = archiveApi.contentUrl(doc.id, version.versionNo);
  if (version.contentType === 'application/pdf') return <PdfView url={url} words={words} onMatches={onMatches} className={height} overlay={overlay} />;
  return (
    <div className={`flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 overflow-auto ${height}`}>
      <div className="relative max-w-full max-h-full">
        <img src={url} alt={version.originalName} className="block max-w-full max-h-[68vh] object-contain" draggable={false} />
        {overlay?.(1)}
      </div>
    </div>
  );
}

/** Two versions side by side: file facts, both previews and a word-level diff of their text. */
export function VersionCompare({ doc, versions }: { doc: DocumentSummary; versions: DocumentVersion[] }) {
  const [left, setLeft] = useState(versions[1]?.versionNo ?? versions[0].versionNo);
  const [right, setRight] = useState(versions[0].versionNo);
  const a = versions.find((v) => v.versionNo === left)!;
  const b = versions.find((v) => v.versionNo === right)!;
  const textA = useQuery({ queryKey: ['document-text', doc.id, a.versionNo, a.ocrStatus], queryFn: () => archiveApi.versionText(doc.id, a.versionNo), enabled: a.scanStatus !== 'INFECTED' });
  const textB = useQuery({ queryKey: ['document-text', doc.id, b.versionNo, b.ocrStatus], queryFn: () => archiveApi.versionText(doc.id, b.versionNo), enabled: b.scanStatus !== 'INFECTED' });
  const parts = useMemo(
    () => (textA.data && textB.data ? diffWords(textA.data.text ?? '', textB.data.text ?? '') : null),
    [textA.data, textB.data],
  );
  const words = (type: 'added' | 'removed') =>
    parts?.filter((p) => p.type === type).reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0) ?? 0;

  const pick = (value: number, set: (n: number) => void, label: string) => (
    <Select aria-label={label} value={value} onChange={(e) => set(Number(e.target.value))}>
      {versions.map((v) => <option key={v.versionNo} value={v.versionNo}>Phiên bản {v.versionNo}{v.versionNo === doc.currentVersion ? ' (hiện hành)' : ''}</option>)}
    </Select>
  );
  const facts = (v: DocumentVersion) => (
    <p className="text-xs text-slate-500 dark:text-slate-400">
      {v.originalName} · {formatSize(v.sizeBytes)} · {v.uploadedByName ?? '—'} · {formatDateTime(v.uploadedAt)}
      {ocrLabels[v.ocrStatus] && <> · {ocrLabels[v.ocrStatus]}</>}
    </p>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">{pick(left, setLeft, 'Phiên bản bên trái')}{facts(a)}<FilePreview doc={doc} version={a} words={[]} height="h-[45vh]" /></div>
        <div className="space-y-2">{pick(right, setRight, 'Phiên bản bên phải')}{facts(b)}<FilePreview doc={doc} version={b} words={[]} height="h-[45vh]" /></div>
      </div>
      {a.sha256 === b.sha256 ? (
        <p className="rounded-lg bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">Hai phiên bản có nội dung tệp giống hệt nhau (cùng mã SHA-256).</p>
      ) : (
        <div className="space-y-2">
          <h4 className="eyebrow">
            Khác biệt về nội dung chữ {parts && <span className="normal-case font-normal">· <span className="text-emerald-600">+{words('added')} từ</span> · <span className="text-rose-600">−{words('removed')} từ</span></span>}
          </h4>
          <div className="max-h-[40vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-sm leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-slate-200">
            {!parts ? 'Đang tải nội dung…'
              : parts.every((p) => p.type === 'same') ? <span className="text-slate-500">Nội dung chữ giống nhau; tệp khác nhau ở định dạng hoặc hình ảnh.</span>
              : parts.map((p, i) => p.type === 'same' ? <span key={i}>{p.text}</span>
                : p.type === 'added' ? <ins key={i} className="no-underline bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200 rounded-sm">{p.text}</ins>
                : <del key={i} className="bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200 rounded-sm">{p.text}</del>)}
          </div>
          <p className="text-xs text-slate-500">Xanh: chữ có trong phiên bản bên phải mà bên trái không có. Đỏ gạch ngang: chữ bị bỏ đi.</p>
        </div>
      )}
    </div>
  );
}
