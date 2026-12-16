import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Archive, CheckCircle2, FolderOpen, GripVertical, Lock, Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { fold } from '@/lib/text';
import type { Dossier, DossierStatus } from '@/types/archive';

const columns: { status: DossierStatus; title: string; hint: string; icon: React.ReactNode; accent: string }[] = [
  { status: 'IN_PROGRESS', title: 'Đang bổ sung', hint: 'Đang thu thập giấy tờ', icon: <FolderOpen className="w-4 h-4" />, accent: 'bg-sky-500' },
  { status: 'COMPLETE', title: 'Đã đủ', hint: 'Kiểm soát viên đã xác nhận', icon: <CheckCircle2 className="w-4 h-4" />, accent: 'bg-emerald-500' },
  { status: 'ARCHIVED', title: 'Lưu trữ', hint: 'Chỉ xem và tra cứu', icon: <Archive className="w-4 h-4" />, accent: 'bg-slate-500' },
];

/** Moves the rules allow, shown while dragging. The server checks them again and has the last word. */
export function allowedMove(from: DossierStatus, to: DossierStatus, canReview: boolean) {
  if (!canReview || from === to) return false;
  return (from === 'IN_PROGRESS' && to === 'COMPLETE') || (from === 'COMPLETE' && (to === 'IN_PROGRESS' || to === 'ARCHIVED'));
}

