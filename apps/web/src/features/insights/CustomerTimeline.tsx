import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LoadError, LoadingRows } from '@/components/ui/Page';
import { segmentClass, segmentListClass } from '@/components/ui/styles';
import { insightApi } from '@/lib/insightApi';
import { formatDate, formatDateTime } from '@/lib/format';
import type { Tone, TimelineEvent } from '@/types/insights';

const DAY = 86_400_000;
const fill: Record<Tone, string> = { indigo: '#4f46e5', emerald: '#059669', amber: '#d97706', rose: '#e11d48', slate: '#64748b', sky: '#0284c7' };
const LANE = 54, LEFT = 128, TOP = 28;

const when = (e: TimelineEvent) => new Date(e.at ?? `${e.day}T12:00:00`).getTime();

function ticks(t0: number, t1: number): { t: number; label: string; major: boolean }[] {
  const span = (t1 - t0) / DAY;
  const out: { t: number; label: string; major: boolean }[] = [];
  const start = new Date(t0);
  const stepMonths = span > 1500 ? 12 : span > 700 ? 6 : span > 300 ? 3 : span > 90 ? 1 : 0;
  if (stepMonths === 0) {
    for (let t = Math.ceil(t0 / (7 * DAY)) * 7 * DAY; t <= t1; t += 7 * DAY) out.push({ t, label: formatDate(new Date(t).toISOString().slice(0, 10)).slice(0, 5), major: false });
    return out;
  }
  for (let d = new Date(start.getFullYear(), Math.floor(start.getMonth() / stepMonths) * stepMonths, 1); d.getTime() <= t1; d = new Date(d.getFullYear(), d.getMonth() + stepMonths, 1)) {
    if (d.getTime() < t0) continue;
    out.push({ t: d.getTime(), label: d.getMonth() === 0 ? String(d.getFullYear()) : `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`, major: d.getMonth() === 0 });
  }
  return out;
}

