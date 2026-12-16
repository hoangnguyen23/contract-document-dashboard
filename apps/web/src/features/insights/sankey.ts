import type { Flow } from '@/types/insights';

export interface SankeyNode { id: string; label: string; layer: number; value: number; avgDays: number | null; x: number; y: number; h: number }
export interface SankeyLink { source: string; target: string; value: number; sy: number; ty: number; w: number }

/** Places the flow's nodes in columns (height ∝ dossiers) and gives every link its band on both ends. */
export function layoutSankey(flow: Flow, width: number, height: number, nodeWidth = 14, gap = 14): { nodes: SankeyNode[]; links: SankeyLink[] } {
  const layers = Math.max(1, ...flow.nodes.map((n) => n.layer + 1));
  const perLayer = Array.from({ length: layers }, (_, l) => flow.nodes.filter((n) => n.layer === l));
  const totals = perLayer.map((ns) => ns.reduce((s, n) => s + n.value, 0));
  const busiest = Math.max(...perLayer.map((ns, l) => totals[l] / Math.max(1, height - gap * (ns.length - 1))));
  const scale = busiest > 0 ? 1 / busiest : 0;
  const nodes: SankeyNode[] = [];
  perLayer.forEach((ns, l) => {
    const used = totals[l] * scale + gap * (ns.length - 1);
    let y = (height - used) / 2;
    const x = layers === 1 ? 0 : (l / (layers - 1)) * (width - nodeWidth);
    for (const n of ns) {
      const h = Math.max(2, n.value * scale);
      nodes.push({ ...n, x, y, h });
      y += h + gap;
    }
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, number>(), inn = new Map<string, number>();
  const links = [...flow.links]
    .filter((l) => byId.has(l.source) && byId.has(l.target))
    .sort((a, b) => byId.get(a.target)!.y - byId.get(b.target)!.y)
    .map((l) => {
      const w = l.value * scale;
      const s = byId.get(l.source)!;
      const sy = s.y + (out.get(s.id) ?? 0) + w / 2;
      out.set(s.id, (out.get(s.id) ?? 0) + w);
      return { ...l, w, sy, ty: 0 };
    });
  [...links].sort((a, b) => byId.get(a.source)!.y - byId.get(b.source)!.y).forEach((l) => {
    const t = byId.get(l.target)!;
    l.ty = t.y + (inn.get(t.id) ?? 0) + l.w / 2;
    inn.set(t.id, (inn.get(t.id) ?? 0) + l.w);
  });
  return { nodes, links };
}
