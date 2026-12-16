/** A small force-directed layout: nodes push apart, links pull together, everything drifts to the centre. */
export interface SimNode { id: string; x: number; y: number; vx: number; vy: number; r: number; fixed?: boolean }
export interface SimLink { source: string; target: string; length: number; strength: number }

/** Deterministic start positions (a sunflower spiral), so the same graph always opens the same way. */
export function seed<T extends { id: string }>(items: T[], radius: (item: T) => number): (T & SimNode)[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return items.map((item, i) => {
    const d = 18 * Math.sqrt(i + 0.5);
    return { ...item, x: Math.cos(i * golden) * d, y: Math.sin(i * golden) * d, vx: 0, vy: 0, r: radius(item) };
  });
}

/** Moves the nodes one step; `alpha` (1 → 0) is the temperature that slowly cools the layout. Returns the total movement. */
export function tick(nodes: SimNode[], links: SimLink[], alpha: number): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const n = nodes.length;
  // Repulsion (every pair; graphs here stay below a few hundred nodes).
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < n; j++) {
      const b = nodes[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) { dx = (i - j) * 0.1 || 0.1; dy = 0.1; d2 = dx * dx + dy * dy; }
      const d = Math.sqrt(d2);
      const min = a.r + b.r + 24;
      const push = (6000 * alpha) / d2 + (d < min ? (min - d) * 0.5 : 0);
      const fx = (dx / d) * push, fy = (dy / d) * push;
      a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
    }
  }
  // Springs.
  for (const l of links) {
    const a = byId.get(l.source), b = byId.get(l.target);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const f = ((d - l.length) / d) * l.strength * alpha;
    a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
  }
  let moved = 0;
  for (const node of nodes) {
    node.vx -= node.x * 0.004 * alpha;
    node.vy -= node.y * 0.004 * alpha;
    if (node.fixed) { node.vx = 0; node.vy = 0; continue; }
    node.vx *= 0.6; node.vy *= 0.6;
    node.x += node.vx; node.y += node.vy;
    moved += Math.abs(node.vx) + Math.abs(node.vy);
  }
  return moved;
}

/** Ids of the node and everything directly linked to it. */
export function neighbours(id: string, links: { source: string; target: string }[]): Set<string> {
  const set = new Set([id]);
  for (const l of links) {
    if (l.source === id) set.add(l.target);
    if (l.target === id) set.add(l.source);
  }
  return set;
}
