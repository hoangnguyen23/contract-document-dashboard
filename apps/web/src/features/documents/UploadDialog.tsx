import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, CheckCircle2, CopyCheck, Loader2, Scissors, Sparkles, Upload, X, XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatSize } from '@/lib/format';
import type { DocumentMetadata, DocumentType, UploadCheck } from '@/types/archive';
import { DocumentFields, emptyMetadata, normalizeMetadata, useDocumentTypes } from './DocumentFields';
import { suggestType, titleFromFile } from './suggestType';
import { CapturePanel } from './CapturePanel';
import { checkImage, type QualityIssue } from '@/lib/imageQuality';
import type { AiSuggestion } from '@/types/archive';
import { applyAi, confirmedDetails, emptyDetails, type CommonHint, type CommonKey, type Details } from './aiFields';
import { AiStatusNote, CommonHints, DetailsEditor, SourceText, useDetailFields, type AiRun } from './AiPanel';
// pdf.js is heavy; load the stack splitter only when it is opened.
const SplitScanDialog = lazy(() => import('./SplitScanDialog'));

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;
const ACCEPT = 'application/pdf,image/jpeg,image/png';

export function checkFile(file: File | null): string | null {
  if (!file) return 'Hãy chọn tệp cần tải lên.';
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) return 'Chỉ chấp nhận tệp PDF, JPEG hoặc PNG.';
  if (file.size === 0 || file.size > MAX_BYTES) return 'Dung lượng tệp phải từ 1 byte đến 10 MB.';
  return null;
}

