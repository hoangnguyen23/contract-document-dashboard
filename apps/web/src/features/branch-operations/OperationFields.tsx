import type { InputHTMLAttributes, ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { formatApiError } from '@/lib/apiUtils';

export const fieldStyle =
  'block w-full rounded-lg border border-slate-400 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-900';
export const panelStyle =
  'space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900';
export const linkStyle = 'font-medium text-indigo-700 underline dark:text-indigo-300';

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <input className={fieldStyle} {...props} />
    </label>
  );
}

export function Options({
  label,
  name,
  values,
  defaultValue,
  allowEmpty,
}: {
  label: string;
  name: string;
  values: Record<string, string>;
  defaultValue?: string | null;
  allowEmpty?: boolean;
}) {
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <select
        className={fieldStyle}
        name={name}
        defaultValue={defaultValue ?? ''}
        required={!allowEmpty}
      >
        <option value="">{allowEmpty ? 'Tất cả / chưa chọn' : 'Chọn một giá trị'}</option>
        {Object.entries(values).map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function QueryState({
  query,
  children,
  empty = 'Chưa có bản ghi.',
}: {
  query: Pick<UseQueryResult<unknown>, 'isPending' | 'isError' | 'error' | 'refetch'>;
  children: ReactNode;
  empty?: string;
}) {
  if (query.isPending) return <p role="status">Đang tải…</p>;
  if (query.isError)
    return (
      <div role="alert" className={panelStyle}>
        <p>{formatApiError(query.error).message}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>
          Tải lại
        </Button>
      </div>
    );
  return children || <p>{empty}</p>;
}

const sourcePaths: Record<string, string> = {
  CONTRACT: '/contracts',
  CHANGE: '/changes',
  NOTICE: '/notices',
  DATA_REQUEST: '/data-requests',
  INCIDENT: '/incidents',
  OBLIGATION: '/obligations',
  CONTROL_REQUEST: '/control-requests',
  DOSSIER: '/dossiers',
  FILE: '/documents',
  RELATIONSHIP: '/customers?section=relationships',
  ROUND: '/approvals',
  JOB: '/jobs',
  USER: '/users',
  BRANCH: '/branches',
  POLICY: '/policies',
  PARTY: '/customers?section=parties',
  CONTACT_REQUEST: '/customers?section=contact-requests',
};

export function SourceLink({ kind, id, children }: { kind: string; id: string; children?: ReactNode }) {
  const path = sourcePaths[kind];
  if (!path) return <span className="break-all">{children ?? id}</span>;
  return (
    <Link
      className={linkStyle}
      to={path + (path.includes('?') ? '&' : '?') + 'id=' + encodeURIComponent(id)}
    >
      {children ?? id}
    </Link>
  );
}
