import { describe, expect, it } from 'vitest';
import { layoutSankey } from './sankey';

describe('sankey layout', () => {
  const flow = {
    dossiers: 10, reopened: 1,
    nodes: [
      { id: 'type:a', label: 'A', layer: 0, value: 6, avgDays: null },
      { id: 'type:b', label: 'B', layer: 0, value: 4, avgDays: null },
      { id: 'review:clean', label: 'Sạch', layer: 1, value: 10, avgDays: 3 },
      { id: 'status:x', label: 'X', layer: 2, value: 10, avgDays: 5 },
    ],
    links: [
      { source: 'type:a', target: 'review:clean', value: 6 },
      { source: 'type:b', target: 'review:clean', value: 4 },
      { source: 'review:clean', target: 'status:x', value: 10 },
    ],
  };

  it('keeps node heights proportional and inside the box', () => {
    const { nodes } = layoutSankey(flow, 600, 300);
    const a = nodes.find((n) => n.id === 'type:a')!, b = nodes.find((n) => n.id === 'type:b')!;
    expect(a.h / b.h).toBeCloseTo(1.5, 5);
    for (const n of nodes) { expect(n.y).toBeGreaterThanOrEqual(-0.001); expect(n.y + n.h).toBeLessThanOrEqual(300.001); }
    expect(nodes.find((n) => n.id === 'status:x')!.x).toBeCloseTo(586);
  });

  it('stacks the bands of links entering one node without overlap', () => {
    const { links, nodes } = layoutSankey(flow, 600, 300);
    const clean = nodes.find((n) => n.id === 'review:clean')!;
    const [first, second] = links.filter((l) => l.target === 'review:clean').sort((p, q) => p.ty - q.ty);
    expect(first.ty - first.w / 2).toBeCloseTo(clean.y);
    expect(second.ty - second.w / 2).toBeCloseTo(first.ty + first.w / 2);
  });
});
