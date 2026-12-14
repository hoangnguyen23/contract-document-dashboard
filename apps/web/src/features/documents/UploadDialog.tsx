import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Checkbox, fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatSize } from '@/lib/format';
import type { DocumentMetadata } from '@/types/archive';
import { DocumentFields, emptyMetadata, normalizeMetadata } from './DocumentFields';
import { useOcr } from './useOcr';

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = 'application/pdf,image/jpeg,image/png';

export function checkFile(file: File | null): string | null {
  if (!file) return 'Hãy chọn tệp cần tải lên.';
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) return 'Chỉ chấp nhận tệp PDF, JPEG hoặc PNG.';
  if (file.size === 0 || file.size > MAX_BYTES) return 'Dung lượng tệp phải từ 1 byte đến 10 MB.';
  return null;
}

export function FilePicker({ file, onChange, error }: { file: File | null; onChange: (file: File | null) => void; error?: string }) {
  return (
    <div className="space-y-1.5">
      <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 px-4 py-6 text-center cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-indigo-500/5">
        <Upload className="w-6 h-6 text-indigo-500" />
        {file ? (
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200 break-all">{file.name} · {formatSize(file.size)}</span>
        ) : (
          <span className="text-sm text-slate-600 dark:text-slate-400">Bấm để chọn tệp PDF, JPEG hoặc PNG (tối đa 10 MB)</span>
        )}
        <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
      </label>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>}
    </div>
  );
}

/** Upload a new document into a dossier, with classification and optional OCR. */
export function UploadDialog({ dossierId, open, onClose }: { dossierId: string; open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<DocumentMetadata>(emptyMetadata);
  const [ocr, setOcr] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reader = useOcr();

  const upload = useMutation({
    mutationFn: async () => {
      const text = ocr && file ? await reader.run(file).catch(() => undefined) : undefined;
      return archiveApi.uploadDocument(dossierId, file!, normalizeMetadata(meta), text);
    },
    onSuccess: () => {
      success('Đã tải lên tài liệu', 'Tài liệu đang được quét virus trước khi mở xem.');
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['dossier', dossierId] });
      close();
    },
    onError: (error) => {
      setErrors(fieldErrors(error));
      showApiError(error);
    },
  });

  function close() {
    reader.cancel();
    setFile(null);
    setMeta(emptyMetadata);
    setErrors({});
    onClose();
  }

  function submit() {
    const next: Record<string, string> = {};
    const fileError = checkFile(file);
    if (fileError) next.file = fileError;
    if (!meta.typeCode) next.typeCode = 'Hãy chọn loại tài liệu.';
    if (meta.issuedOn && meta.expiresOn && meta.expiresOn < meta.issuedOn) next.expiresOn = 'Ngày hết hạn phải sau ngày ban hành.';
    setErrors(next);
    if (Object.keys(next).length === 0) upload.mutate();
  }

  return (
    <Modal open={open} onClose={close} title="Tải lên tài liệu" size="lg" footer={
      <>
        <Button variant="outline" onClick={close}>Hủy</Button>
        <Button onClick={submit} isLoading={upload.isPending}>Tải lên</Button>
      </>
    }>
      <div className="space-y-4">
        <FilePicker file={file} error={errors.file} onChange={(f) => {
          setFile(f);
          if (f && !meta.title) setMeta((m) => ({ ...m, title: f.name.replace(/\.[^.]+$/, '') }));
        }} />
        <DocumentFields value={meta} onChange={setMeta} errors={errors} />
        <Checkbox label="Nhận dạng chữ (OCR tiếng Việt) để tìm kiếm theo nội dung"
          hint="Nên bật với ảnh chụp và bản scan. PDF có sẵn chữ sẽ được máy chủ tự đọc. Xử lý ngay trên trình duyệt, PDF tối đa 5 trang."
          checked={ocr} onChange={setOcr} />
        {reader.progress && <p role="status" className="text-xs text-indigo-600 dark:text-indigo-400">{reader.progress}…</p>}
      </div>
    </Modal>
  );
}
