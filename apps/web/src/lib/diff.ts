export type DiffPart = { type: 'same' | 'added' | 'removed'; text: string };

/** Splits text into words and the whitespace after them, so joining the tokens gives the text back. */
export function tokens(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

/**
 * Word-level diff (Myers' O(ND) algorithm) between two texts. Neighbouring tokens of the same kind are
 * merged. Above `limit` tokens per side the texts are compared as a whole, to keep the browser responsive.
 */
export function diffWords(before: string, after: string, limit = 20000): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length > limit || b.length > limit) {
    return before === after ? [{ type: 'same', text: before }] : [{ type: 'removed', text: before }, { type: 'added', text: after }];
  }
  const key = (t: string) => t.trimEnd();
  const n = a.length, m = b.length, max = n + m;
  const v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[max + k - 1] < v[max + k + 1]) ? v[max + k + 1] : v[max + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && key(a[x]) === key(b[y])) { x++; y++; }
      v[max + k] = x;
      if (x >= n && y >= m) { found = true; break; }
    }
  }
  // Walk the trace backwards to recover the edit script.
  const parts: DiffPart[] = [];
  const push = (type: DiffPart['type'], text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.type === type) last.text = text + last.text; else parts.push({ type, text });
  };
  let x = n, y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vd[max + k - 1] < vd[max + k + 1]) ? k + 1 : k - 1;
    const prevX = vd[max + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { push('same', b[y - 1]); x--; y--; }
    if (d > 0) {
      if (x === prevX) push('added', b[y - 1]); else push('removed', a[x - 1]);
    }
    x = prevX; y = prevY;
  }
  return parts.reverse();
}
