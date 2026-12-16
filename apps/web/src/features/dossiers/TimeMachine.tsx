import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, FileText, History, MessageSquare, Pause, Play, ShieldCheck, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LoadError, LoadingRows } from '@/components/ui/Page';
import { insightApi } from '@/lib/insightApi';
import { dossierStatusLabels, dossierStatusVariant, formatDateTime } from '@/lib/format';
import type { DossierStatus } from '@/types/archive';
import type { ReplayEvent } from '@/types/insights';
import { dossierAt, type ReviewState } from './replay';

const reviewBadge: Record<ReviewState, { label: string; variant: 'slate' | 'emerald' | 'rose' }> = {
  PENDING: { label: 'Chưa rà soát', variant: 'slate' },
  ACCEPTED: { label: 'Đạt', variant: 'emerald' },
  REJECTED: { label: 'Trả lại', variant: 'rose' },
};

const kindTone: Record<string, string> = {
  DOSSIER_CREATED: 'bg-indigo-500', STATUS: 'bg-indigo-500', SEALED: 'bg-emerald-500', DOC_ADDED: 'bg-sky-500', VERSION_ADDED: 'bg-sky-500',
  REVIEW: 'bg-amber-500', DOC_DELETED: 'bg-rose-500', NOTE: 'bg-violet-500', PAPER: 'bg-slate-400', LINKED: 'bg-teal-500', UNLINKED: 'bg-slate-400',
};

function eventTone(e: ReplayEvent) {
  if (e.kind === 'REVIEW') return e.to === 'REJECTED' ? 'bg-rose-500' : e.to === 'ACCEPTED' ? 'bg-emerald-500' : 'bg-slate-400';
  return kindTone[e.kind] ?? 'bg-slate-400';
}