function daysSince(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

/** Dossier flow as a board: drag a card to confirm, archive or reopen a dossier. */
export default function BoardPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { error: toastError, success } = useToast();
  const { canReview, canWriteBranch } = usePermission();
  const [q, setQ] = useState('');
  const [dragging, setDragging] = useState<Dossier | null>(null);
  // Read by the drag handlers, which can fire before the state above has re-rendered.
  const held = useRef<Dossier | null>(null);
  const [over, setOver] = useState<DossierStatus | null>(null);
  const [moved, setMoved] = useState<Record<string, DossierStatus>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const lists = useQueries({
    queries: columns.map((c) => ({ queryKey: ['dossiers', 'board', c.status], queryFn: () => archiveApi.dossiers({ status: c.status, size: 100 }) })),
  });

  const cards = useMemo(() => {
    const all = lists.flatMap((l) => l.data?.items ?? []).filter((d) => d.kind !== 'LEGAL');
    const words = fold(q.trim());
    return all.filter((d) => !words || fold(`${d.code} ${d.title} ${d.customerName}`).includes(words))
      .map((d) => ({ ...d, status: moved[d.id] ?? d.status }));
  }, [lists, q, moved]);

  const drop = async (to: DossierStatus) => {
    const d = held.current;
    held.current = null;
    setDragging(null);
    setOver(null);
    if (!d || d.status === to) return;
    setMoved((m) => ({ ...m, [d.id]: to }));
    setBusy(d.id);
    try {
      await archiveApi.changeDossierStatus(d.id, to);
      success(`Đã chuyển ${d.code}`, columns.find((c) => c.status === to)!.title);
      await client.invalidateQueries({ queryKey: ['dossiers'] });
    } catch (e) {
      const problem = e as { detail?: string; status?: number };
      // The card goes back where it was, with the server's reason.
      toastError(problem.status === 403 ? 'Vai trò của bạn không được chuyển hồ sơ' : 'Không chuyển được hồ sơ', problem.detail);
    } finally {
      setMoved((m) => { const next = { ...m }; delete next[d.id]; return next; });
      setBusy(null);
    }
  };

  return (
    <div className="max-w-[90rem] mx-auto">
      <PageHeader title="Bảng luồng hồ sơ"
        description={canReview ? 'Kéo thẻ hồ sơ sang cột khác để xác nhận đủ, lưu trữ hoặc mở lại. Cột được phép thả sẽ sáng lên; máy chủ vẫn kiểm tra lại danh mục, rà soát và quyền trước khi chuyển.'
          : 'Theo dõi hồ sơ đi qua các bước. Chỉ kiểm soát viên được chuyển trạng thái: nếu bạn thử kéo, máy chủ sẽ từ chối và thẻ trở về chỗ cũ.'}
        actions={
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lọc theo mã, tên, khách hàng" aria-label="Lọc thẻ"
              className="h-9 w-64 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
        } />
      <div className="grid gap-4 lg:grid-cols-3" data-testid="board">
        {columns.map((col) => {
          const items = cards.filter((d) => d.status === col.status);
          const ok = dragging ? allowedMove(dragging.status, col.status, canReview && canWriteBranch(dragging.branchId)) : false;
          const same = dragging?.status === col.status;
          return (
            <section key={col.status} data-column={col.status} aria-label={col.title}
              onDragOver={(e) => { if (held.current && held.current.status !== col.status) { e.preventDefault(); setOver(col.status); } }}
              onDragLeave={() => setOver((o) => (o === col.status ? null : o))}
              onDrop={(e) => { e.preventDefault(); void drop(col.status); }}
              className={`min-w-0 rounded-xl border-2 p-2.5 min-h-[24rem] transition-colors ${dragging && !same
                ? ok ? `border-dashed border-emerald-400 ${over === col.status ? 'bg-emerald-50 dark:bg-emerald-950/30' : 'bg-emerald-50/40 dark:bg-emerald-950/10'}`
                  : `border-dashed border-rose-300 dark:border-rose-900 ${over === col.status ? 'bg-rose-50 dark:bg-rose-950/30' : 'opacity-70'}`
                : 'border-transparent bg-slate-100/70 dark:bg-slate-900/50'}`}>
              <header className="flex items-center gap-2 px-1.5 pb-2.5">
                <span className={`w-2 h-2 rounded-full ${col.accent}`} />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{col.title}</h2>
                <span className="text-xs tabular-nums text-slate-500 rounded-full bg-white dark:bg-slate-800 px-2 py-0.5">{items.length}</span>
                <span className="ml-auto min-w-0 truncate text-[11px] text-slate-500">{dragging && !same ? (ok ? 'Thả vào đây' : <span className="inline-flex items-center gap-1 text-rose-600"><Lock className="w-3 h-3" />Không được phép</span>) : col.hint}</span>
              </header>
              <ul className="space-y-2">
                {items.map((d) => {
                  const pct = d.requiredTotal ? Math.round((d.requiredMet / d.requiredTotal) * 100) : null;
                  const idle = daysSince(d.updatedAt);
                  return (
                    <li key={d.id} draggable={busy !== d.id} data-card={d.code}
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', d.id); held.current = d; setDragging(d); }}
                      onDragEnd={() => { held.current = null; setDragging(null); setOver(null); }}>
                      <Card className={`group p-3 cursor-grab active:cursor-grabbing transition-[box-shadow,opacity] hover:shadow-raised ${busy === d.id ? 'opacity-60 animate-pulse' : ''} ${dragging?.id === d.id ? 'opacity-40' : ''}`}>
                        <div className="flex items-start gap-2">
                          <GripVertical className="w-4 h-4 text-slate-300 group-hover:text-slate-400 mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <button type="button" onClick={() => navigate(`/dossiers/${d.id}`)} className="text-left text-[13px] font-semibold text-slate-900 dark:text-white hover:text-indigo-600 line-clamp-2">{d.title}</button>
                            <p className="text-xs text-slate-500 truncate">{d.code} · {d.customerName}</p>
                            {pct != null && (
                              <div className="mt-2 flex items-center gap-2">
                                <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                  <div className={`h-full rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
                                </div>
                                <span className="text-[11px] tabular-nums text-slate-500">{d.requiredMet}/{d.requiredTotal}</span>
                              </div>
                            )}
                            <p className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500">
                              <span>{d.documentCount + d.linkedCount} tài liệu</span>
                              <span>·</span>
                              <span className={idle > 14 && d.status === 'IN_PROGRESS' ? 'text-amber-600' : ''}>{idle === 0 ? 'cập nhật hôm nay' : `${idle} ngày trước`}</span>
                              <span className="ml-auto">{d.branchCode}</span>
                            </p>
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
                {items.length === 0 && <li className="px-2 py-8 text-center text-xs text-slate-400">Không có hồ sơ</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
