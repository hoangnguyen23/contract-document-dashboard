import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { fileApi, reviewerApi } from '@/lib/businessApi';
import { formatApiError, generateIdempotencyKey } from '@/lib/apiUtils';
import type { Contract, StoredFile } from '@/types/business';
import {
  canUseFile,
  formText,
  inputClass,
  stateText,
  useOperationList,
  uuidPattern,
  purposeLabels,
  type UploadPurpose,
  type FileSource,
} from './contractOperations';

export function ContractSelector({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [cursor, setCursor] = useState('');
  const contracts = useOperationList<Contract>('contracts', { cursor });
  return (
    <div className="space-y-2">
      <label className="block">
        Mã hợp đồng
        <input
          className={inputClass}
          value={value}
          name="contractId"
          onChange={(event) => onChange(event.target.value.trim().toLowerCase())}
        />
      </label>
      <label className="block">
        Chọn từ danh sách hợp đồng
        <select
          className={inputClass}
          value={contracts.data?.items.some((contract) => contract.id === value) ? value : ''}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Chọn hợp đồng</option>
          {contracts.data?.items.map((contract) => (
            <option key={contract.id} value={contract.id}>
              {contract.id} · {stateText[contract.state] ?? contract.state}
            </option>
          ))}
        </select>
      </label>
      <PageActions
        cursor={cursor}
        nextCursor={contracts.data?.nextCursor}
        setCursor={setCursor}
        busy={contracts.isFetching}
      />
      {contracts.isError && <ApiProblem error={contracts.error} />}
      {value && !uuidPattern.test(value) && (
        <p role="status">Mã hợp đồng phải là UUID được cung cấp trong hồ sơ.</p>
      )}
    </div>
  );
}

export function PageActions({
  cursor,
  nextCursor,
  setCursor,
  busy,
}: {
  cursor: string;
  nextCursor?: string | null;
  setCursor: (value: string) => void;
  busy: boolean;
}) {
  if (!cursor && !nextCursor) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {!!cursor && (
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setCursor('')}>
          Trang đầu
        </Button>
      )}
      {!!nextCursor && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setCursor(nextCursor)}
        >
          Trang tiếp
        </Button>
      )}
    </div>
  );
}

export function ApiProblem({ error }: { error: unknown }) {
  const problem = formatApiError(error);
  return (
    <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
      {problem.message}
      {problem.traceId ? ' · Mã tra soát ' + problem.traceId : ''}
    </p>
  );
}

export function Reason({
  max = 1000,
  initial,
  name = 'reason',
}: {
  max?: number;
  initial?: string;
  name?: string;
}) {
  return (
    <label className="block">
      Lý do
      <textarea
        autoComplete="off"
        name={name}
        required
        maxLength={max}
        defaultValue={initial}
        className={inputClass}
      />
    </label>
  );
}

export function RelatedLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="font-medium text-indigo-700 underline underline-offset-4 dark:text-indigo-300"
    >
      {children}
    </Link>
  );
}

export function ReviewerFields({
  kind,
  id,
  l2,
}: {
  kind: 'CHANGE' | 'CONTROL_REQUEST';
  id: string;
  l2: 'required' | 'optional' | 'none';
}) {
  const options = useQuery({
    queryKey: ['reviewer-options', kind, id],
    queryFn: () => reviewerApi.getOptions(kind, id),
    retry: false,
  });
  return (
    <div className="space-y-2">
      {options.isPending && <p role="status">Đang tải người có thẩm quyền duyệt…</p>}
      {options.isError && <ApiProblem error={options.error} />}
      <label className="block">
        Kiểm soát viên cấp 1
        <select name="l1ReviewerId" required defaultValue="" className={inputClass}>
          <option value="">Chọn người duyệt</option>
          {options.data?.items
            .filter((person) => person.level === 'L1')
            .map((person) => (
              <option key={person.userId} value={person.userId}>
                {person.displayName} · {person.userId}
              </option>
            ))}
        </select>
      </label>
      {l2 !== 'none' && (
        <label className="block">
          Quản lý cấp 2
          <select
            name="l2ReviewerId"
            required={l2 === 'required'}
            defaultValue=""
            className={inputClass}
          >
            <option value="">
              {l2 === 'required' ? 'Chọn người duyệt' : 'Chỉ dùng khi chính sách yêu cầu cấp 2'}
            </option>
            {options.data?.items
              .filter((person) => person.level === 'L2')
              .map((person) => (
                <option key={person.userId} value={person.userId}>
                  {person.displayName} · {person.userId}
                </option>
              ))}
          </select>
        </label>
      )}
    </div>
  );
}