/** Replays the dossier step by step: which papers it held, their versions and review results at any moment. */
export function TimeMachine({ dossierId, open, onClose }: { dossierId: string; open: boolean; onClose: () => void }) {
  const replay = useQuery({ queryKey: ['replay', dossierId], queryFn: () => insightApi.replay(dossierId), enabled: open });
  const events = replay.data?.events ?? [];
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const feed = useRef<HTMLOListElement>(null);

  // Open on "now"; the user then drags back in time.
  useEffect(() => { if (replay.data) setStep(replay.data.events.length - 1); }, [replay.data]);
  useEffect(() => {
    if (!playing) return;
    if (step >= events.length - 1) { setPlaying(false); return; }
    const t = window.setTimeout(() => setStep((s) => s + 1), 900);
    return () => window.clearTimeout(t);
  }, [playing, step, events.length]);
  useEffect(() => {
    feed.current?.querySelector(`[data-step="${step}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [step]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
      if (e.key === 'ArrowRight') setStep((s) => Math.min(events.length - 1, s + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, events.length]);

  const state = useMemo(() => (replay.data ? dossierAt(replay.data, step) : null), [replay.data, step]);
  const current = events[step];
  const span = events.length > 1 ? new Date(events[events.length - 1].at).getTime() - new Date(events[0].at).getTime() : 0;

  return (
    <Modal open={open} onClose={() => { setPlaying(false); onClose(); }} title="Cỗ máy thời gian của hồ sơ" size="xl">
      {replay.isLoading ? <LoadingRows /> : replay.isError ? <LoadError error={replay.error} onRetry={() => void replay.refetch()} /> : replay.data && state && (
        <div className="space-y-5" data-testid="time-machine">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Kéo thanh thời gian (hoặc dùng phím ←/→) để xem hồ sơ {replay.data.code} đã ở trạng thái nào, có những giấy tờ nào và kết quả rà soát ra sao tại từng thời điểm.
            Mọi bước được dựng lại từ nhật ký chống sửa.
          </p>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" variant="outline" aria-label="Bước trước" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}><ChevronLeft /></Button>
              <Button size="sm" onClick={() => { if (step >= events.length - 1) setStep(0); setPlaying((p) => !p); }}>
                {playing ? <><Pause /> Dừng</> : <><Play /> Phát lại</>}
              </Button>
              <Button size="sm" variant="outline" aria-label="Bước sau" onClick={() => setStep((s) => Math.min(events.length - 1, s + 1))} disabled={step >= events.length - 1}><ChevronRight /></Button>
              <div className="ml-auto text-right">
                <p className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums" data-testid="time-machine-at">{formatDateTime(state.at)}</p>
                <p className="text-xs text-slate-500">Bước {step + 1}/{events.length}{step === events.length - 1 ? ' · hiện tại' : ''}</p>
              </div>
            </div>
            <div className="relative pt-3">
              {/* Ticks placed by real time, so bursts of activity and quiet months are visible. */}
              <div className="absolute inset-x-0 top-0 h-3" aria-hidden>
                {events.map((e, i) => {
                  const left = span ? ((new Date(e.at).getTime() - new Date(events[0].at).getTime()) / span) * 100 : (i / Math.max(1, events.length - 1)) * 100;
                  return <span key={e.seq} className={`absolute top-0 w-1 h-3 rounded-full -translate-x-1/2 ${eventTone(e)} ${i === step ? 'ring-2 ring-indigo-300' : 'opacity-70'}`} style={{ left: `${left}%` }} />;
                })}
              </div>
              <input type="range" min={0} max={Math.max(0, events.length - 1)} value={step} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }}
                aria-label="Thời điểm" className="w-full accent-indigo-600" />
            </div>
            {current && (
              <div className="flex items-start gap-2 text-sm animate-fade-in" key={current.seq}>
                <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${eventTone(current)}`} />
                <p><span className="font-semibold text-slate-900 dark:text-white">{current.title}</span>
                  {current.detail && <span className="text-slate-600 dark:text-slate-300"> · {current.detail}</span>}
                  {current.by && <span className="text-slate-500"> · {current.by}</span>}</p>
              </div>
            )}
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="eyebrow">Trạng thái lúc đó</span>
                <Badge variant={dossierStatusVariant[state.status as DossierStatus] ?? 'slate'}>{dossierStatusLabels[state.status as DossierStatus] ?? state.status}</Badge>
                {state.sealed && <Badge variant="emerald"><ShieldCheck className="w-3 h-3 mr-1" />Đã niêm phong</Badge>}
                {state.paper && <Badge variant="slate">Bản giấy: {state.paper}</Badge>}
                <span className="text-xs text-slate-500 ml-auto">{state.documents.length} tài liệu</span>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden" data-testid="time-machine-docs">
                {state.documents.length === 0 && <li className="px-4 py-6 text-sm text-slate-500 text-center">Hồ sơ chưa có tài liệu nào ở thời điểm này.</li>}
                {state.documents.map((d) => (
                  <li key={d.doc.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${d.touched ? 'bg-indigo-50 dark:bg-indigo-950/40' : ''}`}>
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-800 dark:text-slate-100 truncate">{d.doc.title}</p>
                      <p className="text-xs text-slate-500">{d.doc.typeName}{d.doc.linked ? ' · giấy tờ dùng chung' : ''} · phiên bản {d.versionNo}</p>
                    </div>
                    {d.notes > 0 && <span className="inline-flex items-center gap-1 text-xs text-violet-600 dark:text-violet-300"><MessageSquare className="w-3.5 h-3.5" />{d.notes}</span>}
                    <Badge variant={reviewBadge[d.review].variant}>{reviewBadge[d.review].label}</Badge>
                  </li>
                ))}
                {state.deleted.map((d) => (
                  <li key={d.doc.id} className="flex items-center gap-3 px-4 py-2.5 text-sm opacity-60">
                    <Trash2 className="w-4 h-4 text-rose-400 shrink-0" />
                    <p className="flex-1 line-through text-slate-500 truncate">{d.doc.title}</p>
                    <span className="text-xs text-rose-600">đã xóa</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow mb-2 flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> Diễn biến</p>
              <ol ref={feed} className="max-h-[22rem] overflow-y-auto space-y-0.5 pr-1">
                {events.map((e, i) => (
                  <li key={e.seq} data-step={i}>
                    <button type="button" onClick={() => { setPlaying(false); setStep(i); }}
                      className={`w-full text-left flex gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${i === step ? 'bg-indigo-50 dark:bg-indigo-950/50 ring-1 ring-indigo-200 dark:ring-indigo-800' : i > step ? 'opacity-45 hover:opacity-80' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
                      <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${eventTone(e)}`} />
                      <span className="min-w-0">
                        <span className="font-medium text-slate-800 dark:text-slate-100">{e.title}</span>
                        {e.detail && <span className="block text-slate-500 truncate">{e.detail}</span>}
                        <span className="block text-slate-400 tabular-nums">{formatDateTime(e.at)}{e.by ? ` · ${e.by}` : ''}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
