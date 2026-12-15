import { describe, expect, it } from 'vitest';
import { issuesFor, measure } from './imageQuality';

/** A white page with black "text" strokes, optionally box-blurred and darkened. */
function page(blur: number, light = 1) {
  const w = 200, h = 200;
  let g = new Float32Array(w * h).fill(240);
  for (let y = 20; y < 180; y += 12) for (let x = 20; x < 180; x++) if ((x >> 2) % 3) { g[y * w + x] = 20; g[(y + 1) * w + x] = 20; }
  for (let pass = 0; pass < blur; pass++) {
    const next = new Float32Array(g);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += g[(y + dy) * w + x + dx];
      next[y * w + x] = s / 9;
    }
    g = next;
  }
  return { grey: g.map((v) => v * light), w, h };
}

describe('image quality', () => {
  it('tells a sharp page from a blurred one', () => {
    const sharp = page(0), soft = page(4);
    expect(measure(sharp.grey, sharp.w, sharp.h).sharpness).toBeGreaterThan(200);
    expect(measure(soft.grey, soft.w, soft.h).sharpness).toBeLessThan(60);
  });

  it('does not call a blank page blurry', () => {
    const blank = { grey: new Float32Array(200 * 200).fill(235), w: 200, h: 200 };
    expect(issuesFor({ width: 2480, height: 3508 }, measure(blank.grey, blank.w, blank.h))).toEqual([]);
  });

  it('reports small, dark and blurry pictures and nothing for a good one', () => {
    const big = { width: 2480, height: 3508 };
    const good = page(0);
    expect(issuesFor(big, measure(good.grey, good.w, good.h))).toEqual([]);
    const dark = page(0, 0.3);
    expect(issuesFor(big, measure(dark.grey, dark.w, dark.h)).map((i) => i.code)).toEqual(['DARK']);
    const soft = page(4);
    expect(issuesFor({ width: 640, height: 480 }, measure(soft.grey, soft.w, soft.h)).map((i) => i.code)).toEqual(['LOW_RESOLUTION', 'BLURRY']);
  });
});
