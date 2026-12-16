import React from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, RefreshCw } from 'lucide-react';
import { Button } from './Button';

export const PageHeader: React.FC<{ title: string; description?: string; actions?: React.ReactNode }> = ({ title, description, actions }) => (
  <div className="page-header flex flex-col sm:flex-row sm:items-start justify-between gap-x-6 gap-y-4 mb-6">
    <div className="min-w-0">
      <h1 className="text-[26px] leading-tight font-semibold text-slate-900 dark:text-white text-balance">{title}</h1>
      {description && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-3xl text-pretty">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center sm:justify-end gap-2 sm:max-w-[60%] sm:pt-1">{actions}</div>}
  </div>
);

export const EmptyState: React.FC<{ title: string; hint?: string }> = ({ title, hint }) => (
  <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-slate-500 dark:text-slate-400">
    <div className="mb-4 grid place-items-center w-12 h-12 rounded-xl bg-slate-100 ring-1 ring-inset ring-slate-200 dark:bg-slate-800/70 dark:ring-slate-700/70">
      <Inbox className="w-6 h-6 text-slate-400 dark:text-slate-500" />
    </div>
    <p className="font-medium text-slate-800 dark:text-slate-200">{title}</p>
    {hint && <p className="text-sm mt-1 max-w-sm text-pretty">{hint}</p>}
  </div>
);

/** Shown instead of an empty list when the list could not be loaded, so a failure is never mistaken for "no data". */
export const LoadError: React.FC<{ error: unknown; onRetry?: () => void }> = ({ error, onRetry }) => {
  const detail = (error as { detail?: string } | null)?.detail;
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-slate-500 dark:text-slate-400" role="alert">
      <div className="mb-4 grid place-items-center w-12 h-12 rounded-xl bg-amber-50 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-400/20">
        <AlertTriangle className="w-6 h-6 text-amber-500" />
      </div>
      <p className="font-medium text-slate-800 dark:text-slate-200">Không tải được dữ liệu</p>
      <p className="text-sm mt-1">{detail ?? 'Hãy thử lại sau ít phút.'}</p>
      {onRetry && <Button variant="outline" className="mt-4" onClick={onRetry}><RefreshCw className="w-4 h-4" /> Thử lại</Button>}
    </div>
  );
};

/** True when a failed request was a real "not found" (or outside the user's branch), not an outage. */
export const isNotFound = (error: unknown) => (error as { status?: number } | null)?.status === 404;

export const LoadingRows: React.FC = () => (
  <div className="p-5 space-y-3" aria-busy="true">
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="flex items-center gap-3 animate-pulse" style={{ animationDelay: i * 120 + 'ms' }}>
        <div className="h-9 w-9 rounded-lg bg-slate-100 dark:bg-slate-800" />
        <div className="flex-1 space-y-2">
          <div className="h-3 rounded bg-slate-100 dark:bg-slate-800" style={{ width: 70 - i * 10 + '%' }} />
          <div className="h-2.5 w-1/3 rounded bg-slate-100/80 dark:bg-slate-800/70" />
        </div>
      </div>
    ))}
  </div>
);

export const Pagination: React.FC<{ page: number; size: number; total: number; onChange: (page: number) => void }> = ({ page, size, total, onChange }) => {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total <= size) return <p className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">{total} kết quả</p>;
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800">
      <span>{total} kết quả · Trang {page + 1}/{pages}</span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page === 0} onClick={() => onChange(page - 1)}>
          <ChevronLeft className="w-4 h-4" /> Trước
        </Button>
        <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>
          Sau <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
};

export const tableClass = 'record-table w-full text-sm';
export const thClass = 'px-4 py-2.5 text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/30 border-b border-slate-200/80 dark:border-slate-800 whitespace-nowrap first:pl-5 last:pr-5';
export const tdClass = 'px-4 py-3 align-top text-slate-700 dark:text-slate-300 first:pl-5 last:pr-5';
export const rowClass = 'border-t border-slate-100 first:border-t-0 dark:border-slate-800/80 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40';
