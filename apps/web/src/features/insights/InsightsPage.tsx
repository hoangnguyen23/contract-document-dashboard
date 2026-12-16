import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { EmptyState, LoadError, LoadingRows, PageHeader } from '@/components/ui/Page';
import { insightApi } from '@/lib/insightApi';
import { formatDate } from '@/lib/format';
import type { ExpiryCalendar, Flow } from '@/types/insights';
import { layoutSankey } from './sankey';

const nodeColor = (id: string) =>
  id.startsWith('review:rejected') ? '#e11d48' : id.startsWith('review:') ? '#059669'
    : id === 'status:ARCHIVED' ? '#475569' : id === 'status:COMPLETE' ? '#059669' : id === 'status:DISPOSED' ? '#9f1239' : id.startsWith('status:') ? '#0284c7' : '#4f46e5';

function FlowChart({ flow }: { flow: Flow }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setWidth(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  // Room for the labels on each side; on a narrow screen the chart keeps its size and scrolls sideways.
  const H = 360, LEFT = 230, RIGHT = 210;
  const full = Math.max(width, LEFT + RIGHT + 300);
  const { nodes, links } = useMemo(() => layoutSankey(flow, full - LEFT - RIGHT, H), [flow, full]);
  if (flow.dossiers === 0) return <EmptyState title="Chưa có hồ sơ nghiệp vụ" />;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (
    <div ref={box} data-testid="sankey">
      <div className="overflow-x-auto">
      <svg width={full} height={H + 10} className="block">
        <g transform={`translate(${LEFT} 5)`}>
          {links.map((l, i) => {
            const s = byId.get(l.source)!, t = byId.get(l.target)!;
            const x0 = s.x + 14, x1 = t.x, mx = (x0 + x1) / 2;
            const lit = !hover || hover === l.source || hover === l.target;
            return (
              <path key={i} d={`M${x0},${l.sy} C${mx},${l.sy} ${mx},${l.ty} ${x1},${l.ty}`} fill="none" stroke={nodeColor(l.target)}
                strokeWidth={Math.max(1, l.w)} opacity={lit ? 0.35 : 0.08} className="transition-opacity">
                <title>{`${s.label} → ${t.label}: ${l.value} hồ sơ`}</title>
              </path>
            );
          })}
          {nodes.map((n) => {
            const right = n.layer === 0;
            return (
              <g key={n.id} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} className="cursor-default">
                <rect x={n.x} y={n.y} width={14} height={n.h} rx={3} fill={nodeColor(n.id)} />
                <text x={right ? n.x - 8 : n.x + 22} y={n.y + n.h / 2} dy="0.35em" textAnchor={right ? 'end' : 'start'} className="fill-slate-700 dark:fill-slate-200" style={{ fontSize: 12 }}>
                  <tspan fontWeight={600}>{n.label}</tspan>
                  <tspan className="fill-slate-500"> {n.value}{n.avgDays != null ? ` · TB ${n.avgDays.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ngày` : ''}</tspan>
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Mỗi dải là một nhóm hồ sơ: từ loại hồ sơ, qua kết quả rà soát (có tài liệu từng bị trả lại hay không), tới trạng thái hiện nay.
        {flow.reopened > 0 && ` ${flow.reopened} hồ sơ từng bị mở lại sau khi xác nhận đủ.`}
      </p>
    </div>
  );
}

function heat(count: number, max: number, past: boolean) {
  if (count === 0) return 'bg-slate-100 dark:bg-slate-800/70';
  const step = Math.min(3, Math.ceil((count / Math.max(1, max)) * 3));
  return past ? ['', 'bg-rose-200', 'bg-rose-400', 'bg-rose-600'][step] : ['', 'bg-amber-200', 'bg-amber-400', 'bg-amber-600'][step];
}

function ExpiryHeat({ cal }: { cal: ExpiryCalendar }) {
  const [day, setDay] = useState<string | null>(null);
  const counts = new Map(cal.days.map((d) => [d.date, d]));
  const start = new Date(`${cal.from}T00:00:00`);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // weeks start on Monday
  const end = new Date(`${cal.to}T00:00:00`);
  const weeks: Date[][] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 7)) weeks.push(Array.from({ length: 7 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i)));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const chosen = day ? counts.get(day) : null;
  const upcoming = cal.days.filter((d) => d.date >= cal.today).slice(0, 1)[0];
  return (
    <div className="space-y-4" data-testid="expiry-calendar">
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-[3px]">
          <div className="flex flex-col gap-[3px] pr-1 pt-4 text-[10px] text-slate-400">
            {['T2', '', 'T4', '', 'T6', '', 'CN'].map((l, i) => <span key={i} className="h-3 leading-3">{l}</span>)}
          </div>
          {weeks.map((week, w) => (
            <div key={w} className="flex flex-col gap-[3px]">
              <span className="h-3.5 text-[10px] text-slate-400 whitespace-nowrap">{week[0].getDate() <= 7 ? `T${week[0].getMonth() + 1}` : ''}</span>
              {week.map((d) => {
                const key = iso(d);
                const entry = counts.get(key);
                const out = key < cal.from || key > cal.to;
                const today = key === cal.today;
                return (
                  <button key={key} type="button" disabled={out || !entry} onClick={() => setDay(day === key ? null : key)}
                    title={`${formatDate(key)}: ${entry?.count ?? 0} giấy tờ hết hạn`}
                    className={`w-3 h-3 rounded-[3px] ${out ? 'opacity-0' : heat(entry?.count ?? 0, cal.max, key < cal.today)} ${today ? 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900' : ''} ${day === key ? 'ring-2 ring-slate-900 dark:ring-white' : ''}`} />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-[3px] bg-rose-400" />Đã hết hạn (90 ngày qua)</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-[3px] bg-amber-400" />Sắp hết hạn (12 tháng tới)</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-[3px] ring-2 ring-indigo-500" />Hôm nay</span>
        <span className="ml-auto">{cal.total} giấy tờ · đậm hơn là nhiều giấy tờ hơn trong cùng một ngày</span>
      </div>
      {(chosen ?? upcoming) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800">
          <p className="px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800">
            {chosen ? `Hết hạn ngày ${formatDate(chosen.date)}` : `Gần nhất: ngày ${formatDate(upcoming!.date)}`}
          </p>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {(chosen ?? upcoming)!.documents.map((d) => (
              <li key={d.id}>
                <Link to={`/dossiers/${d.dossierId}?doc=${d.id}`} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <span className="min-w-0 flex-1 truncate"><b className="font-medium text-slate-800 dark:text-slate-100">{d.title}</b> <span className="text-slate-500">· {d.typeName}</span></span>
                  <span className="text-xs text-slate-500 truncate">{d.customerName} · {d.dossierCode}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Where dossiers flow and when papers run out. */
export default function InsightsPage() {
  const flow = useQuery({ queryKey: ['report-flow'], queryFn: insightApi.flow });
  const cal = useQuery({ queryKey: ['expiry-calendar'], queryFn: insightApi.expiryCalendar });
  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <PageHeader title="Phân tích luồng & hạn" description="Hồ sơ đi qua các bước ra sao, chỗ nào hay bị trả lại, và giấy tờ nào sắp hết hiệu lực theo từng ngày." />
      <Card>
        <CardHeader><h2>Luồng hồ sơ</h2></CardHeader>
        <CardContent>{flow.isLoading ? <LoadingRows /> : flow.isError ? <LoadError error={flow.error} onRetry={() => void flow.refetch()} /> : <FlowChart flow={flow.data!} />}</CardContent>
      </Card>
      <Card>
        <CardHeader><h2>Lịch hết hạn giấy tờ</h2></CardHeader>
        <CardContent>{cal.isLoading ? <LoadingRows /> : cal.isError ? <LoadError error={cal.error} onRetry={() => void cal.refetch()} /> : <ExpiryHeat cal={cal.data!} />}</CardContent>
      </Card>
    </div>
  );
}
