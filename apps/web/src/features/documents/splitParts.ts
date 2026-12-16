/** Page numbers (1-based, in the cleaned file) where a new paper starts, page 1 always included. */
export function partsFromCuts(cuts: Set<number>, pages: number): { fromPage: number; toPage: number }[] {
  const starts = [1, ...[...cuts].filter((p) => p > 1 && p <= pages).sort((a, b) => a - b)];
  return starts.map((from, i) => ({ fromPage: from, toPage: (starts[i + 1] ?? pages + 1) - 1 }));
}