export function FileChoices({
  files,
  name,
  selected = [],
  allowAnyPurpose = false,
}: {
  files: StoredFile[];
  name: string;
  selected?: string[];
  allowAnyPurpose?: boolean;
}) {
  const [error, setError] = useState('');
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">Chọn chứng từ</legend>
      {!files.length && <p>Chưa có tệp phù hợp. Hãy tải tệp và chờ máy chủ quét.</p>}
      {files.map((file) => (
        <div key={file.id} className="flex flex-wrap items-baseline gap-2 break-all">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              name={name}
              value={file.id}
              defaultChecked={selected.includes(file.id)}
              disabled={!canUseFile(file) || (!allowAnyPurpose && file.origin !== 'UPLOADED')}
            />
            {file.filename} · {purposeLabels[file.purpose as UploadPurpose] ?? file.purpose} ·{' '}
            {file.state}
          </label>
          <DownloadFile file={file} reportError={setError} />
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

function DownloadFile({
  file,
  reportError,
}: {
  file: StoredFile;
  reportError: (value: string) => void;
}) {
  const mode = file.allowedActions.includes('DOWNLOAD_FULL')
    ? 'FULL'
    : file.allowedActions.includes('DOWNLOAD_REDACTED')
      ? 'REDACTED'
      : undefined;
  if (!mode) return null;
  return (
    <button
      type="button"
      className="underline"
      onClick={() => {
        reportError('');
        void fileApi
          .download(file.id, file.filename, mode)
          .catch((failure) => reportError(formatApiError(failure).message));
      }}
    >
      Tải {mode === 'FULL' ? 'tệp' : 'bản đã che'}
    </button>
  );
}

export function FileReference({ id, label }: { id: string; label?: string }) {
  const [error, setError] = useState('');
  const file = useQuery({
    queryKey: ['operation-file', id],
    queryFn: () => fileApi.getById(id),
    retry: false,
  });
  return (
    <div className="text-sm break-all">
      {label ? label + ' · ' : ''}
      {file.data?.filename ?? id}
      {file.data && (
        <>
          {' '}
          · {file.data.state} <DownloadFile file={file.data} reportError={setError} />
        </>
      )}
      {file.isError && <ApiProblem error={file.error} />}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function EvidenceUpload({
  source,
  purposes,
}: {
  source: FileSource;
  purposes: UploadPurpose[];
}) {
  const client = useQueryClient();
  const pending = useRef<{ file: File; purpose: UploadPurpose; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = form.querySelector<HTMLInputElement>('input[name="file"]')?.files?.[0];
    const purpose = formText(fields, 'purpose') as UploadPurpose;
    if (!(file instanceof File) || !file.size || !purposes.includes(purpose)) return;
    const previous = pending.current;
    const key =
      previous?.file === file && previous.purpose === purpose ? previous.key : generateIdempotencyKey();
    pending.current = { file, purpose, key };
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await fileApi.upload(file, source.branchId, purpose, source.kind, source.id, key);
      pending.current = null;
      form.reset();
      setMessage('Máy chủ đã nhận ' + result.filename + '. Trạng thái ' + result.state + '.');
      await client.invalidateQueries({ queryKey: ['operation-files', source.kind, source.id] });
    } catch (failure) {
      setError(formatApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="space-y-2 rounded border border-slate-300 p-3 dark:border-slate-700"
      onSubmit={submit}
    >
      <h3 className="font-semibold">Tải chứng từ</h3>
      <fieldset disabled={busy} className="space-y-2">
        <label className="block">
          Loại chứng từ
          <select required name="purpose" className={inputClass}>
            {purposes.map((purpose) => (
              <option key={purpose} value={purpose}>
                {purposeLabels[purpose]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Tệp PDF hoặc ảnh
          <input
            type="file"
            name="file"
            required
            accept="application/pdf,image/png,image/jpeg"
            className={inputClass}
          />
        </label>
        <Button type="submit" size="sm">
          Tải lên để quét
        </Button>
      </fieldset>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
