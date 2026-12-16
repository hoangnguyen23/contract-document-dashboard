import { describe, expect, it } from 'vitest';
import { neighbours, seed, tick } from './force';

describe('force layout', () => {
  it('pulls linked nodes closer than unlinked ones and settles', () => {
    const nodes = seed([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], () => 8);
    const links = [{ source: 'a', target: 'b', length: 40, strength: 0.08 }];
    let moved = Infinity;
    for (let i = 0, alpha = 1; i < 400; i++, alpha *= 0.99) moved = tick(nodes, links, Math.max(alpha, 0.02));
    const dist = (p: string, q: string) => {
      const a = nodes.find((n) => n.id === p)!, b = nodes.find((n) => n.id === q)!;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    expect(dist('a', 'b')).toBeLessThan(dist('c', 'd'));
    expect(dist('a', 'b')).toBeGreaterThan(16);
    expect(moved).toBeLessThan(1);
  });

  it('keeps a pinned node in place', () => {
    const nodes = seed([{ id: 'a' }, { id: 'b' }], () => 8);
    nodes[0].fixed = true;
    const { x, y } = nodes[0];
    for (let i = 0; i < 50; i++) tick(nodes, [], 1);
    expect([nodes[0].x, nodes[0].y]).toEqual([x, y]);
  });

  it('finds direct neighbours only', () => {
    expect([...neighbours('b', [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }, { source: 'c', target: 'd' }])].sort()).toEqual(['a', 'b', 'c']);
  });
});
