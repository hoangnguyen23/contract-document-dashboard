import { Link } from 'react-router-dom';
import { ArrowRight, ListTodo } from 'lucide-react';

/** Label and destination of each kind of waiting work the dashboard counts. */
const kinds: Record<string, { label: (n: number) => string; to: string }> = {
  pendingAccessRequests: { label: (n) => `${n} yêu cầu xem hồ sơ từ chi nhánh khác chờ duyệt`, to: '/access-requests' },
  openAlerts: { label: (n) => `${n} cảnh báo truy cập bất thường chưa xử lý`, to: '/access-alerts' },
  overdueLoans: { label: (n) => `${n} hồ sơ giấy quá hạn trả`, to: '/paper-storage?tab=overdue' },
  retentionDue: { label: (n) => `${n} hồ sơ hết thời hạn lưu trữ, cần xem xét tiêu hủy`, to: '/retention?view=due' },
  pendingDisposals: { label: (n) => `${n} đề xuất tiêu hủy hồ sơ chờ duyệt`, to: '/retention?view=proposed' },
  rejectedDocuments: { label: (n) => `${n} tài liệu bị kiểm soát viên trả lại, cần sửa`, to: '/search?review=REJECTED&dossierStatus=IN_PROGRESS' },
};

/** Links to work waiting for someone: sent-back documents, alerts, requests… Hidden when there is nothing to do. */
export function TodoStrip({ todo }: { todo: Record<string, number> | undefined }) {
  const items = Object.entries(todo ?? {}).filter(([key, n]) => n > 0 && kinds[key]);
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/20 bg-gradient-to-r from-indigo-50 to-white dark:from-indigo-500/10 dark:to-slate-900 px-4 py-3.5 shadow-card">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-indigo-800 dark:text-indigo-200 mb-2.5"><ListTodo className="w-4 h-4" /> Việc cần làm</p>
      <ul className="flex flex-wrap gap-2">
        {items.map(([key, n]) => (
          <li key={key}>
            <Link to={kinds[key].to} className="group inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-[13px] font-medium text-slate-800 dark:text-slate-200 shadow-[0_1px_2px_rgb(16_24_40/0.05)] transition-colors hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300">
              {kinds[key].label(n)} <ArrowRight className="w-3.5 h-3.5 text-indigo-500 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