/** Drop zone used for both new documents (several files) and new versions (one file). */
export function FileDrop({ multiple = false, onFiles, label, error }: {
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  label: ReactNode;
  error?: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <div className="space-y-1.5">
      <label
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const files = Array.from(e.dataTransfer.files);
          if (files.length) onFiles(multiple ? files : files.slice(0, 1));
        }}
        className={'flex flex-col items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed px-4 py-7 text-center cursor-pointer transition-colors '
          + (over ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-indigo-500/5')}
      >
        <span className="grid place-items-center w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-600/10 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/20"><Upload className="w-5 h-5" /></span>
        {label}
        <input type="file" accept={ACCEPT} multiple={multiple} className="sr-only"
          onChange={(e) => { onFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </label>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>}
    </div>
  );
}

export function FilePicker({ file, onChange, error }: { file: File | null; onChange: (file: File | null) => void; error?: string }) {
  return (
    <FileDrop error={error} onFiles={(files) => onChange(files[0] ?? null)} label={file ? (
      <span className="text-sm font-medium text-slate-800 dark:text-slate-200 break-all">{file.name} · {formatSize(file.size)}</span>
    ) : (
      <span className="text-sm text-slate-600 dark:text-slate-400">Kéo thả hoặc bấm để chọn tệp PDF, JPEG, PNG (tối đa 10 MB)</span>
    )} />
  );
}

type ItemStatus = 'ready' | 'invalid' | 'working' | 'done' | 'error';

interface Item {
  key: number;
  file: File;
  meta: DocumentMetadata;
  status: ItemStatus;
  message?: string;
  errors: Record<string, string>;
  /** Reading the file's text on the server to fill in the form. */
  reading?: boolean;
  check?: UploadCheck;
  /** Blur, darkness or low resolution found in a photo, checked in the browser. */
  quality?: QualityIssue[];
  /** Labels of the fields filled in from the file's content. */
  filled?: string[];
  /** The AI's reading of the file, run after the rules, in the background. */
  ai?: AiRun;
  /** Details of the document type (amount, borrower...): AI suggestions and what the person confirmed or typed. */
  details: Details;
  /** What the AI said about number and dates. */
  hints: Partial<Record<CommonKey, CommonHint>>;
  /** The suggestion whose source is highlighted in the text. */
  active?: AiSuggestion | null;
}

const FILLED_LABELS = { typeCode: 'loại', documentNumber: 'số hiệu', issuedOn: 'ngày ban hành', expiresOn: 'ngày hết hạn' } as const;

/** Fills only the fields the user left empty, and says which ones came from the file. */
export function applyCheck(meta: DocumentMetadata, check: UploadCheck, types: DocumentType[]): { meta: DocumentMetadata; filled: string[] } {
  const next = { ...meta };
  const filled: string[] = [];
  const f = check.fields;
  if (!next.typeCode && check.textStart) {
    const type = suggestType(check.textStart, types);
    if (type) { next.typeCode = type; filled.push(FILLED_LABELS.typeCode); }
  }
  if (!next.documentNumber && f.documentNumber) { next.documentNumber = f.documentNumber; filled.push(FILLED_LABELS.documentNumber); }
  if (!next.issuedOn && f.issuedOn) { next.issuedOn = f.issuedOn; filled.push(FILLED_LABELS.issuedOn); }
  if (!next.expiresOn && f.expiresOn && (!next.issuedOn || f.expiresOn >= next.issuedOn)) {
    next.expiresOn = f.expiresOn; filled.push(FILLED_LABELS.expiresOn);
  }
  return { meta: next, filled };
}

/** Upload one or more documents into a dossier. Each file gets its own classification. */
export function UploadDialog({ dossierId, open, onClose }: { dossierId: string; open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const { success, warning } = useToast();
  const types = useDocumentTypes();
  const [items, setItems] = useState<Item[]>([]);
  const [sharedTags, setSharedTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [limitError, setLimitError] = useState<string>();
  const [capturing, setCapturing] = useState(false);
  const [splitting, setSplitting] = useState<{ file: File | null } | null>(null);
  const nextKey = useRef(1);
  const cancelled = useRef(false);
  const toRead = useRef<Item[]>([]);
  const reading = useRef(false);
  const seen = useRef(new Set<number>());
  const typesRef = useRef<DocumentType[]>([]);
  useEffect(() => { typesRef.current = types.data ?? []; }, [types.data]);
  const itemsRef = useRef<Item[]>([]);
  useEffect(() => { itemsRef.current = items; }, [items]);
  const toAsk = useRef<{ key: number; text?: string; typeCode?: string }[]>([]);
  const asking = useRef(false);

  /**
   * Asks the AI about each file whose text was read, one at a time (the model reads one document at a time anyway).
   * Uses the document type chosen at that moment; nothing the person typed is overwritten.
   */
  async function askQueued() {
    if (asking.current) return;
    asking.current = true;
    while (toAsk.current.length) {
      const next = toAsk.current.shift()!;
      const key = next.key;
      // Right after a file is read the new state may not have rendered yet, so the reader passes text and type along.
      const item = itemsRef.current.find((i) => i.key === key);
      const text = next.text ?? item?.check?.text;
      if (!text || item?.status === 'done' || item?.status === 'working') continue;
      const typeCode = next.typeCode ?? item?.meta.typeCode ?? '';
      patch(key, { ai: { status: 'reading', typeCode } });
      try {
        const result = await archiveApi.aiExtract(dossierId, text, typeCode);
        setItems((list) => list.map((i) => {
          if (i.key !== key) return i;
          if (!result.available) return { ...i, ai: { status: 'off', typeCode, message: result.message ?? undefined } };
          const applied = applyAi(i.meta, i.details, result);
          return { ...i, meta: applied.meta, details: applied.details, hints: applied.hints, ai: { status: 'done', typeCode, result } };
        }));
      } catch (error) {
        patch(key, { ai: { status: 'error', typeCode, message: (error as { detail?: string })?.detail ?? 'Không gọi được trợ lý AI' } });
      }
    }
    asking.current = false;
  }

  function askAi(key: number, text?: string, typeCode?: string) {
    toAsk.current.push({ key, text, typeCode });
    void askQueued();
  }

  /** Reads the queued files one at a time (OCR on the server is sequential anyway) and fills in their forms. */
  async function readQueued() {
    if (reading.current) return;
    reading.current = true;
    while (toRead.current.length) {
      const item = toRead.current.shift()!;
      // React may run the state updater that queues files twice in development.
      if (seen.current.has(item.key)) continue;
      seen.current.add(item.key);
      patch(item.key, { reading: true });
      if (item.file.type.startsWith('image/'))
        checkImage(item.file).then((quality) => patch(item.key, { quality })).catch(() => {});
      try {
        const check = await archiveApi.checkUpload(dossierId, item.file);
        setItems((list) => list.map((i) => {
          if (i.key !== item.key || i.status === 'done' || i.status === 'working') return i;
          const { meta, filled } = applyCheck(i.meta, check, typesRef.current);
          return { ...i, meta, filled, check, reading: false };
        }));
        const current = itemsRef.current.find((i) => i.key === item.key) ?? item;
        if (check.text) askAi(item.key, check.text, applyCheck(current.meta, check, typesRef.current).meta.typeCode);
      } catch {
        patch(item.key, { reading: false });
      }
    }
    reading.current = false;
  }

  const patch = (key: number, change: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));

  function addFiles(files: File[]) {
    setLimitError(undefined);
    setItems((list) => {
      const room = MAX_FILES - list.length;
      if (files.length > room) setLimitError(`Mỗi lần tải tối đa ${MAX_FILES} tệp.`);
      const added = files.slice(0, Math.max(0, room)).map((file): Item => {
        const problem = checkFile(file);
        return {
          key: nextKey.current++,
          file,
          meta: { ...emptyMetadata, title: titleFromFile(file.name), typeCode: suggestType(file.name, types.data ?? []) },
          status: problem ? 'invalid' : 'ready',
          message: problem ?? undefined,
          errors: {},
          details: emptyDetails,
          hints: {},
        };
      });
      toRead.current.push(...added.filter((i) => i.status === 'ready'));
      queueMicrotask(() => void readQueued());
      return [...list, ...added];
    });
  }

  function close() {
    if (busy) cancelled.current = true;
    setItems([]);
    toRead.current = [];
    toAsk.current = [];
    setCapturing(false);
    setSharedTags('');
    setLimitError(undefined);
    onClose();
  }

  function validate(item: Item): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!item.meta.typeCode) errors.typeCode = 'Hãy chọn loại tài liệu.';
    if (!item.meta.title.trim()) errors.title = 'Tên tài liệu là bắt buộc.';
    if (item.meta.issuedOn && item.meta.expiresOn && item.meta.expiresOn < item.meta.issuedOn)
      errors.expiresOn = 'Ngày hết hạn phải sau ngày ban hành.';
    return errors;
  }

  async function submit() {
    const pending = items.filter((i) => i.status === 'ready' || i.status === 'error');
    if (pending.length === 0) return;
    let invalid = false;
    for (const item of pending) {
      const errors = validate(item);
      patch(item.key, { errors });
      if (Object.keys(errors).length) invalid = true;
    }
    if (invalid) return;

    setBusy(true);
    cancelled.current = false;
    const shared = sharedTags.split(',').map((t) => t.trim()).filter(Boolean);
    let ok = 0;
    for (const item of pending) {
      if (cancelled.current) break;
      try {
        patch(item.key, { status: 'working', message: 'Đang tải lên…' });
        const meta = normalizeMetadata({ ...item.meta, tags: [...item.meta.tags, ...shared], details: confirmedDetails(item.details) });
        await archiveApi.uploadDocument(dossierId, item.file, meta);
        patch(item.key, { status: 'done', message: 'Đã tải lên', errors: {} });
        ok++;
      } catch (error) {
        const detail = (error as { detail?: string })?.detail ?? 'Không tải lên được.';
        patch(item.key, { status: 'error', message: detail, errors: fieldErrors(error) });
      }
    }
    setBusy(false);
    if (ok > 0) {
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['dossier', dossierId] });
    }
    if (cancelled.current) return;
    if (ok === pending.length) {
      success(ok === 1 ? 'Đã tải lên tài liệu' : `Đã tải lên ${ok} tài liệu`, 'Tài liệu đang được quét virus trước khi mở xem.');
      close();
    } else {
      warning(`Đã tải lên ${ok}/${pending.length} tài liệu`, 'Xem lỗi ở từng tệp, sửa rồi bấm tải lên lại.');
      setItems((list) => list.filter((i) => i.status !== 'done'));
    }
  }

  /** Store a rescan as a new version of the paper it matches instead of a second copy. */
  async function asVersion(item: Item, documentId: string) {
    patch(item.key, { status: 'working', message: 'Đang thêm làm phiên bản mới…' });
    try {
      await archiveApi.uploadVersion(documentId, item.file);
      patch(item.key, { status: 'done', message: 'Đã thêm làm phiên bản mới', errors: {} });
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['document', documentId] });
      success('Đã thêm làm phiên bản mới', item.file.name);
      if (itemsRef.current.every((i) => i.key === item.key || i.status === 'done')) close();
    } catch (error) {
      patch(item.key, { status: 'error', message: (error as { detail?: string })?.detail ?? 'Không thêm được phiên bản.' });
    }
  }

  const uploadable = items.filter((i) => i.status === 'ready' || i.status === 'error').length;
  const single = items.length === 1 && items[0].status !== 'invalid' ? items[0] : null;

  return (
    <Modal open={open} onClose={close} title="Tải lên tài liệu" size={items.length > 1 || single?.check?.text ? 'xl' : 'lg'} footer={
      <>
        <Button variant="outline" onClick={close}>{busy ? 'Dừng' : 'Hủy'}</Button>
        <Button onClick={() => void submit()} isLoading={busy} disabled={uploadable === 0}>
          {uploadable > 1 ? `Tải lên ${uploadable} tệp` : 'Tải lên'}
        </Button>
      </>
    }>
      <div className="space-y-4">
        <FileDrop multiple onFiles={addFiles} error={limitError} label={
          <span className="text-sm text-slate-600 dark:text-slate-400">
            Kéo thả hoặc bấm để chọn một hay nhiều tệp PDF, JPEG, PNG (tối đa 10 MB mỗi tệp, {MAX_FILES} tệp mỗi lần).
            <span className="block text-xs mt-1">Hệ thống đọc nội dung tệp để điền sẵn loại, số hiệu và các ngày; hãy kiểm tra lại trước khi tải lên.</span>
          </span>
        } />

        {capturing ? (
          <CapturePanel disabled={busy} onCancel={() => setCapturing(false)} onDone={(file) => { setCapturing(false); addFiles([file]); }} />
        ) : (
          <button type="button" onClick={() => setCapturing(true)} disabled={busy}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30">
            <Camera className="w-4 h-4" /> Chụp giấy tờ bằng camera và ghép thành PDF
          </button>
        )}
        {!capturing && items.length === 0 && (
          <button type="button" onClick={() => setSplitting({ file: null })} disabled={busy}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30">
            <Scissors className="w-4 h-4" /> Scan cả xấp giấy tờ: tách thành từng tài liệu, bỏ trang trắng, xoay và cắt mép tự động
          </button>
        )}

        {single && (
          <div className={single.check?.text ? 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]' : ''}>
            <div className="space-y-3 min-w-0">
              <ItemHeader item={single} onRemove={busy ? undefined : () => setItems([])} />
              <ReadNote item={single} />
              <NearDuplicateNote item={single} busy={busy} onVersion={(id) => void asVersion(single, id)} onIgnore={() => patch(single.key, { check: { ...single.check!, nearDuplicates: [] } })} />
              {single.file.type === 'application/pdf' && !busy && (
                <button type="button" onClick={() => setSplitting({ file: single.file })} className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:underline">
                  <Scissors className="w-3.5 h-3.5" /> Tệp này gồm nhiều giấy tờ? Tách tự động thành từng tài liệu
                </button>
              )}
              <AiNotes item={single} disabled={busy} onPatch={(change) => patch(single.key, change)} onRetry={() => askAi(single.key)} />
              <DocumentFields value={single.meta} errors={single.errors} onChange={(meta) => patch(single.key, { meta })}
                onFocusField={(key) => patch(single.key, { active: single.ai?.result?.fields.find((s) => s.key === key) ?? null })} />
              <ItemDetails item={single} disabled={busy} onPatch={(change) => patch(single.key, change)} />
            </div>
            {single.check?.text && (
              <div className="min-w-0 lg:sticky lg:top-0 self-start">
                <SourceText text={single.check.text} suggestions={single.ai?.result?.fields ?? []} active={single.active ?? null} />
              </div>
            )}
          </div>
        )}

        {!single && items.length > 0 && (
          <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.key} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <ItemHeader item={item} onRemove={busy ? undefined : () => setItems((l) => l.filter((i) => i.key !== item.key))} />
                {item.status !== 'invalid' && item.status !== 'done' && (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_8rem_9.5rem_9.5rem]">
                    <Select aria-label="Loại tài liệu" value={item.meta.typeCode} error={item.errors.typeCode} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, typeCode: e.target.value } })}>
                      <option value="">Chọn loại tài liệu</option>
                      {types.data?.filter((t) => t.active).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
                    </Select>
                    <Input aria-label="Tên tài liệu" value={item.meta.title} error={item.errors.title} maxLength={250} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, title: e.target.value } })} />
                    <Input aria-label="Số hiệu" placeholder="Số hiệu" value={item.meta.documentNumber} error={item.errors.documentNumber} maxLength={100} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, documentNumber: e.target.value } })} />
                    <Input aria-label="Ngày ban hành" title="Ngày ban hành" type="date" value={item.meta.issuedOn} error={item.errors.issuedOn} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, issuedOn: e.target.value } })} />
                    <Input aria-label="Ngày hết hạn" title="Ngày hết hạn" type="date" value={item.meta.expiresOn} error={item.errors.expiresOn} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, expiresOn: e.target.value } })} />
                  </div>
                )}
                {item.status !== 'invalid' && item.status !== 'done' && <ReadNote item={item} />}
                {item.status !== 'invalid' && item.status !== 'done' && (
                  <NearDuplicateNote item={item} busy={busy} onVersion={(id) => void asVersion(item, id)} onIgnore={() => patch(item.key, { check: { ...item.check!, nearDuplicates: [] } })} />
                )}
                {item.status !== 'invalid' && item.status !== 'done' && (
                  <AiNotes item={item} disabled={busy} onPatch={(change) => patch(item.key, change)} onRetry={() => askAi(item.key)} />
                )}
                {item.status !== 'invalid' && item.status !== 'done' && item.check?.text && (
                  <details className="group">
                    <summary className="cursor-pointer select-none text-xs font-medium text-indigo-700 dark:text-indigo-300">Thông tin chính và đoạn gốc trong tài liệu</summary>
                    <div className="mt-2 grid gap-3 lg:grid-cols-2">
                      <ItemDetails item={item} disabled={busy} onPatch={(change) => patch(item.key, change)} />
                      <SourceText text={item.check.text} suggestions={item.ai?.result?.fields ?? []} active={item.active ?? null} className="max-h-72" />
                    </div>
                  </details>
                )}
              </div>
            ))}
            <p className="text-xs text-slate-500 dark:text-slate-400">Các cột: loại, tên, số hiệu, ngày ban hành, ngày hết hạn. Ghi chú có thể bổ sung sau trong từng tài liệu.</p>
          </div>
        )}

        {items.length > 1 && (
          <Input label="Thẻ áp dụng cho tất cả tệp (cách nhau bằng dấu phẩy)" value={sharedTags} disabled={busy}
            placeholder="VD: bản gốc, mở tài khoản" onChange={(e) => setSharedTags(e.target.value)} />
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Sau khi quét virus, máy chủ tự đọc chữ (OCR tiếng Việt) trong ảnh chụp và bản scan để tìm kiếm theo nội dung.
          PDF có sẵn chữ được đọc ngay.
        </p>
      </div>
      {splitting && <Suspense fallback={null}><SplitScanDialog dossierId={dossierId} open file={splitting?.file} onClose={() => setSplitting(null)} onSaved={() => { setSplitting(null); close(); }} /></Suspense>}
    </Modal>
  );
}

