/** What may make a photographed or scanned page hard to read, for a warning before upload. Never blocks anything. */
export interface QualityIssue {
  code: 'LOW_RESOLUTION' | 'DARK' | 'BLURRY';
  message: string;
}

/** Below this many pixels on the short side an A4 page has less than about 100 dpi, too little for reliable OCR. */
export const MIN_SHORT_SIDE = 850;
/** Mean brightness (0–255) under which a page looks too dark. */
export const MIN_BRIGHTNESS = 85;
/**
 * Edge strength (0–1020) that the strongest 0.5% of edges must reach: the 99.5th percentile of the absolute Laplacian on a
 * 1000 px square at full resolution. Ink on paper in focus gives sharp steps; out of focus or shaken, the same strokes fade into slopes.
 * A percentile rather than the usual variance, so a mostly blank page with a few lines is not taken for a blurred one.
 */
export const MIN_SHARPNESS = 60;

/** Mean brightness, edge strength (see MIN_SHARPNESS) and whether there is any writing at all to judge focus by. */
export function measure(grey: ArrayLike<number>, width: number, height: number) {
  let sum = 0;
  for (let i = 0; i < grey.length; i++) sum += grey[i];
  const brightness = sum / Math.max(1, grey.length);
  const histogram = new Uint32Array(1021);
  let n = 0, squares = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = Math.abs(grey[i - 1] + grey[i + 1] + grey[i - width] + grey[i + width] - 4 * grey[i]);
      histogram[Math.min(1020, Math.round(lap))]++;
      n++;
      squares += (grey[i] - brightness) ** 2;
    }
  }
  let seen = 0, sharpness = 0;
  for (let v = 1020; v >= 0; v--) { seen += histogram[v]; if (seen >= n * 0.005) { sharpness = v; break; } }
  // Plain paper (or a margin) varies by a few levels; any writing, even out of focus, by much more.
  return { brightness, sharpness, hasInk: Math.sqrt(squares / Math.max(1, n)) >= 10 };
}

export function issuesFor(size: { width: number; height: number }, m: { brightness: number; sharpness: number; hasInk: boolean }): QualityIssue[] {
  const out: QualityIssue[] = [];
  if (Math.min(size.width, size.height) < MIN_SHORT_SIDE)
    out.push({ code: 'LOW_RESOLUTION', message: `Ảnh nhỏ (${size.width}×${size.height} điểm ảnh), chữ có thể không đọc được. Nên chụp gần hơn hoặc scan từ 150 dpi.` });
  if (m.brightness < MIN_BRIGHTNESS) out.push({ code: 'DARK', message: 'Ảnh tối, nên chụp ở nơi đủ sáng.' });
  if (m.hasInk && m.sharpness < MIN_SHARPNESS) out.push({ code: 'BLURRY', message: 'Ảnh có vẻ bị mờ hoặc rung, nên chụp lại khi máy đã lấy nét.' });
  return out;
}

/** Greyscale pixels of a region of the image, drawn at the given size. */
function greyOf(bitmap: ImageBitmap, sx: number, sy: number, sw: number, sh: number, w: number, h: number) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const grey = new Float32Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return grey;
}

/**
 * Checks a photo in the browser in a few milliseconds, even for 12 megapixels: brightness on a 600 px copy, and focus on
 * a 1000 px square from the middle of the page at full resolution, which is what OCR and the reader will see.
 */
export async function checkImage(file: Blob): Promise<QualityIssue[]> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const size = { width: bitmap.width, height: bitmap.height };
    const scale = Math.min(1, 600 / Math.max(size.width, size.height));
    const [w, h] = [Math.max(3, Math.round(size.width * scale)), Math.max(3, Math.round(size.height * scale))];
    const overall = measure(greyOf(bitmap, 0, 0, size.width, size.height, w, h), w, h);
    const cw = Math.max(3, Math.min(1000, size.width)), ch = Math.max(3, Math.min(1000, size.height));
    const cx = Math.floor((size.width - cw) / 2), cy = Math.floor((size.height - ch) / 2);
    const middle = measure(greyOf(bitmap, cx, cy, cw, ch, cw, ch), cw, ch);
    return issuesFor(size, { brightness: overall.brightness, sharpness: middle.sharpness, hasInk: middle.hasInk });
  } finally {
    bitmap.close();
  }
}
