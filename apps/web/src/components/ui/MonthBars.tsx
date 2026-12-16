import { useState } from 'react';
import type { MonthCount } from '@/types/archive';

const W = 360, H = 170, PAD = { top: 14, right: 4, bottom: 28, left: 28 };

/** "T3" for March, with the year under January and under the first month shown. */
export function monthLabel(month: string, first: boolean) {
  const [y, m] = month.split('-').map(Number);
  return { short: `T${m}`, year: m === 1 || first ? String(y) : '' };
}

/** Round numbers for the y axis: at most 4 gridlines, on 1/2/5 steps. */
export function ticks(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(Math.round(v));
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + Math.round(step));
  return out.filter((v, i, a) => a.indexOf(v) === i);
}

/**
 * A single-series monthly bar chart: thin bars with rounded tops on a recessive grid, a hover tooltip, and a visually
 * hidden table with the same numbers for screen readers.
 */
export function MonthBars({ data, unit, label, highlightLast = false }: { data: MonthCount[]; unit: string; label: string; highlightLast?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const axis = ticks(Math.max(1, ...data.map((d) => d.count)));
  const top = axis[axis.length - 1] || 1;
  const plotW = W - PAD.left - PAD.right, plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(1, data.length);
  const barW = Math.min(28, slot * 0.6);
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const active = hover == null ? null : data[hover];

  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {axis.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} className="stroke-slate-200/80 dark:stroke-slate-800" strokeWidth={1} strokeDasharray="3 3" />
            <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-slate-400 text-[10px] tabular-nums">{v}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.left + slot * i + (slot - barW) / 2;
          const h = Math.max(0, y(0) - y(d.count));
          const r = Math.min(4, barW / 2, h);
          const { short, year } = monthLabel(d.month, i === 0);
          const strong = hover === i || (hover == null && highlightLast && i === data.length - 1);
          return (
            <g key={d.month} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0}
              aria-label={`${short}/${d.month.slice(0, 4)}: ${d.count} ${unit}`} className="outline-none">
              {/* Hit area wider and taller than the bar. */}
              <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} fill="transparent" />
              {h > 0 && (
                <path d={`M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + barW - r} Q${x + barW},${y(0) - h} ${x + barW},${y(0) - h + r} V${y(0)} Z`}
                  className={'transition-colors ' + (strong ? 'fill-indigo-600 dark:fill-indigo-400' : 'fill-indigo-300 dark:fill-indigo-500/60')} />
              )}
              <text x={x + barW / 2} y={H - PAD.bottom + 13} textAnchor="middle" className="fill-slate-500 text-[10px]">{short}</text>
              {year && <text x={x + barW / 2} y={H - PAD.bottom + 25} textAnchor="middle" className="fill-slate-400 text-[9px]">{year}</text>}
            </g>
          );
        })}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="stroke-slate-300 dark:stroke-slate-700" strokeWidth={1} />
      </svg>
      {active && hover != null && (
        <div role="status" className={'pointer-events-none absolute -translate-y-full ' + (hover > data.length * 0.7 ? '-translate-x-full' : hover < data.length * 0.3 ? '' : '-translate-x-1/2') + ' rounded-lg bg-slate-900 dark:bg-slate-700 px-2.5 py-1.5 text-xs text-white shadow-lg whitespace-nowrap'}
          style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%`, top: `${(y(active.count) / H) * 100}%` }}>
          Tháng {Number(active.month.slice(5, 7))}/{active.month.slice(0, 4)}: <b className="tabular-nums">{active.count.toLocaleString('vi-VN')}</b> {unit}
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead><tr><th>Tháng</th><th>{unit}</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.month}><td>{d.month.slice(5, 7)}/{d.month.slice(0, 4)}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
