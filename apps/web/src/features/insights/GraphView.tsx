import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Building2, FileText, FolderOpen, Maximize2, Minus, Plus, Search, User, X } from 'lucide-react';
import { LoadError, LoadingRows } from '@/components/ui/Page';
import { insightApi } from '@/lib/insightApi';
import { fold } from '@/lib/text';
import type { GraphEdge, GraphKind, GraphNode } from '@/types/insights';
import { neighbours, seed, tick, type SimLink, type SimNode } from './force';

type Placed = GraphNode & SimNode;

const style: Record<GraphKind, { fill: string; label: string; icon: ReactNode }> = {
  CUSTOMER: { fill: '#4f46e5', label: 'Khách hàng', icon: <Building2 className="w-3.5 h-3.5" /> },
  PERSON: { fill: '#d97706', label: 'Cá nhân (đại diện, ủy quyền, ký)', icon: <User className="w-3.5 h-3.5" /> },
  DOSSIER: { fill: '#0284c7', label: 'Hồ sơ', icon: <FolderOpen className="w-3.5 h-3.5" /> },
  DOCUMENT: { fill: '#64748b', label: 'Tài liệu', icon: <FileText className="w-3.5 h-3.5" /> },
};

const edgeLabels: Record<string, string> = {
  OWNS: 'có hồ sơ', CONTAINS: 'chứa', LINKS: 'dùng chung', REPRESENTS: 'đại diện theo pháp luật', FORMER_REPRESENTATIVE: 'từng là người đại diện',
  ACTS_FOR: 'ủy quyền cho', GRANTEE: 'được ủy quyền', SIGNS: 'ký', RECORDS: 'ghi nhận', MENTIONS: 'được nhắc trong', IDENTIFIES: 'giấy tờ tùy thân', CONFLICT: 'mâu thuẫn',
};

function radius(n: GraphNode) {
  if (n.kind === 'CUSTOMER') return n.focus ? 20 : 16;
  if (n.kind === 'PERSON') return n.sub ? 13 : 10;
  if (n.kind === 'DOSSIER') return 10;
  return 6;
}

function linkFor(n: GraphNode): string | null {
  if (n.kind === 'CUSTOMER' && n.refId) return `/customers/${n.refId}`;
  if (n.kind === 'DOSSIER' && n.refId) return `/dossiers/${n.refId}`;
  if (n.kind === 'DOCUMENT' && n.dossierId) return `/dossiers/${n.dossierId}?doc=${n.refId}`;
  return null;
}

/**
 * The relationship network: customers, the people who represent or sign for them, their dossiers and papers.
 * A person linked to several companies, or papers that contradict each other, stand out at a glance.
 */