/** A rescan of a paper already stored for this customer: offer to keep it as that paper's new version. */
function NearDuplicateNote({ item, busy, onVersion, onIgnore }: {
  item: Item; busy: boolean; onVersion: (documentId: string) => void; onIgnore: () => void;
}) {
  const match = item.check?.nearDuplicates?.[0];
  if (!match) return null;
  return (
    <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm space-y-2" data-testid="near-duplicate">
      <p className="flex items-start gap-2 text-amber-900 dark:text-amber-100">
        <CopyCheck className="w-4 h-4 shrink-0 mt-0.5" />
        <span>Có vẻ là bản scan lại của <b>“{match.title}”</b> (hồ sơ {match.dossierCode}, đang ở phiên bản {match.currentVersion}):
          giống {match.score}% {match.basis === 'TEXT' ? 'về nội dung chữ' : 'về hình ảnh trang'}.</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {match.dossierEditable
          ? <Button size="sm" disabled={busy} onClick={() => onVersion(match.documentId)}>Thêm làm phiên bản {match.currentVersion + 1}{match.sameDossier ? '' : ` trong ${match.dossierCode}`}</Button>
          : <span className="text-xs text-amber-800 dark:text-amber-200 self-center">Hồ sơ {match.dossierCode} đã chốt nên không thêm phiên bản được.</span>}
        <Button size="sm" variant="outline" disabled={busy} onClick={onIgnore}>Vẫn lưu thành tài liệu mới</Button>
      </div>
    </div>
  );
}

