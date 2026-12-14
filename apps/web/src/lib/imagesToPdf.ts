/** One photographed page, already encoded as JPEG. */
export interface JpegPage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Builds a PDF with one page per JPEG, each page sized to fit A4 (portrait or landscape, following the photo) at the
 * photo's aspect ratio. JPEG data is embedded as is (DCTDecode), so nothing is re-compressed. No library needed.
 */
export function imagesToPdf(pages: JpegPage[]): Uint8Array<ArrayBuffer> {
  if (pages.length === 0) throw new Error('Cần ít nhất một trang.');
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };

  // 1 catalog, 2 page tree, then per page: page, content stream, image.
  const pageIds = pages.map((_, i) => 3 + i * 3);
  push('%PDF-1.4\n%âãÏÓ\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((page, i) => {
    const [pageId, contentId, imageId] = [pageIds[i], pageIds[i] + 1, pageIds[i] + 2];
    const landscape = page.width > page.height;
    const [boxW, boxH] = landscape ? [842, 595] : [595, 842];
    const scale = Math.min(boxW / page.width, boxH / page.height);
    const [w, h] = [page.width * scale, page.height * scale].map((v) => Math.round(v * 100) / 100);
    const [x, y] = [(boxW - w) / 2, (boxH - h) / 2].map((v) => Math.round(v * 100) / 100);
    const content = encoder.encode(`q ${w} 0 0 ${h} ${x} ${y} cm /Im0 Do Q`);
    object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${boxW} ${boxH}] /Contents ${contentId} 0 R `
      + `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> >>`);
    object(contentId, `<< /Length ${content.length} >>`, content);
    object(imageId, `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB `
      + `/BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>`, page.bytes);
  });
  const xref = length;
  const count = 3 + pages.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

/** Longest side of a captured page after scaling: about 200 dpi on A4, enough for OCR and small enough to upload. */
export const MAX_SIDE = 1700;

/**
 * Turns a photo into a JPEG page: applies the camera's orientation, scales it down, optionally rotates it by quarter
 * turns and, for "document" mode, converts it to high-contrast greyscale so text reads better on paper and in OCR.
 */
export async function photoToPage(file: Blob, options: { rotate?: number; document?: boolean } = {}): Promise<JpegPage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const [w, h] = [Math.round(bitmap.width * scale), Math.round(bitmap.height * scale)];
  const turns = (((options.rotate ?? 0) % 4) + 4) % 4;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = turns % 2 ? [h, w] : [w, h];
  const ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  bitmap.close();
  if (options.document) enhance(ctx, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh.'))), 'image/jpeg', 0.82));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

/**
 * Greyscale, then the paper (the median brightness, since paper covers most of a page) becomes white and anything
 * clearly darker than it becomes black, so ink stands out against shadows and tinted paper.
 */
function enhance(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const grey = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = grey;
    histogram[grey]++;
  }
  const [white, darkest] = [percentile(histogram, width * height, 0.5), percentile(histogram, width * height, 0.01)];
  const black = Math.max(0, Math.min(darkest, white - 80));
  const paper = Math.max(black + 1, white - 10);
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((data[i] - black) * 255) / (paper - black)));
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
}

function percentile(histogram: Uint32Array, total: number, share: number) {
  let seen = 0;
  for (let v = 0; v < 256; v++) { seen += histogram[v]; if (seen >= total * share) return v; }
  return 255;
}
