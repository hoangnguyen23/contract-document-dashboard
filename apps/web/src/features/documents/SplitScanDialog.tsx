import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Crop, Eraser, Layers, Loader2, RotateCw, Scissors } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { insightApi } from '@/lib/insightApi';
import type { ScanAnalysis, SplitPart } from '@/types/insights';
import { useDocumentTypes } from './DocumentFields';
import { suggestType } from './suggestType';
import { FileDrop, checkFile } from './UploadDialog';
import { partsFromCuts } from './splitParts';

GlobalWorkerOptions.workerSrc = pdfWorker;


function Thumb({ pdf, page, width = 92 }: { pdf: PDFDocumentProxy; page: number; width?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    void pdf.getPage(page).then((p) => {
      if (cancelled || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({ scale: width / base.width });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      void p.render({ canvas: canvas.current, viewport }).promise.catch(() => {});
    });
    return () => { cancelled = true; };
  }, [pdf, page, width]);
  return <canvas ref={canvas} className="block bg-white shadow-sm rounded-sm" style={{ width }} />;
}

/**
 * One scan of a whole stack of papers: the server straightens pages, drops blank ones, trims the desk and finds where
 * each paper starts; the user checks the cuts and the details, then every part is stored as its own document.
 */
export default function SplitScanDialog({ dossierId, open, file: initial, onClose, onSaved }: { dossierId: string; open: boolean; file?: File | null; onClose: () => void; onSaved?: () => void }) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const types = useDocumentTypes();
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<ScanAnalysis | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [busy, setBusy] = useState<'reading' | 'saving' | null>(null);
  const [error, setError] = useState<string>();
  const [cuts, setCuts] = useState<Set<number>>(new Set());
  const [forms, setForms] = useState<Record<number, SplitPart>>({});

  const reset = () => { setFile(null); setAnalysis(null); setPdf(null); setCuts(new Set()); setForms({}); setError(undefined); };
  useEffect(() => { if (open) { reset(); if (initial) void analyze(initial); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, initial]);

  async function analyze(f: File) {
    const problem = checkFile(f);
    if (problem) { setError(problem); return; }
    setFile(f);
    setError(undefined);
    setBusy('reading');
    try {
      const result = await insightApi.analyzeScan(dossierId, f);
      setAnalysis(result);
      setCuts(new Set(result.segments.map((s) => s.fromPage)));
      const bytes = Uint8Array.from(atob(result.pdfBase64), (c) => c.charCodeAt(0));
      setPdf(await getDocument({ data: bytes }).promise);
    } catch (e) {
      showApiError(e);
      setFile(null);
    } finally {
      setBusy(null);
    }
  }

  const kept = analysis?.keptPages ?? 0;
  const parts = useMemo(() => partsFromCuts(cuts, kept), [cuts, kept]);
  const keptPages = analysis?.pages.filter((p) => p.kept) ?? [];

  /** What the server read for a part: its own segment when the cut matches, otherwise the start of its first page. */
  const formFor = (from: number, to: number): SplitPart => {
    const saved = forms[from];
    if (saved && saved.toPage === to) return saved;
    const seg = analysis?.segments.find((s) => s.fromPage === from && s.toPage === to) ?? analysis?.segments.find((s) => s.fromPage === from);
    const start = seg?.textStart ?? keptPages[from - 1]?.textStart ?? '';
    const typeCode = start ? suggestType(start, types.data ?? []) : '';
    const typeName = types.data?.find((t) => t.code === typeCode)?.name;
    return {
      fromPage: from, toPage: to, typeCode,
      title: saved?.title ?? (typeName ? `${typeName}${seg?.fields.documentNumber ? ` số ${seg.fields.documentNumber}` : ''}` : `Giấy tờ trang ${from}–${to}`),
      documentNumber: saved?.documentNumber ?? seg?.fields.documentNumber ?? '', issuedOn: saved?.issuedOn ?? seg?.fields.issuedOn ?? '',
      expiresOn: saved?.expiresOn ?? seg?.fields.expiresOn ?? '',
    };
  };
  const setForm = (p: SplitPart) => setForms((all) => ({ ...all, [p.fromPage]: p }));

  async function save() {
    if (!analysis || !file) return;
    const list = parts.map((p) => formFor(p.fromPage, p.toPage));
    const missing = list.find((p) => !p.typeCode || !p.title.trim());
    if (missing) { setError(`Phần trang ${missing.fromPage}–${missing.toPage} còn thiếu loại hoặc tên tài liệu.`); return; }
    setBusy('saving');
    try {
      const blob = new Blob([Uint8Array.from(atob(analysis.pdfBase64), (c) => c.charCodeAt(0))], { type: 'application/pdf' });
      const name = file.name.replace(/\.(pdf|jpe?g|png)$/i, '') + ' (đã làm sạch).pdf';
      const created = await insightApi.splitUpload(dossierId, blob, name, list);
      success(`Đã tách thành ${created.length} tài liệu`, 'Mỗi tài liệu đang được quét virus và đọc chữ.');
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['dossier', dossierId] });
      (onSaved ?? onClose)();
    } catch (e) {
      showApiError(e);
    } finally {
      setBusy(null);
    }
  }

  const removed = analysis?.pages.filter((p) => !p.kept).length ?? 0;
  const turned = analysis?.pages.filter((p) => p.kept && p.rotation).length ?? 0;
  const cropped = analysis?.pages.filter((p) => p.cropped).length ?? 0;

  return (
    <Modal open={open} onClose={busy === 'saving' ? () => {} : onClose} title="Tách một tệp scan nhiều giấy tờ" size="xl" footer={analysis ? (
      <>
        <Button variant="outline" onClick={reset} disabled={!!busy}>Chọn tệp khác</Button>
        <Button onClick={() => void save()} isLoading={busy === 'saving'}><Scissors className="w-4 h-4" /> Lưu {parts.length} tài liệu</Button>
      </>
    ) : undefined}>
      <div className="space-y-4" data-testid="split-scan">
        {!analysis && !busy && (
          <FileDrop onFiles={(f) => f[0] && void analyze(f[0])} error={error} label={
            <span className="text-sm text-slate-600 dark:text-slate-400">Chọn tệp scan cả xấp giấy tờ (PDF nhiều trang hoặc ảnh chụp, tối đa 30 trang).
              <span className="block text-xs mt-1">Máy sẽ xoay trang ngược, bỏ trang trắng, cắt mép bàn trong ảnh chụp và tìm chỗ bắt đầu từng giấy tờ.</span></span>
          } />
        )}
        {busy === 'reading' && (
          <div className="flex flex-col items-center gap-2 py-12 text-sm text-slate-500" role="status">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
            Đang xoay trang, bỏ trang trắng, cắt mép bàn và đọc chữ từng trang… (vài giây mỗi trang ảnh)
          </div>
        )}
        {analysis && (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1"><Layers className="inline w-3.5 h-3.5 mr-1" />{analysis.originalPages} trang gốc → {kept} trang giữ lại</span>
              {removed > 0 && <span className="rounded-full bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200 px-2.5 py-1"><Eraser className="inline w-3.5 h-3.5 mr-1" />Bỏ {removed} trang trắng</span>}
              {turned > 0 && <span className="rounded-full bg-sky-50 text-sky-800 dark:bg-sky-500/10 dark:text-sky-200 px-2.5 py-1"><RotateCw className="inline w-3.5 h-3.5 mr-1" />Xoay lại {turned} trang</span>}
              {cropped > 0 && <span className="rounded-full bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200 px-2.5 py-1"><Crop className="inline w-3.5 h-3.5 mr-1" />Cắt mép bàn {cropped} trang</span>}
              <span className="rounded-full bg-indigo-50 text-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-200 px-2.5 py-1"><Scissors className="inline w-3.5 h-3.5 mr-1" />{parts.length} giấy tờ</span>
              <span className="text-slate-500 self-center">{(analysis.millis / 1000).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} giây</span>
            </div>
            <p className="text-xs text-slate-500">Bấm vào khe giữa hai trang để thêm hoặc bỏ một đường cắt.</p>
            <div className="flex items-end gap-0 overflow-x-auto pb-2" data-testid="page-strip">
              {keptPages.map((p, i) => {
                const n = i + 1;
                return (
                  <div key={p.index} className="flex items-end">
                    {n > 1 && (
                      <button type="button" aria-label={cuts.has(n) ? `Bỏ đường cắt trước trang ${n}` : `Cắt trước trang ${n}`} aria-pressed={cuts.has(n)}
                        onClick={() => setCuts((c) => { const next = new Set(c); if (next.has(n)) next.delete(n); else next.add(n); return next; })}
                        className={`relative self-stretch mx-0.5 w-4 flex items-center justify-center rounded transition-colors ${cuts.has(n) ? 'bg-rose-100 dark:bg-rose-950/50' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
                        <span className={`h-full w-0.5 ${cuts.has(n) ? 'bg-rose-500' : 'bg-transparent'}`} />
                        {cuts.has(n) && <Scissors className="absolute w-3 h-3 text-rose-600 -translate-y-14" />}
                      </button>
                    )}
                    <figure className="relative">
                      {pdf ? <Thumb pdf={pdf} page={n} /> : <div className="w-[92px] h-[130px] bg-slate-100 rounded-sm" />}
                      <figcaption className="mt-1 text-center text-[10.5px] text-slate-500">
                        Trang {n}{p.rotation ? ` · xoay ${p.rotation}°` : ''}{p.cropped ? ' · cắt mép' : ''}
                      </figcaption>
                      {p.startsDocument && <span className="absolute top-1 left-1 rounded bg-indigo-600 text-white text-[9px] px-1" title={p.reason ?? ''}>đầu giấy tờ</span>}
                    </figure>
                  </div>
                );
              })}
            </div>
            <div className="space-y-2.5 max-h-[38vh] overflow-y-auto pr-1">
              {parts.map((p, i) => {
                const form = formFor(p.fromPage, p.toPage);
                return (
                  <div key={p.fromPage} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">Giấy tờ {i + 1} · trang {p.fromPage}{p.toPage > p.fromPage ? `–${p.toPage}` : ''}</p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_8rem_9.5rem_9.5rem]">
                      <Select aria-label={`Loại giấy tờ ${i + 1}`} value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
                        <option value="">Chọn loại tài liệu</option>
                        {types.data?.filter((t) => t.active).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
                      </Select>
                      <Input aria-label={`Tên giấy tờ ${i + 1}`} value={form.title} maxLength={250} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                      <Input aria-label="Số hiệu" placeholder="Số hiệu" value={form.documentNumber} onChange={(e) => setForm({ ...form, documentNumber: e.target.value })} />
                      <Input aria-label="Ngày ban hành" type="date" value={form.issuedOn} onChange={(e) => setForm({ ...form, issuedOn: e.target.value })} />
                      <Input aria-label="Ngày hết hạn" type="date" value={form.expiresOn} onChange={(e) => setForm({ ...form, expiresOn: e.target.value })} />
                    </div>
                  </div>
                );
              })}
            </div>
            {error && <p className="text-sm text-rose-600">{error}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
