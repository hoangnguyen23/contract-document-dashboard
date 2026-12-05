import type { FormEvent, ReactNode } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { CursorPager } from '@/components/common/CursorPager';
import { usePages } from '@/hooks/usePages';
import { useIntentKey } from '@/features/approvals/useIntentKey';
import { useToast } from '@/context/ToastContext';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';
import {
  directoryPage,
  directoryRecord,
  pathOf,
  resourcePath,
  type Collection,
  type DirectoryRecord,
} from './directoryApi';

export const field =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950';
export const panel =
  'space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900';
export const linkClass = 'font-medium text-indigo-700 underline dark:text-indigo-300';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const value = (data: FormData, name: string) => String(data.get(name) ?? '').trim();

export function useDirectoryRecord<T>(collection: Collection, id: string | null) {
  return useQuery({
    queryKey: ['directory', collection, 'detail', id],
    queryFn: ({ signal }) => directoryRecord<T>(collection, id!, signal),
    enabled: !!id && uuid.test(id),
    retry: false,
  });
}

export function RecordStatus({ id, loading, error }: { id: string; loading: boolean; error: unknown }) {
  if (!uuid.test(id)) return <p role="alert">Mã bản ghi không hợp lệ.</p>;
  if (error) return <p role="alert">{formatApiError(error).message}</p>;
  return <p role="status">{loading ? 'Đang tải bản ghi…' : 'Bản ghi chưa sẵn sàng.'}</p>;
}

