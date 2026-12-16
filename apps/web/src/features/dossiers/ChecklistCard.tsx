import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Circle, ClipboardList, Undo2 } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { cn } from '@/components/ui/Button';
import { archiveApi } from '@/lib/archiveApi';
import type { ChecklistItemStatus } from '@/types/archive';

/** A thin progress bar: required kinds of documents present out of the total. */
export function ChecklistBar({ met, total, compact = false }: { met: number; total: number; compact?: boolean }) {
  const percent = total === 0 ? 100 : Math.floor((met * 100) / total);
  const color = percent === 100 ? 'bg-emerald-500' : percent >= 50 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <div className={cn('flex items-center gap-2', compact ? 'mt-1' : '')} title={`${met}/${total} giấy tờ bắt buộc`}>
      <div className={cn('flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden', compact ? 'h-1.5 w-16' : 'h-2')}>
        <div className={cn('h-full rounded-full transition-all', color)} style={{ width: `${percent}%` }} />
      </div>
      <span className="text-[11px] font-semibold text-slate-500 tabular-nums">{compact ? `${met}/${total}` : `${percent}%`}</span>
    </div>
  );
}

const statusView: Record<ChecklistItemStatus, { icon: ReactNode; label: string; className: string }> = {
  OK: { icon: <CheckCircle2 className="w-4 h-4 text-emerald-500" />, label: 'Đã có', className: 'text-slate-700 dark:text-slate-300' },
  MISSING: { icon: <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600" />, label: 'Còn thiếu', className: 'text-slate-700 dark:text-slate-300' },
  EXPIRED: { icon: <AlertTriangle className="w-4 h-4 text-rose-500" />, label: 'Đã hết hạn', className: 'text-rose-700 dark:text-rose-300' },
  REJECTED: { icon: <Undo2 className="w-4 h-4 text-amber-500" />, label: 'Bị trả lại', className: 'text-amber-700 dark:text-amber-300' },
};

/** What the dossier's type requires and what is still missing, expired or sent back. */
export function ChecklistCard({ dossierId, version }: { dossierId: string; version: string }) {
  const checklist = useQuery({ queryKey: ['checklist', dossierId, version], queryFn: () => archiveApi.dossierChecklist(dossierId) });
  const data = checklist.data;
  if (!data || !data.dossierTypeCode) return null;
  const missing = data.items.filter((i) => i.required && i.status !== 'OK');
  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-indigo-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Danh mục giấy tờ</h3>
        </div>
        <p className="text-xs text-slate-500">{data.dossierTypeName} · {data.requiredMet}/{data.requiredTotal} giấy tờ bắt buộc</p>
        <ChecklistBar met={data.requiredMet} total={data.requiredTotal} />
        {missing.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300">Còn {missing.length} mục chưa đạt nên chưa xác nhận đủ được.</p>
        )}
      </CardHeader>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {data.items.map((item) => {
          const view = statusView[item.status];
          return (
            <li key={item.documentTypeCode} className="px-5 py-2.5 flex items-start gap-2.5 text-xs">
              <span className="mt-0.5 shrink-0">{view.icon}</span>
              <div className="min-w-0 flex-1">
                <p className={cn('font-semibold', view.className)}>
                  {item.documentTypeName}
                  {!item.required && <span className="ml-1.5 font-normal text-slate-400">(tùy chọn)</span>}
                </p>
                {item.note && <p className="text-slate-500">{item.note}</p>}
              </div>
              <span className={cn('shrink-0 text-[11px]', item.status === 'OK' ? 'text-slate-400' : view.className)}>
                {item.status === 'OK' ? `${item.documentCount} tệp` : item.required || item.status !== 'MISSING' ? view.label : ''}
              </span>
            </li>
          );
        })}
      </ul>
      {data.extras.length > 0 && (
        <CardContent className="py-3 text-[11px] text-slate-500 border-t border-slate-100 dark:border-slate-800">
          Ngoài danh mục: {data.extras.map((e) => `${e.documentTypeName} (${e.documentCount})`).join(', ')}
        </CardContent>
      )}
    </Card>
  );
}
