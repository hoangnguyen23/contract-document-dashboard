import { useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Upload, X, XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Checkbox, Select, fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatSize } from '@/lib/format';
import type { DocumentMetadata } from '@/types/archive';
import { DocumentFields, emptyMetadata, normalizeMetadata, useDocumentTypes } from './DocumentFields';
import { suggestType, titleFromFile } from './suggestType';
import { useOcr } from './useOcr';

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
        className={'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center cursor-pointer transition-colors '
          + (over ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-indigo-500/5')}
      >
        <Upload className="w-6 h-6 text-indigo-500" />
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
}

/** Upload one or more documents into a dossier. Each file gets its own classification. */
export function UploadDialog({ dossierId, open, onClose }: { dossierId: string; open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const { success, warning } = useToast();
  const types = useDocumentTypes();
  const [items, setItems] = useState<Item[]>([]);
  const [sharedTags, setSharedTags] = useState('');
  const [ocr, setOcr] = useState(true);
  const [busy, setBusy] = useState(false);
  const [limitError, setLimitError] = useState<string>();
  const reader = useOcr();
  const nextKey = useRef(1);
  const cancelled = useRef(false);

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
        };
      });
      return [...list, ...added];
    });
  }

  function close() {
    if (busy) {
      cancelled.current = true;
      reader.cancel();
    }
    setItems([]);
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
        let text: string | undefined;
        if (ocr) {
          patch(item.key, { status: 'working', message: 'Đang nhận dạng chữ…' });
          text = await reader.run(item.file).catch(() => undefined);
        }
        patch(item.key, { status: 'working', message: 'Đang tải lên…' });
        const meta = normalizeMetadata({ ...item.meta, tags: [...item.meta.tags, ...shared] });
        await archiveApi.uploadDocument(dossierId, item.file, meta, text);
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

  const uploadable = items.filter((i) => i.status === 'ready' || i.status === 'error').length;
  const single = items.length === 1 && items[0].status !== 'invalid' ? items[0] : null;

  return (
    <Modal open={open} onClose={close} title="Tải lên tài liệu" size={items.length > 1 ? 'xl' : 'lg'} footer={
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
            <span className="block text-xs mt-1">Loại tài liệu được gợi ý theo tên tệp, hãy kiểm tra lại trước khi tải lên.</span>
          </span>
        } />

        {single && (
          <div className="space-y-3">
            <ItemHeader item={single} onRemove={busy ? undefined : () => setItems([])} />
            <DocumentFields value={single.meta} errors={single.errors} onChange={(meta) => patch(single.key, { meta })} />
          </div>
        )}

        {!single && items.length > 0 && (
          <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.key} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <ItemHeader item={item} onRemove={busy ? undefined : () => setItems((l) => l.filter((i) => i.key !== item.key))} />
                {item.status !== 'invalid' && item.status !== 'done' && (
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_9.5rem_9.5rem]">
                    <Select aria-label="Loại tài liệu" value={item.meta.typeCode} error={item.errors.typeCode} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, typeCode: e.target.value } })}>
                      <option value="">Chọn loại tài liệu</option>
                      {types.data?.filter((t) => t.active).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
                    </Select>
                    <Input aria-label="Tên tài liệu" value={item.meta.title} error={item.errors.title} maxLength={250} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, title: e.target.value } })} />
                    <Input aria-label="Ngày ban hành" title="Ngày ban hành" type="date" value={item.meta.issuedOn} error={item.errors.issuedOn} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, issuedOn: e.target.value } })} />
                    <Input aria-label="Ngày hết hạn" title="Ngày hết hạn" type="date" value={item.meta.expiresOn} error={item.errors.expiresOn} disabled={busy}
                      onChange={(e) => patch(item.key, { meta: { ...item.meta, expiresOn: e.target.value } })} />
                  </div>
                )}
              </div>
            ))}
            <p className="text-xs text-slate-500 dark:text-slate-400">Cột ngày: ngày ban hành, ngày hết hạn. Số hiệu và ghi chú có thể bổ sung sau trong từng tài liệu.</p>
          </div>
        )}

        {items.length > 1 && (
          <Input label="Thẻ áp dụng cho tất cả tệp (cách nhau bằng dấu phẩy)" value={sharedTags} disabled={busy}
            placeholder="VD: bản gốc, mở tài khoản" onChange={(e) => setSharedTags(e.target.value)} />
        )}
        <Checkbox label="Nhận dạng chữ (OCR tiếng Việt) để tìm kiếm theo nội dung"
          hint="Nên bật với ảnh chụp và bản scan. PDF có sẵn chữ sẽ được máy chủ tự đọc. Xử lý ngay trên trình duyệt, PDF tối đa 5 trang."
          checked={ocr} onChange={setOcr} />
        {reader.progress && <p role="status" className="text-xs text-indigo-600 dark:text-indigo-400">{reader.progress}…</p>}
      </div>
    </Modal>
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