export function DirectoryList<T extends DirectoryRecord>({
  collection,
  filters,
  labels,
  row,
  selected,
  onSelect,
}: {
  collection: Collection;
  filters: Record<string, string>;
  labels: string[];
  row: (item: T) => ReactNode[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const pages = usePages();
  const query = useQuery({
    queryKey: ['directory', collection, 'list', filters, pages.cursor],
    queryFn: ({ signal }) => directoryPage<T>(collection, { ...filters, cursor: pages.cursor }, signal),
    retry: false,
  });
  return (
    <div className={panel}>
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="outline"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          Tải lại danh sách
        </Button>
      </div>
      {query.isPending && <p role="status">Đang tải danh sách…</p>}
      {query.isError && (
        <p role="alert">{formatApiError(query.error).message} Hãy tải lại hoặc trở về trang đầu.</p>
      )}
      {query.data?.items.length === 0 && <p>Không có bản ghi phù hợp.</p>}
      {!!query.data?.items.length && (
        <div className="overflow-x-auto">
          <table className="record-table w-full text-left text-sm">
            <thead>
              <tr>
                {labels.map((label) => (
                  <th key={label} scope="col" className="p-2">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((item) => (
                <tr key={item.id} className="border-t border-slate-200 dark:border-slate-700">
                  {row(item).map((cell, index) => (
                    <td key={index} data-label={labels[index]} className="p-2 align-top">
                      {index === 0 ? (
                        <button
                          type="button"
                          aria-pressed={selected === item.id}
                          className={linkClass}
                          onClick={() => onSelect(item.id)}
                        >
                          {cell}
                        </button>
                      ) : (
                        cell
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CursorPager pages={pages} next={query.data?.nextCursor} busy={query.isFetching} local={false} />
    </div>
  );
}

export type DirectoryWrite = {
  collection: Collection;
  record?: DirectoryRecord;
  command?: boolean;
  body: object;
};

export function useDirectoryWrite<T extends DirectoryRecord>(written: (item: T) => void) {
  const client = useQueryClient();
  const { success } = useToast();
  const intent = useIntentKey();
  return useMutation({
    mutationFn: async ({ collection, record, command, body }: DirectoryWrite) => {
      const url = record
        ? resourcePath(collection, record.id) + (command ? '/commands' : '')
        : pathOf(collection);
      const headers = {
        'Idempotency-Key': intent.keyFor(url, record?.version, body),
        ...(record && { 'If-Match': '"r-' + record.version + '"' }),
      };
      const method = record && !command ? 'put' : 'post';
      return (await apiClient[method]<T>(url, body, { headers })).data;
    },
    onSuccess: async (item, { collection }) => {
      intent.clear();
      client.setQueryData(['directory', collection, 'detail', item.id], item);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['directory'] }),
        client.invalidateQueries({ queryKey: ['relationships-dropdown'] }),
        client.invalidateQueries({ queryKey: ['audit-events-list'] }),
        client.invalidateQueries({ queryKey: ['dashboard-metrics'] }),
      ]);
      success('Đã ghi nhận thay đổi');
      written(item);
    },
  });
}

export function RecordActions({ record }: { record: DirectoryRecord }) {
  return (
    record.blockedActions.length > 0 && (
      <ul className="list-disc pl-5 text-sm text-amber-800 dark:text-amber-200">
        {record.blockedActions.map((item) => (
          <li key={item.action}>{item.reason}</li>
        ))}
      </ul>
    )
  );
}

export function ActionForm({
  children,
  label,
  busy,
  error,
  onSubmit,
  extra,
}: {
  children: ReactNode;
  label: string;
  busy: boolean;
  error?: unknown;
  onSubmit: (data: FormData, submitter: string) => void;
  extra?: ReactNode;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    onSubmit(
      new FormData(event.currentTarget),
      submitter instanceof HTMLButtonElement ? submitter.value : ''
    );
  }
  const problem = error ? formatApiError(error) : null;
  return (
    <form onSubmit={submit} aria-label={label} className="space-y-3">
      <fieldset disabled={busy} className="space-y-3">
        {children}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Đang gửi…' : label}
          </Button>
          {extra}
        </div>
      </fieldset>
      {problem && (
        <div
          role="alert"
          className="rounded-md bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100"
        >
          <p>{problem.message}</p>
          {problem.traceId && <p className="break-all">Mã tra soát {problem.traceId}</p>}
        </div>
      )}
    </form>
  );
}

export function TextField({
  label,
  name,
  defaultValue,
  maxLength,
  pattern,
  required = true,
  type = 'text',
  minLength,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  maxLength?: number;
  minLength?: number;
  pattern?: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        className={field}
        name={name}
        defaultValue={defaultValue}
        maxLength={maxLength}
        minLength={minLength}
        pattern={pattern}
        required={required}
        type={type}
      />
    </label>
  );
}

export function ReasonField() {
  return (
    <label className="block text-sm">
      Lý do
      <textarea className={field} name="reason" required maxLength={1000} rows={3} />
    </label>
  );
}

export function ActiveField({ active }: { active: boolean }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" name="active" defaultChecked={active} /> Đang hoạt động
    </label>
  );
}

export function ActivityFilter({ onChange }: { onChange: (active: string) => void }) {
  return (
    <label className="block text-sm">
      Tình trạng
      <select
        className={field}
        defaultValue=""
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        <option value="">Tất cả</option>
        <option value="true">Đang hoạt động</option>
        <option value="false">Đã ngừng</option>
      </select>
    </label>
  );
}

export function RemotePicker<T extends DirectoryRecord>({
  label,
  collection,
  filters,
  caption,
  id,
  selectedCaption,
  changed,
  eligible,
  required = true,
  emptyLabel,
}: {
  label: string;
  collection: Collection;
  filters?: Record<string, string>;
  caption: (item: T) => string;
  id: string;
  selectedCaption?: string;
  eligible?: (item: T) => boolean;
  required?: boolean;
  emptyLabel?: string;
  changed: (id: string, caption?: string) => void;
}) {
  const pages = usePages();
  const query = useQuery({
    queryKey: ['directory', collection, 'picker', filters, pages.cursor],
    queryFn: ({ signal }) => directoryPage<T>(collection, { ...filters, cursor: pages.cursor }, signal),
    retry: false,
  });
  const items = (query.data?.items ?? []).filter((item) => !eligible || eligible(item));
  return (
    <div className="space-y-1">
      <label className="block text-sm">
        {label}
        <select
          className={field}
          value={id}
          onChange={(event) => {
            const item = items.find((candidate) => candidate.id === event.currentTarget.value);
            changed(event.currentTarget.value, item && caption(item));
          }}
          required={required}
        >
          <option value="">{emptyLabel ?? 'Chọn ' + label.toLowerCase()}</option>
          {!!id && !items.some((item) => item.id === id) && (
            <option value={id}>{selectedCaption ?? id}</option>
          )}
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {caption(item)}
            </option>
          ))}
        </select>
      </label>
      {query.isPending && <p role="status">Đang tải lựa chọn…</p>}
      {query.isError && <p role="alert">{formatApiError(query.error).message}</p>}
      <CursorPager pages={pages} next={query.data?.nextCursor} busy={query.isFetching} local={false} />
    </div>
  );
}
