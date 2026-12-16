import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, ArrowRight, CheckCircle2, FileWarning, FolderClock, KeyRound, MessageSquare, ScanText, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { LoadError, LoadingRows, PageHeader } from '@/components/ui/Page';
import { insightApi } from '@/lib/insightApi';
import { formatDate, formatDateTime } from '@/lib/format';
import type { Tone, WorkSection } from '@/types/insights';

const toneRing: Record<Tone, string> = {
  rose: 'bg-rose-50 text-rose-600 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20',
  amber: 'bg-amber-50 text-amber-600 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  indigo: 'bg-indigo-50 text-indigo-600 ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/20',
  sky: 'bg-sky-50 text-sky-600 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
};
const dot: Record<Tone, string> = { rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500', indigo: 'bg-indigo-500', sky: 'bg-sky-500', slate: 'bg-slate-400' };

const icons: Record<string, React.ReactNode> = {
  rejected: <Undo2 className="w-5 h-5" />, ready: <CheckCircle2 className="w-5 h-5" />, review: <ShieldCheck className="w-5 h-5" />,
  stale: <FolderClock className="w-5 h-5" />, unreadable: <ScanText className="w-5 h-5" />, expiring: <AlarmClock className="w-5 h-5" />,
  loans: <FileWarning className="w-5 h-5" />, access: <KeyRound className="w-5 h-5" />, notes: <MessageSquare className="w-5 h-5" />,
};

function Section({ s }: { s: WorkSection }) {
  return (
    <Card className="flex flex-col" data-testid={`work-${s.key}`}>
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <span className={`grid place-items-center w-10 h-10 rounded-xl ring-1 ring-inset shrink-0 ${toneRing[s.tone]}`}>{icons[s.key] ?? <Sparkles className="w-5 h-5" />}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">{s.title}
            <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">{s.total}</span></h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.hint}</p>
        </div>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
        {s.items.map((it, i) => (
          <li key={i}>
            <Link to={it.to} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot[it.tone]}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{it.title}{it.mine && <span className="ml-1.5 text-[11px] font-normal text-indigo-600 dark:text-indigo-400">của bạn</span>}</span>
                {it.subtitle && <span className="block text-xs text-slate-500 truncate">{it.subtitle}</span>}
              </span>
              {it.days != null && <span className={`text-xs tabular-nums shrink-0 ${it.days < 0 ? 'text-rose-600' : 'text-slate-500'}`}>{it.days < 0 ? `quá ${-it.days} ngày` : it.days === 0 ? 'hôm nay' : `${it.days} ngày`}</span>}
              {it.days == null && it.at && <span className="text-xs text-slate-400 shrink-0">{formatDateTime(it.at)}</span>}
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-500 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
      {s.total > s.items.length && <p className="px-5 py-2 text-xs text-slate-500 border-t border-slate-100 dark:border-slate-800">và {s.total - s.items.length} việc khác</p>}
    </Card>
  );
}

/** The morning list: what is waiting for me today, most urgent first. */
export default function MyWorkPage() {
  const work = useQuery({ queryKey: ['my-work'], queryFn: insightApi.myWork });
  const sections = work.data?.sections.filter((s) => s.total > 0) ?? [];
  const total = sections.reduce((n, s) => n + s.total, 0);
  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader title={work.data ? `${work.data.greeting}, ${work.data.displayName}` : 'Việc của tôi'}
        description={work.data ? `${formatDate(work.data.today)} · ${total ? `${total} việc đang chờ bạn, xếp từ việc gấp nhất.` : 'Không còn việc nào chờ bạn.'} Danh sách tự cập nhật khi đồng nghiệp thay đổi hồ sơ.` : undefined} />
      {work.isLoading ? <Card><LoadingRows /></Card> : work.isError ? <Card><LoadError error={work.error} onRetry={() => void work.refetch()} /></Card>
        : sections.length === 0 ? (
          <Card className="py-16 text-center">
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
            <p className="mt-3 font-semibold text-slate-900 dark:text-white">Mọi việc đã xong</p>
            <p className="text-sm text-slate-500">Không có tài liệu bị trả lại, hồ sơ chờ duyệt hay giấy tờ sắp hết hạn.</p>
          </Card>
        ) : <div className="grid gap-5 md:grid-cols-2">{sections.map((s) => <Section key={s.key} s={s} />)}</div>}
    </div>
  );
}
