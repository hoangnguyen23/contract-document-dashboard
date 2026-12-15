import React from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, RefreshCw } from 'lucide-react';
import { Button } from './Button';

export const PageHeader: React.FC<{ title: string; description?: string; actions?: React.ReactNode }> = ({ title, description, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
    <div>
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
      {description && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

export const EmptyState: React.FC<{ title: string; hint?: string }> = ({ title, hint }) => (
  <div className="flex flex-col items-center justify-center py-14 text-center text-slate-500 dark:text-slate-400">
    <Inbox className="w-10 h-10 mb-3 text-slate-300 dark:text-slate-600" />
    <p className="font-semibold text-slate-700 dark:text-slate-300">{title}</p>
    {hint && <p className="text-sm mt-1">{hint}</p>}
  </div>
);

/** Shown instead of an empty list when the list could not be loaded, so a failure is never mistaken for "no data". */
export const LoadError: React.FC<{ error: unknown; onRetry?: () => void }> = ({ error, onRetry }) => {
  const detail = (error as { detail?: string } | null)?.detail;
  return (
    <div className="flex flex-col items-center justify-center py-14 text-center text-slate-500 dark:text-slate-400" role="alert">
      <AlertTriangle className="w-10 h-10 mb-3 text-amber-400" />
      <p className="font-semibold text-slate-700 dark:text-slate-300">Không tải được dữ liệu</p>
      <p className="text-sm mt-1">{detail ?? 'Hãy thử lại sau ít phút.'}</p>
      {onRetry && <Button variant="outline" className="mt-4" onClick={onRetry}><RefreshCw className="w-4 h-4" /> Thử lại</Button>}
    </div>
  );
};

/** True when a failed request was a real "not found" (or outside the user's branch), not an outage. */
export const isNotFound = (error: unknown) => (error as { status?: number } | null)?.status === 404;

export const LoadingRows: React.FC = () => (
  <div className="p-6 space-y-3" aria-busy="true">
    {[0, 1, 2].map((i) => <div key={i} className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />)}
  </div>
);

export const Pagination: React.FC<{ page: number; size: number; total: number; onChange: (page: number) => void }> = ({ page, size, total, onChange }) => {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total <= size) return <p className="px-6 py-3 text-xs text-slate-500 dark:text-slate-400">{total} kết quả</p>;
  return (
    <div className="flex items-center justify-between px-6 py-3 text-xs text-slate-500 dark:text-slate-400">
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
export const thClass = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60';
export const tdClass = 'px-4 py-3 align-top text-slate-700 dark:text-slate-300';
export const rowClass = 'border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40';
