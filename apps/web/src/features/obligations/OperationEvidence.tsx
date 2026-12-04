import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api';
import { fileApi } from '@/lib/businessApi';
import { formatApiError, generateIdempotencyKey } from '@/lib/apiUtils';
import type { PageResponse, StoredFile } from '@/types/business';
import { dateInput, dateLabel, type ReceiptEvidence } from './operationsApi';

export type EvidenceSource = {
  kind: 'CONTRACT' | 'OBLIGATION' | 'INCIDENT';
  id: string;
  branchId: string;
};

export const controlClass =
  'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900';
const stateName: Record<string, string> = {
  SCANNING: 'Đang quét',
  CLEAN: 'Đã quét sạch',
  INFECTED: 'Phát hiện mã độc',
  SCAN_FAILED: 'Quét thất bại',
  DISPOSED: 'Đã xử lý lưu giữ',
};

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const problem = formatApiError(error);
  return (
    <p role="alert" className="break-words text-sm text-red-700 dark:text-red-300">
      {problem.message}
      {problem.traceId && <> · Mã truy vết {problem.traceId}</>}
    </p>
  );
}

async function listFiles(kind: EvidenceSource['kind'], id: string, signal: AbortSignal) {
  const files: StoredFile[] = [];
  let cursor: string | undefined;
  do {
    const { data } = await apiClient.get<PageResponse<StoredFile>>('/api/v1/files', {
      params: { targetKind: kind, targetId: id, limit: 100, cursor },
      signal,
    });
    files.push(...data.items.filter((file) => file.targetKind === kind && file.targetId === id));
    cursor = data.nextCursor ?? undefined;
  } while (cursor && !signal.aborted);
  return files;
}

export function useOperationEvidence(source: EvidenceSource, contractId: string) {
  const own = useQuery({
    queryKey: ['work-evidence', source.kind, source.id],
    queryFn: ({ signal }) => listFiles(source.kind, source.id, signal),
    refetchInterval: (query) =>
      query.state.data?.some((file) => file.state === 'SCANNING') ? 3000 : false,
    retry: false,
  });
  const ancestor = useQuery({
    queryKey: ['work-evidence', 'CONTRACT', contractId],
    queryFn: ({ signal }) => listFiles('CONTRACT', contractId, signal),
    enabled: source.kind !== 'CONTRACT',
    refetchInterval: (query) =>
      source.kind !== 'CONTRACT' && query.state.data?.some((file) => file.state === 'SCANNING')
        ? 3000
        : false,
    retry: false,
  });
  const files = [
    ...(own.data ?? []),
    ...(source.kind === 'CONTRACT' ? [] : (ancestor.data ?? [])),
  ].filter((file) => file.branchId === source.branchId);
  return {
    files,
    busy: own.isLoading || (source.kind !== 'CONTRACT' && ancestor.isLoading),
    error: own.error ?? ancestor.error,
    refresh: () =>
      Promise.all([own.refetch(), ...(source.kind === 'CONTRACT' ? [] : [ancestor.refetch()])]),
  };
}

