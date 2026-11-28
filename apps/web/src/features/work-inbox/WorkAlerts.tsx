import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell } from 'lucide-react';
import type { DashboardMetrics } from '@/types/business';
import { useDashboardMetrics } from './useDashboardMetrics';

const alerts = [
  { key: 'reviewOverdue', action: 'overdue-reviews', label: 'Vòng duyệt quá hạn' },
  { key: 'overdueObligations', action: 'overdue-obligations', label: 'Nghĩa vụ quá hạn' },
  { key: 'noticeFailures', action: 'failed-notices', label: 'Thông báo gửi thất bại' },
  { key: 'expiring30', action: 'expiring-contracts', label: 'Hợp đồng sắp hết hạn' },
] as const satisfies ReadonlyArray<{ key: keyof DashboardMetrics; action: string; label: string }>;

export function WorkAlerts() {
  const { data, isError, isFetching, canReadMetrics, refetch } = useDashboardMetrics(true);
  const location = useLocation();
  const [openedAt, setOpenedAt] = useState<string>();
  const open = openedAt === location.key;
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hasAlerts = !isError && data && alerts.some(alert => data[alert.key] > 0);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!panel.current?.contains(event.target as Node)) setOpenedAt(undefined);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !panel.current?.contains(document.activeElement)) return;
      setOpenedAt(undefined);
      button.current?.focus();
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!canReadMetrics) return null;
  return <div className="relative" ref={panel}>
    <button ref={button} type="button" aria-label={hasAlerts ? 'Xem cảnh báo vận hành đang mở' : 'Xem cảnh báo vận hành'} aria-expanded={open} aria-controls="work-alerts" onClick={() => setOpenedAt(open ? undefined : location.key)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800">
      <Bell aria-hidden="true" className="h-5 w-5" />
      {hasAlerts && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />}
    </button>
    {open && <div id="work-alerts" className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:w-72 dark:border-slate-700 dark:bg-slate-900">
      <h2 className="px-2 py-1 text-sm font-semibold text-slate-900 dark:text-white">Cảnh báo vận hành</h2>
      {isError ? <div className="space-y-2 px-2 py-1 text-xs" role="status">
        <p className="text-rose-600 dark:text-rose-300">Chưa cập nhật được cảnh báo.</p>
        <button type="button" onClick={() => void refetch()} disabled={isFetching} className="text-indigo-600 underline dark:text-indigo-300">Thử lại</button>
      </div> : data ? <>
        <ul className="text-sm">
          {alerts.map(alert => <li key={alert.key}>
            <Link onClick={() => setOpenedAt(undefined)} to={`/dashboard?${new URLSearchParams({ work: alert.action })}#work-inbox-title`} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">
              <span>{alert.label}</span><span className="font-semibold tabular-nums">{data[alert.key]}</span>
            </Link>
          </li>)}
        </ul>
        <p className="px-2 pt-2 text-xs text-slate-500 dark:text-slate-400">Cập nhật lúc {new Date(data.asOf).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
      </> : <p className="px-2 py-2 text-xs text-slate-500" role="status">Đang tải cảnh báo…</p>}
    </div>}
  </div>;
}