export function GraphView({ customerId, height = 'h-[72vh]' }: { customerId?: string; height?: string }) {
  const graph = useQuery({ queryKey: ['graph', customerId ?? 'all'], queryFn: () => insightApi.graph(customerId) });
  const [showDocs, setShowDocs] = useState(!!customerId);
  const [onlyShared, setOnlyShared] = useState(false);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [, setFrame] = useState(0);
  const svg = useRef<SVGSVGElement>(null);
  const sim = useRef<{ nodes: Placed[]; links: SimLink[]; alpha: number }>({ nodes: [], links: [], alpha: 1 });
  const drag = useRef<{ id: string | null; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);

  const { nodes, edges } = useMemo(() => {
    const data = graph.data;
    if (!data) return { nodes: [] as GraphNode[], edges: [] as GraphEdge[] };
    let keep = data.nodes.filter((n) => showDocs || n.kind !== 'DOCUMENT');
    if (onlyShared) {
      const shared = new Set(keep.filter((n) => n.kind === 'PERSON' && n.sub).map((n) => n.id));
      const near = new Set<string>(shared);
      for (const e of data.edges) { if (shared.has(e.source)) near.add(e.target); if (shared.has(e.target)) near.add(e.source); }
      // Keep the customers the shared people act for, via their dossiers or papers.
      const owners = new Set<string>();
      for (const e of data.edges) if (e.kind === 'OWNS' && near.has(e.target)) owners.add(e.source);
      for (const id of owners) near.add(id);
      keep = data.nodes.filter((n) => near.has(n.id) && (showDocs || n.kind !== 'DOCUMENT'));
    }
    const ids = new Set(keep.map((n) => n.id));
    return { nodes: keep, edges: data.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
  }, [graph.data, showDocs, onlyShared]);

  // (Re)start the layout whenever the visible set changes, keeping positions of nodes already placed.
  useEffect(() => {
    const before = new Map(sim.current.nodes.map((n) => [n.id, n]));
    const placed = seed(nodes, radius).map((n) => {
      const old = before.get(n.id);
      return old ? { ...n, x: old.x, y: old.y, fixed: old.fixed } : n;
    });
    const links: SimLink[] = edges.filter((e) => e.kind !== 'CONFLICT').map((e) => ({
      source: e.source, target: e.target,
      length: e.kind === 'CONTAINS' ? 55 : e.kind === 'OWNS' ? 120 : e.kind === 'LINKS' ? 140 : 130,
      strength: e.kind === 'CONTAINS' ? 0.12 : 0.06,
    }));
    sim.current = { nodes: placed, links, alpha: 1 };
    let raf = 0;
    const step = () => {
      const s = sim.current;
      for (let i = 0; i < 3; i++) tick(s.nodes, s.links, s.alpha);
      s.alpha = Math.max(0.015, s.alpha * 0.975);
      setFrame((f) => f + 1);
      if (s.alpha > 0.02 || drag.current?.id) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [nodes, edges]);

  const reheat = () => {
    if (sim.current.alpha > 0.05) return;
    sim.current.alpha = 0.35;
    const step = () => {
      const s = sim.current;
      for (let i = 0; i < 2; i++) tick(s.nodes, s.links, s.alpha);
      s.alpha *= 0.96;
      setFrame((f) => f + 1);
      if (s.alpha > 0.02 || drag.current?.id) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  const focus = hover ?? selected;
  const near = useMemo(() => (focus ? neighbours(focus, edges) : null), [focus, edges]);
  const byId = new Map(sim.current.nodes.map((n) => [n.id, n]));
  const match = q.trim() ? fold(q.trim()) : '';
  const chosen = selected ? byId.get(selected) ?? null : null;

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - r.width / 2 - view.x) / view.k, y: (e.clientY - r.top - r.height / 2 - view.y) / view.k };
  };
  const zoom = (factor: number) => setView((v) => ({ ...v, k: Math.min(4, Math.max(0.25, v.k * factor)) }));
  const fit = () => {
    const all = sim.current.nodes;
    if (!all.length || !svg.current) return;
    const xs = all.map((n) => n.x), ys = all.map((n) => n.y);
    const w = Math.max(...xs) - Math.min(...xs) + 80, h = Math.max(...ys) - Math.min(...ys) + 80;
    const r = svg.current.getBoundingClientRect();
    const k = Math.min(1.15, Math.max(0.25, Math.min(r.width / w, r.height / h)));
    setView({ k, x: -((Math.max(...xs) + Math.min(...xs)) / 2) * k, y: -((Math.max(...ys) + Math.min(...ys)) / 2) * k });
  };
  useEffect(() => { const t = window.setTimeout(fit, 1600); return () => window.clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [nodes.length]);

  // Searching jumps to the first match.
  useEffect(() => {
    if (!match) return;
    const hit = sim.current.nodes.find((n) => fold(n.label).includes(match));
    if (hit) { setSelected(hit.id); setView((v) => ({ ...v, x: -hit.x * v.k, y: -hit.y * v.k })); }
  }, [match]);

  if (graph.isLoading) return <LoadingRows />;
  if (graph.isError) return <LoadError error={graph.error} onRetry={() => void graph.refetch()} />;
  const s = graph.data!.summary;
  const chosenEdges = chosen ? edges.filter((e) => e.source === chosen.id || e.target === chosen.id) : [];

  return (
    <div className="space-y-3" data-testid="graph">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên người, công ty, mã hồ sơ" aria-label="Tìm trong sơ đồ"
            className="h-9 w-64 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
        <label className="inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"><input type="checkbox" checked={showDocs} onChange={(e) => setShowDocs(e.target.checked)} /> Hiện tài liệu</label>
        {!customerId && <label className="inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"><input type="checkbox" checked={onlyShared} onChange={(e) => setOnlyShared(e.target.checked)} /> Chỉ người liên quan nhiều công ty</label>}
        <span className="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
          <span><b className="text-slate-800 dark:text-slate-100">{s.customers}</b> khách hàng</span>
          <span><b className="text-slate-800 dark:text-slate-100">{s.persons}</b> cá nhân</span>
          <span className={s.sharedPersons ? 'text-amber-700 dark:text-amber-300' : ''}><b>{s.sharedPersons}</b> người liên quan nhiều công ty</span>
          <span><b className="text-slate-800 dark:text-slate-100">{s.dossiers}</b> hồ sơ</span>
          <span className={s.conflicts ? 'text-rose-600' : ''}><b>{s.conflicts}</b> mâu thuẫn</span>
        </span>
      </div>

      <div className={`relative overflow-hidden dark:[--graph-halo:#020617] rounded-xl border border-slate-200 dark:border-slate-800 bg-[radial-gradient(circle_at_1px_1px,rgb(148_163_184/0.25)_1px,transparent_0)] [background-size:22px_22px] bg-white dark:bg-slate-950 ${height}`}>
        <svg ref={svg} className="w-full h-full touch-none select-none" role="img" aria-label="Sơ đồ quan hệ khách hàng"
          onWheel={(e) => { zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12); }}
          onPointerDown={(e) => { drag.current = { id: null, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false }; (e.target as Element).setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3) d.moved = true;
            if (d.id) {
              const n = byId.get(d.id);
              if (n) { const p = toWorld(e); n.x = p.x; n.y = p.y; n.fixed = true; setFrame((f) => f + 1); }
            } else setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
          }}
          onPointerUp={() => {
            const d = drag.current;
            drag.current = null;
            if (d && !d.moved) setSelected(d.id);
            if (d?.id && d.moved) reheat();
          }}>
          <g transform={`translate(${(svg.current?.clientWidth ?? 0) / 2 + view.x} ${(svg.current?.clientHeight ?? 0) / 2 + view.y}) scale(${view.k})`}>
            {edges.map((e, i) => {
              const a = byId.get(e.source), b = byId.get(e.target);
              if (!a || !b) return null;
              const lit = near ? near.has(e.source) && near.has(e.target) && (e.source === focus || e.target === focus) : true;
              const red = e.conflict || e.kind === 'CONFLICT';
              return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={red ? 2.2 : e.kind === 'REPRESENTS' || e.kind === 'ACTS_FOR' ? 1.8 : 1}
                stroke={red ? '#e11d48' : e.kind === 'FORMER_REPRESENTATIVE' ? '#94a3b8' : e.kind.startsWith('REP') || e.kind === 'ACTS_FOR' || e.kind === 'GRANTEE' || e.kind === 'SIGNS' ? '#d97706' : '#94a3b8'}
                strokeDasharray={red || e.kind === 'FORMER_REPRESENTATIVE' || e.kind === 'LINKS' ? '5 4' : undefined}
                opacity={lit ? (near ? 0.95 : 0.55) : 0.08} />;
            })}
            {sim.current.nodes.map((n) => {
              const dim = near ? !near.has(n.id) : match ? !fold(n.label).includes(match) : false;
              const conflict = n.conflict;
              return (
                <g key={n.id} transform={`translate(${n.x} ${n.y})`} opacity={dim ? 0.15 : 1} className="cursor-pointer" data-node={n.kind}
                  onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)}
                  onPointerDown={(e) => { e.stopPropagation(); drag.current = { id: n.id, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false }; (svg.current as Element).setPointerCapture(e.pointerId); }}>
                  {(n.focus || selected === n.id) && <circle r={n.r + 6} fill="none" stroke="#6366f1" strokeWidth={2} opacity={0.6} />}
                  {n.kind === 'DOSSIER'
                    ? <rect x={-n.r} y={-n.r} width={n.r * 2} height={n.r * 2} rx={3} fill={style[n.kind].fill} stroke={conflict ? '#e11d48' : '#fff'} strokeWidth={conflict ? 3 : 1.5} />
                    : <circle r={n.r} fill={n.kind === 'PERSON' && n.sub ? '#f59e0b' : style[n.kind].fill} stroke={conflict ? '#e11d48' : '#fff'} strokeWidth={conflict ? 3 : 1.5} />}
                  {n.kind === 'PERSON' && n.sub && <circle r={n.r + 3.5} fill="none" stroke="#f59e0b" strokeWidth={1.2} strokeDasharray="2 2" />}
                  {(n.kind !== 'DOCUMENT' || view.k > 1.3 || near?.has(n.id)) && (
                    <text y={n.r + 12} textAnchor="middle" pointerEvents="none" className="fill-slate-700 dark:fill-slate-200" style={{ fontSize: n.kind === 'CUSTOMER' ? 12 : 10.5, fontWeight: n.kind === 'CUSTOMER' ? 600 : 400, paintOrder: 'stroke' }}
                      stroke="var(--graph-halo, white)" strokeWidth={3} strokeLinejoin="round">
                      {n.label.length > 28 ? n.label.slice(0, 26) + '…' : n.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        <div className="absolute left-3 bottom-3 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs space-y-1 shadow-sm">
          {(Object.keys(style) as GraphKind[]).map((k) => (
            <p key={k} className="flex items-center gap-2"><span className={`w-3 h-3 ${k === 'DOSSIER' ? 'rounded-sm' : 'rounded-full'}`} style={{ background: style[k].fill }} />{style[k].label}</p>
          ))}
          <p className="flex items-center gap-2"><span className="w-3 h-3 rounded-full border border-dashed border-amber-500 bg-amber-400" />Người liên quan nhiều công ty</p>
          <p className="flex items-center gap-2"><span className="w-4 border-t-2 border-dashed border-rose-600" />Giấy tờ mâu thuẫn</p>
        </div>
        <div className="absolute right-3 top-3 flex flex-col gap-1">
          {[{ l: 'Phóng to', i: <Plus className="w-4 h-4" />, f: () => zoom(1.25) }, { l: 'Thu nhỏ', i: <Minus className="w-4 h-4" />, f: () => zoom(0.8) }, { l: 'Vừa khung', i: <Maximize2 className="w-4 h-4" />, f: fit }].map((b) => (
            <button key={b.l} type="button" aria-label={b.l} title={b.l} onClick={b.f}
              className="grid place-items-center w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800">{b.i}</button>
          ))}
        </div>

        {chosen && (
          <aside className="absolute right-14 top-3 w-80 max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-overlay p-4 space-y-3 animate-fade-in" data-testid="graph-panel">
            <div className="flex items-start gap-2">
              <span className="grid place-items-center w-8 h-8 rounded-lg text-white shrink-0" style={{ background: style[chosen.kind].fill }}>{style[chosen.kind].icon}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900 dark:text-white break-words">{chosen.label}</p>
                <p className="text-xs text-slate-500">{style[chosen.kind].label.split(' (')[0]}{chosen.sub ? ` · ${chosen.sub}` : ''}{chosen.branchCode ? ` · ${chosen.branchCode}` : ''}</p>
              </div>
              <button type="button" aria-label="Đóng" onClick={() => setSelected(null)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4" /></button>
            </div>
            {chosen.findings.length > 0 && (
              <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                <p className="font-semibold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Đối chiếu chéo phát hiện</p>
                {chosen.findings.map((f) => <p key={f}>• {f}</p>)}
              </div>
            )}
            <ul className="space-y-1 text-xs">
              {chosenEdges.map((e, i) => {
                const other = byId.get(e.source === chosen.id ? e.target : e.source);
                if (!other) return null;
                return (
                  <li key={i}>
                    <button type="button" onClick={() => setSelected(other.id)} className="w-full text-left flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                      <span className={`w-2 h-2 shrink-0 ${other.kind === 'DOSSIER' ? 'rounded-sm' : 'rounded-full'}`} style={{ background: style[other.kind].fill }} />
                      <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-100">{other.label}</span>
                      <span className={`shrink-0 ${e.conflict || e.kind === 'CONFLICT' ? 'text-rose-600' : 'text-slate-500'}`}>{e.label ?? edgeLabels[e.kind] ?? e.kind}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {linkFor(chosen) && <Link to={linkFor(chosen)!} className="inline-flex text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:underline">Mở {style[chosen.kind].label.split(' (')[0].toLowerCase()} →</Link>}
          </aside>
        )}
      </div>
      <p className="text-xs text-slate-500">Kéo nền để di chuyển, cuộn để phóng to, kéo một nút để ghim, bấm vào nút để xem các mối liên hệ. Sơ đồ dựng từ thông tin đã xác nhận trên giấy tờ và chữ máy đọc được.</p>
    </div>
  );
}