/** Customer 360°: every dossier, paper, validity date, representative and paper loan on one zoomable time line. */
export function CustomerTimeline({ customerId }: { customerId: string }) {
  const navigate = useNavigate();
  const data = useQuery({ queryKey: ['customer-timeline', customerId], queryFn: () => insightApi.customerTimeline(customerId) });
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<TimelineEvent | null>(null);
  const [pinned, setPinned] = useState<TimelineEvent | null>(null);
  const pan = useRef<{ x: number; r: [number, number] } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setWidth(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, [data.isSuccess]);

  const full = useMemo<[number, number]>(() => {
    const events = data.data?.events ?? [];
    const today = data.data ? new Date(`${data.data.today}T12:00:00`).getTime() : Date.now();
    const times = events.map(when);
    const t0 = Math.min(today - 30 * DAY, ...times);
    const t1 = Math.max(today + 60 * DAY, ...times);
    const pad = (t1 - t0) * 0.04;
    return [t0 - pad, t1 + pad];
  }, [data.data]);
  // Opens on the busy part: at most six years back and four ahead; “Toàn bộ” shows everything.
  const cozy = useMemo<[number, number]>(() => {
    const today = data.data ? new Date(`${data.data.today}T12:00:00`).getTime() : Date.now();
    return [Math.max(full[0], today - 6 * 365 * DAY), Math.min(full[1], today + 4 * 365 * DAY)];
  }, [full, data.data]);
  const [t0, t1] = range ?? cozy;

  if (data.isLoading) return <LoadingRows />;
  if (data.isError) return <LoadError error={data.error} onRetry={() => void data.refetch()} />;
  const tl = data.data!;
  const lanes = tl.lanes.filter((l) => tl.events.some((e) => e.lane === l));
  const plot = Math.max(200, width - LEFT - 16);
  const x = (t: number) => LEFT + ((t - t0) / (t1 - t0)) * plot;
  const today = new Date(`${tl.today}T12:00:00`).getTime();
  const height = TOP + lanes.length * LANE + 8;
  const zoomTo = (days: number | null) => setRange(days == null ? full : [today - days * DAY * 0.75, today + days * DAY * 0.25]);

  // Stagger events that would overlap in the same lane.
  const placed = new Map<string, number>();
  for (const lane of lanes) {
    const rows: number[] = [];
    tl.events.filter((e) => e.lane === lane).sort((a, b) => when(a) - when(b)).forEach((e) => {
      const px = x(when(e));
      let row = rows.findIndex((end) => px - end > 14);
      if (row < 0) { row = rows.length; rows.push(px); } else rows[row] = px;
      placed.set(e.id, row % 3);
    });
  }
  const shown = pinned ?? hover;

  return (
    <div className="space-y-3" data-testid="customer-timeline">
      <div className="flex flex-wrap items-center gap-2">
        <div className={segmentListClass}>
          {[['Toàn bộ', null], ['2 năm', 730], ['1 năm', 365], ['6 tháng', 182]].map(([label, days]) => (
            <button key={String(label)} type="button" className={segmentClass(days == null ? range === full : Math.round((t1 - t0) / DAY) === days)} onClick={() => zoomTo(days as number | null)}>{label}</button>
          ))}
        </div>
        <span className="text-xs text-slate-500">{tl.events.length} sự kiện · cuộn chuột để phóng to, kéo để di chuyển</span>
      </div>
      <div ref={box} className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden">
        <svg width={width} height={height} className="block select-none touch-none cursor-grab active:cursor-grabbing"
          onWheel={(e) => {
            const r = box.current!.getBoundingClientRect();
            const at = t0 + ((e.clientX - r.left - LEFT) / plot) * (t1 - t0);
            const k = e.deltaY < 0 ? 0.8 : 1.25;
            const span = Math.min(full[1] - full[0], Math.max(20 * DAY, (t1 - t0) * k));
            const f = (at - t0) / (t1 - t0);
            setRange([at - f * span, at - f * span + span]);
          }}
          onPointerDown={(e) => { pan.current = { x: e.clientX, r: [t0, t1] }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
          onPointerMove={(e) => {
            const p = pan.current;
            if (!p) return;
            const dt = ((e.clientX - p.x) / plot) * (p.r[1] - p.r[0]);
            if (Math.abs(e.clientX - p.x) > 2) setRange([p.r[0] - dt, p.r[1] - dt]);
          }}
          onPointerUp={() => { pan.current = null; }}>
          {lanes.map((lane, i) => (
            <g key={lane}>
              <rect x={0} y={TOP + i * LANE} width={width} height={LANE} className={i % 2 ? 'fill-slate-50 dark:fill-slate-900/60' : 'fill-transparent'} />
              <text x={12} y={TOP + i * LANE + LANE / 2 + 4} className="fill-slate-600 dark:fill-slate-300" style={{ fontSize: 12, fontWeight: 600 }}>{lane}</text>
            </g>
          ))}
          <line x1={LEFT} x2={LEFT} y1={TOP} y2={height} className="stroke-slate-200 dark:stroke-slate-800" />
          {ticks(t0, t1).map((t) => x(t.t) >= LEFT && (
            <g key={t.t}>
              <line x1={x(t.t)} x2={x(t.t)} y1={TOP - 6} y2={height} className={t.major ? 'stroke-slate-300 dark:stroke-slate-700' : 'stroke-slate-100 dark:stroke-slate-800/70'} />
              <text x={x(t.t) + 3} y={TOP - 10} className="fill-slate-500" style={{ fontSize: 10.5, fontWeight: t.major ? 600 : 400 }}>{t.label}</text>
            </g>
          ))}
          {x(today) > LEFT && (
            <g>
              <line x1={x(today)} x2={x(today)} y1={TOP - 6} y2={height} stroke="#6366f1" strokeWidth={1.5} strokeDasharray="4 3" />
              <text x={x(today)} y={11} textAnchor="middle" fill="#6366f1" style={{ fontSize: 10.5, fontWeight: 700 }}>Hôm nay</text>
            </g>
          )}
          {lanes.map((lane, i) => tl.events.filter((e) => e.lane === lane).map((e) => {
            const cx = x(when(e));
            if (cx < LEFT - 4 || cx > width) return null;
            const cy = TOP + i * LANE + 16 + (placed.get(e.id) ?? 0) * 11;
            const future = when(e) > today + DAY / 2;
            const active = shown?.id === e.id;
            return (
              <g key={e.id} className="cursor-pointer" onPointerEnter={() => setHover(e)} onPointerLeave={() => setHover(null)}
                onPointerDown={(ev) => ev.stopPropagation()} onClick={() => setPinned(pinned?.id === e.id ? null : e)}>
                {active && <circle cx={cx} cy={cy} r={10} fill={fill[e.tone]} opacity={0.2} />}
                <circle cx={cx} cy={cy} r={active ? 6.5 : 5} fill={future ? 'white' : fill[e.tone]} stroke={fill[e.tone]} strokeWidth={future ? 2 : 1.2} />
              </g>
            );
          }))}
        </svg>
        {shown && (
          <div className="absolute right-3 top-3 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-overlay p-3 text-sm animate-fade-in" data-testid="timeline-detail">
            <p className="text-xs text-slate-500">{shown.at ? formatDateTime(shown.at) : formatDate(shown.day)} · {shown.lane}</p>
            <p className="font-semibold text-slate-900 dark:text-white mt-0.5">{shown.title}</p>
            {shown.detail && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{shown.detail}</p>}
            {shown.by && <p className="text-xs text-slate-500 mt-1">Bởi {shown.by}</p>}
            {shown.dossierId && (
              <button type="button" className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                onClick={() => navigate(`/dossiers/${shown.dossierId}${shown.documentId ? `?doc=${shown.documentId}` : ''}`)}>
                Mở {shown.documentId ? 'tài liệu' : `hồ sơ ${shown.dossierCode ?? ''}`} →
              </button>
            )}
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">Chấm đặc: đã xảy ra. Chấm rỗng: sắp tới (hết hạn, hạn trả hồ sơ giấy). Màu đỏ và cam là việc cần chú ý.</p>
    </div>
  );
}