/** The AI's status line, and its view of number and dates, including any that differ from the form (both shown). */
function AiNotes({ item, disabled, onPatch, onRetry }: { item: Item; disabled?: boolean; onPatch: (change: Partial<Item>) => void; onRetry: () => void }) {
  if (!item.check?.text) return null;
  const typeChanged = item.ai?.status === 'done' && item.ai.typeCode !== item.meta.typeCode && !!item.meta.typeCode;
  const dropHint = (key: CommonKey) => {
    const hints = { ...item.hints };
    delete hints[key];
    onPatch({ hints });
  };
  return (
    <div className="space-y-2">
      <AiStatusNote run={item.ai} onRetry={disabled ? undefined : onRetry} />
      {typeChanged && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Loại tài liệu đã đổi sau khi AI đọc.{' '}
          <button type="button" disabled={disabled} onClick={onRetry} className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline">Đọc lại bằng AI cho loại này</button>
        </p>
      )}
      <CommonHints hints={item.hints}
        onLocate={(s) => onPatch({ active: s })}
        onUse={(key, value) => { onPatch({ meta: { ...item.meta, [key]: value }, hints: { ...item.hints, [key]: { ...item.hints[key]!, kind: 'agree' } } }); }}
        onKeep={dropHint} />
    </div>
  );
}

