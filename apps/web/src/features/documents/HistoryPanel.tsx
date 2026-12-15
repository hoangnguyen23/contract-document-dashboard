import { useQuery } from '@tanstack/react-query';
import { Download, Eye, FilePlus2, FileUp, Pencil, Trash2, type LucideIcon } from 'lucide-react';
import { archiveApi } from '@/lib/archiveApi';
import { auditActionLabels } from '@/lib/format';
import type { HistoryEvent } from '@/types/archive';

const icons: Record<string, { icon: LucideIcon; tone: string }> = {
  DOCUMENT_UPLOADED: { icon: FilePlus2, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  DOCUMENT_VERSION_ADDED: { icon: FileUp, tone: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' },
  DOCUMENT_UPDATED: { icon: Pencil, tone: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  DOCUMENT_DELETED: { icon: Trash2, tone: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  DOCUMENT_DOWNLOADED: { icon: Download, tone: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' },
  DOCUMENT_VIEWED: { icon: Eye, tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
};

/** Groups events by calendar day (Vietnam time), keeping the newest-first order. */
export function byDay(events: HistoryEvent[]): [string, HistoryEvent[]][] {
  const days = new Map<string, HistoryEvent[]>();
  for (const e of events) {
    const day = new Date(e.at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return [...days];
}

/** Who did what to this document and when: uploads, new versions, edits, every view and download. */
export function HistoryPanel({ documentId }: { documentId: string }) {
  const history = useQuery({ queryKey: ['document-history', documentId], queryFn: () => archiveApi.documentHistory(documentId) });
  if (history.isLoading) return <p className="text-sm text-slate-500 py-6">Đang tải lịch sử…</p>;
  if (history.isError || !history.data) return <p className="text-sm text-rose-600 py-6">Không tải được lịch sử tài liệu.</p>;
  const events = history.data;
  const people = new Set(events.filter((e) => e.action === 'DOCUMENT_VIEWED' || e.action === 'DOCUMENT_DOWNLOADED').map((e) => e.username));
  const count = (action: string) => events.filter((e) => e.action === action).length;

  return (
    <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[['Lượt xem', count('DOCUMENT_VIEWED')], ['Lượt tải xuống', count('DOCUMENT_DOWNLOADED')], ['Người đã mở', people.size]].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2">
            <dd className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{value}</dd>
            <dt className="text-xs text-slate-500">{label}</dt>
          </div>
        ))}
      </dl>
      {byDay(events).map(([day, list]) => (
        <section key={day}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">{day}</h3>
          <ol className="relative border-l border-slate-200 dark:border-slate-800 ml-3 space-y-3">
            {list.map((e) => {
              const { icon: Icon, tone } = icons[e.action] ?? icons.DOCUMENT_VIEWED;
              return (
                <li key={e.id} className="ml-5">
                  <span className={'absolute -left-3 flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-white dark:ring-slate-900 ' + tone}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <p className="text-sm">
                    <span className="font-semibold text-slate-900 dark:text-white">{e.displayName ?? e.username ?? 'Hệ thống'}</span>
                    {e.branchCode && <span className="text-xs text-slate-500"> · {e.branchCode}</span>}
                    <span className="text-slate-600 dark:text-slate-300"> — {auditActionLabels[e.action] ?? e.action}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {new Date(e.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}
                    {e.detail && ` · ${e.detail}`}{e.ipAddress && ` · IP ${e.ipAddress}`}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {events.length >= 500 && <p className="text-xs text-slate-500">Hiển thị 500 sự kiện gần nhất; xem đầy đủ ở trang Nhật ký.</p>}
    </div>
  );
}
