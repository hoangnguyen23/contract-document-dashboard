import { Eye } from 'lucide-react';
import { initials, roleLabels } from '@/lib/format';
import type { Viewer } from '@/types/insights';

const tints = ['bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-violet-500', 'bg-teal-500'];

/** A stable colour per person, so the same colleague keeps the same avatar everywhere. */
export function tintFor(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return tints[h % tints.length];
}

/** "Đang xem": the colleagues who have this dossier open right now. */
export function Viewers({ viewers }: { viewers: Viewer[] }) {
  if (viewers.length === 0) return null;
  const names = viewers.map((v) => v.displayName).join(', ');
  return (
    <div className="flex items-center gap-2 rounded-full border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 pl-1 pr-3 py-1"
      role="status" aria-label={`Đang xem: ${names}`} data-testid="viewers">
      <div className="flex -space-x-2">
        {viewers.slice(0, 4).map((v) => (
          <span key={v.userId} title={`${v.displayName} · ${roleLabels[v.role]}${v.onDocument ? ' · đang mở một tài liệu' : ''}`}
            className={`relative grid place-items-center w-7 h-7 rounded-full text-[10.5px] font-semibold text-white ring-2 ring-white dark:ring-slate-900 ${tintFor(v.username)}`}>
            {initials(v.displayName)}
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 animate-pulse" />
          </span>
        ))}
        {viewers.length > 4 && <span className="grid place-items-center w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 text-[10.5px] font-semibold ring-2 ring-white dark:ring-slate-900">+{viewers.length - 4}</span>}
      </div>
      <span className="text-xs text-emerald-800 dark:text-emerald-200 inline-flex items-center gap-1">
        <Eye className="w-3.5 h-3.5" />
        {viewers.length === 1 ? `${viewers[0].displayName} đang xem` : `${viewers.length} người đang xem`}
      </span>
    </div>
  );
}