/** The detail fields of the chosen document type, with the AI's suggestions to confirm. */
function ItemDetails({ item, disabled, onPatch }: { item: Item; disabled?: boolean; onPatch: (change: Partial<Item>) => void }) {
  const fields = useDetailFields(item.meta.typeCode);
  return (
    <DetailsEditor fields={fields} details={item.details} suggestions={item.ai?.result?.fields ?? []} rejected={item.ai?.result?.rejected ?? []}
      disabled={disabled} onChange={(details) => onPatch({ details })} onLocate={(s) => onPatch({ active: s })} />
  );
}

/** Warnings for one file: what the server found, plus an expiry date already in the past. */
export function uploadWarnings(item: Pick<Item, 'check' | 'meta' | 'quality'>, today = new Date().toISOString().slice(0, 10)): string[] {
  const out = [...(item.quality?.map((q) => q.message) ?? []), ...(item.check?.warnings.map((w) => w.message) ?? [])];
  if (item.meta.expiresOn && item.meta.expiresOn < today) out.push('Giấy tờ này đã hết hạn theo ngày hết hạn đã nhập.');
  return out;
}

/** What was read from the file: progress, which fields were filled in, and anything that looks wrong. */
function ReadNote({ item }: { item: Item }) {
  const warnings = uploadWarnings(item);
  return (
    <>
      <FillNote item={item} />
      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400" aria-label="Cảnh báo">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />{w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function FillNote({ item }: { item: Item }) {
  if (item.reading) return (
    <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" role="status">
      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang đọc nội dung tệp để điền sẵn thông tin…
    </p>
  );
  if (!item.check) return null;
  const source = item.check.source === 'OCR' ? 'chữ đọc bằng OCR (trang đầu)' : 'nội dung tệp';
  return (
    <p className="flex items-start gap-1.5 text-xs text-indigo-600 dark:text-indigo-400">
      <Sparkles className="w-3.5 h-3.5 shrink-0 mt-px" />
      {item.filled?.length
        ? <span>Đã điền sẵn {item.filled.join(', ')} từ {source}. Hãy kiểm tra lại.</span>
        : <span className="text-slate-500 dark:text-slate-400">Không tìm thấy thêm thông tin nào để điền sẵn từ {source}.</span>}
    </p>
  );
}

function ItemHeader({ item, onRemove }: { item: Item; onRemove?: () => void }) {
  const icon = {
    ready: null,
    invalid: <XCircle className="w-4 h-4 text-rose-500 shrink-0" />,
    error: <XCircle className="w-4 h-4 text-rose-500 shrink-0" />,
    working: <Loader2 className="w-4 h-4 text-indigo-500 animate-spin shrink-0" />,
    done: <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />,
  }[item.status];
  const tone = item.status === 'invalid' || item.status === 'error' ? 'text-rose-600 dark:text-rose-400'
    : item.status === 'done' ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400';
  return (
    <div className="flex items-center gap-2 min-w-0">
      {icon}
      <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate" title={item.file.name}>{item.file.name}</span>
      <span className="text-xs text-slate-500 shrink-0">{formatSize(item.file.size)}</span>
      {item.message && <span className={'text-xs truncate ' + tone} role="status">{item.message}</span>}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Bỏ ${item.file.name}`}
          className="ml-auto p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