export function EvidenceLibrary({
  source,
  files,
  busy,
  error,
  canUpload,
  refresh,
}: {
  source: EvidenceSource;
  files: StoredFile[];
  busy: boolean;
  error: unknown;
  canUpload: boolean;
  refresh: () => unknown;
}) {
  const client = useQueryClient();
  const inputId = useId();
  const [selection, setSelection] = useState<{ file: File; key: string }>();
  const [inputVersion, setInputVersion] = useState(0);
  const [downloadError, setDownloadError] = useState<unknown>();
  const upload = useMutation({
    mutationFn: ({ file, key }: { file: File; key: string }) =>
      fileApi.upload(file, source.branchId, 'DUTY_EVIDENCE', source.kind, source.id, key),
    onSuccess: () => {
      setSelection(undefined);
      setInputVersion((version) => version + 1);
      void client.invalidateQueries({ queryKey: ['work-evidence', source.kind, source.id] });
    },
  });
  return (
    <details
      className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"
      open={canUpload || undefined}
    >
      <summary className="cursor-pointer font-semibold">Tệp chứng cứ ({files.length})</summary>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {canUpload && (
          <>
            <label htmlFor={inputId} className="text-sm">
              Tải PDF, JPEG hoặc PNG (tối đa 10 MiB)
              <input
                id={inputId}
                key={inputVersion}
                className="block max-w-full"
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                disabled={upload.isPending}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  setSelection(file ? { file, key: generateIdempotencyKey() } : undefined);
                  upload.reset();
                }}
              />
            </label>
            <Button
              type="button"
              size="sm"
              disabled={
                !selection || selection.file.size === 0 || selection.file.size > 10 * 1024 * 1024
              }
              isLoading={upload.isPending}
              onClick={() => selection && upload.mutate(selection)}
            >
              Tải lên
            </Button>
            {!!selection && (selection.file.size === 0 || selection.file.size > 10 * 1024 * 1024) && (
              <p role="alert">Tệp cần có dung lượng từ 1 byte đến 10 MiB.</p>
            )}
          </>
        )}
        <Button type="button" size="sm" variant="outline" onClick={() => void refresh()}>
          Cập nhật tệp
        </Button>
      </div>
      <ErrorText error={upload.error ?? downloadError ?? error} />
      {upload.isSuccess && (
        <p role="status" className="text-sm">
          Đã tiếp nhận tệp. Chờ máy chủ quét trước khi dùng.
        </p>
      )}
      {busy && (
        <p role="status" className="mt-2 text-sm">
          Đang tải chứng cứ…
        </p>
      )}
      {!busy && !error && files.length === 0 && (
        <p className="mt-2 text-sm">Chưa có chứng cứ trong phạm vi này.</p>
      )}
      <ul className="mt-3 divide-y divide-slate-200 text-sm dark:divide-slate-700">
        {files.map((file) => {
          const full = file.allowedActions.includes('DOWNLOAD_FULL');
          const redacted = file.allowedActions.includes('DOWNLOAD_REDACTED');
          return (
            <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-all">
                {file.filename} · {stateName[file.state] ?? file.state} ·{' '}
                {file.targetKind === 'CONTRACT' ? 'Hợp đồng' : 'Hồ sơ này'}
                <small className="block text-slate-500">{file.id}</small>
              </span>
              {(full || redacted) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDownloadError(undefined);
                    void fileApi
                      .download(file.id, file.filename, full ? 'FULL' : 'REDACTED')
                      .catch(setDownloadError);
                  }}
                >
                  {full ? 'Tải bản gốc' : 'Tải bản đã che'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function eligibleFiles(files: StoredFile[], excludeUploader?: string) {
  return files.filter(
    (file) =>
      file.state === 'CLEAN' &&
      file.allowedActions.includes('DOWNLOAD_FULL') &&
      (!excludeUploader || file.uploadedBy !== excludeUploader)
  );
}

export function FilePicker({
  field,
  label,
  files,
  initial,
}: {
  field: string;
  label: string;
  files: StoredFile[];
  initial?: string[];
}) {
  const [selected, setSelected] = useState(initial ?? []);
  const count = files.filter((file) => selected.includes(file.id)).length;
  return (
    <fieldset className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {files.length === 0 && (
        <p className="text-sm text-slate-500">Chưa có tệp CLEAN đủ quyền cho thao tác này.</p>
      )}
      <div className="max-h-44 space-y-1 overflow-y-auto text-sm">
        {files.map((file) => (
          <label key={file.id} className="flex min-w-0 items-start gap-2 break-all">
            <input
              name={field}
              type="checkbox"
              value={file.id}
              checked={selected.includes(file.id)}
              disabled={!selected.includes(file.id) && count >= 20}
              onChange={(event) =>
                setSelected((previous) =>
                  event.target.checked
                    ? [...previous, file.id]
                    : previous.filter((id) => id !== file.id)
                )
              }
            />
            {file.filename}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const formText = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
export function getFileIds(form: FormData, name: string, required = true) {
  const values = [...new Set(form.getAll(name).map(String))];
  if ((required && values.length === 0) || values.length > 20)
    throw new Error('Chọn từ 1 đến 20 tệp chứng cứ cho mục bắt buộc.');
  return values;
}
export function ReceiptFields({
  prefix,
  title,
  files,
}: {
  prefix: string;
  title: string;
  files: StoredFile[];
}) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <legend className="px-1 font-semibold">{title}</legend>
      <label className="block text-sm">
        Loại nguồn
        <select name={prefix + 'source'} required className={controlClass} defaultValue="">
          <option value="" disabled>
            Chọn loại nguồn
          </option>
          <option value="EXTERNAL_RECORDED">Chứng từ đã ghi nhận bên ngoài</option>
          <option value="SIMULATED">Chứng từ mô phỏng</option>
        </select>
      </label>
      <label className="block text-sm">
        Thời điểm ghi nhận (giờ Việt Nam)
        <input
          type="datetime-local"
          name={prefix + 'observed'}
          required
          className={controlClass}
          step="1"
        />
      </label>
      <label className="block text-sm">
        Căn cứ
        <textarea name={prefix + 'basis'} maxLength={1000} required className={controlClass} />
      </label>
      <FilePicker field={prefix + 'files'} label="Tệp xác nhận" files={files} />
    </fieldset>
  );
}
export function readReceipt(form: FormData, prefix: string): ReceiptEvidence {
  const sourceLabel = formText(form, prefix + 'source');
  const basis = formText(form, prefix + 'basis');
  const observedAt = dateInput(formText(form, prefix + 'observed'));
  if (!basis || (sourceLabel !== 'EXTERNAL_RECORDED' && sourceLabel !== 'SIMULATED')) {
    throw new Error('Nhập căn cứ và loại nguồn của chứng từ xác nhận.');
  }
  return { basis, observedAt, sourceLabel, fileIds: getFileIds(form, prefix + 'files') };
}
export function ReceiptSummary({ receipt }: { receipt: ReceiptEvidence }) {
  return (
    <li className="break-words">
      {receipt.sourceLabel === 'SIMULATED' ? 'Mô phỏng' : 'Đã ghi nhận bên ngoài'} ·{' '}
      {dateLabel(receipt.observedAt)}
      <p>{receipt.basis}</p>
      <FileReferences ids={receipt.fileIds} />
    </li>
  );
}
export function FileReferences({ ids }: { ids: string[] }) {
  return (
    ids.length > 0 && (
      <ul className="ml-4 list-disc break-all text-xs text-slate-500">
        {ids.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
    )
  );
}
