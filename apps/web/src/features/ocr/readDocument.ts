import workerAsset from 'tesseract.js/dist/worker.min.js?url';
import coreAsset from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import modelAsset from '@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz?url';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 5;
const MAX_SIDE = 2200;
const MAX_PIXELS = 4_000_000;

export interface OcrPage {
  page: number;
  text: string;
}

export interface OcrProgress {
  page: number;
  pages: number;
  fraction: number | null;
}

function localAsset(asset: string) {
  const url = new URL(asset, window.location.href);
  if (url.origin !== window.location.origin) {
    throw new Error('Tài nguyên nhận dạng phải được phục vụ từ cùng địa chỉ với ứng dụng.');
  }
  return url.href;
}

interface WorkerReply {
  jobId: string;
  status: 'progress' | 'resolve' | 'reject';
  data?: { status?: string; progress?: number; text?: string };
}

// Tesseract 6.0.1's browser worker protocol lets the caller own and terminate the
// worker even during initialization. createWorker exposes its handle only after init.
function runJob(worker: Worker, signal: AbortSignal, action: string, payload: unknown,
  progress?: (fraction: number) => void, transfer: Transferable[] = []): Promise<WorkerReply['data']> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const jobId = action;
    const timer = window.setTimeout(() => fail(new Error('Nhận dạng quá thời gian. Hãy thử ảnh rõ hơn hoặc tách tài liệu.')), 90_000);
    function clear() {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      worker.removeEventListener('messageerror', onError);
    }
    function fail(error: unknown) { clear(); reject(error); }
    function onAbort() { fail(signal.reason); }
    function onError() { fail(new Error('Không thể khởi chạy bộ nhận dạng trên trình duyệt này.')); }
    function onMessage(event: MessageEvent<WorkerReply>) {
      if (event.data.jobId !== jobId) return;
      const { status, data } = event.data;
      if (status === 'progress') {
        if (data?.status === 'recognizing text' && typeof data.progress === 'number') progress?.(data.progress);
        return;
      }
      if (status === 'resolve') { clear(); resolve(data); }
      else if (status === 'reject') fail(new Error('Bộ nhận dạng không xử lý được tài liệu hoặc tài nguyên ngôn ngữ.'));
    }
    signal.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.addEventListener('messageerror', onError);
    try {
      worker.postMessage({ jobId, workerId: 'dossier-ocr', action, payload }, transfer);
    } catch (error) { fail(error); }
  });
}

function imageScale(width: number, height: number) {
  if (!(width > 0 && height > 0) || !Number.isFinite(width * height)) {
    throw new Error('Kích thước trang không hợp lệ.');
  }
  return Math.min(MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width));
  canvas.height = Math.max(1, Math.floor(height));
  return canvas;
}

async function rasterBytes(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Không thể tạo ảnh để nhận dạng.')), 'image/png');
  });
  signal.throwIfAborted();
  return new Uint8Array(await blob.arrayBuffer());
}

async function recognize(worker: Worker, signal: AbortSignal, canvas: HTMLCanvasElement,
  page: number, pages: number, onProgress: (progress: OcrProgress) => void): Promise<OcrPage> {
  onProgress({ page, pages, fraction: null });
  const image = await rasterBytes(canvas, signal);
  const result = await runJob(worker, signal, 'recognize', { image, options: {}, output: { text: true } },
    (fraction) => onProgress({ page, pages, fraction }), [image.buffer]);
  if (typeof result?.text !== 'string') throw new Error('Bộ nhận dạng trả kết quả không hợp lệ.');
  return { page, text: result.text.normalize('NFC').trim() };
}

export async function readDocument(file: File, signal: AbortSignal,
  onProgress: (progress: OcrProgress) => void): Promise<OcrPage[]> {
  if (!file.size || file.size > MAX_BYTES) throw new Error('Chọn tài liệu tối đa 10 MiB.');
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  signal.throwIfAborted();
  const isPdf = header[0] === 37 && header[1] === 80 && header[2] === 68 && header[3] === 70 && header[4] === 45;
  const isJpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => header[index] === value);
  if (!isPdf && !isJpeg && !isPng) throw new Error('Định dạng hỗ trợ gồm PDF, JPEG và PNG.');

  const response = await fetch(localAsset(modelAsset), { signal, redirect: 'error' });
  if (!response.ok) throw new Error('Không tải được bộ nhận dạng tiếng Việt của ứng dụng.');
  const model = new Uint8Array(await response.arrayBuffer());
  signal.throwIfAborted();
  const worker = new Worker(localAsset(workerAsset));
  try {
    await runJob(worker, signal, 'load', { options: { lstmOnly: true, corePath: localAsset(coreAsset), logging: false } });
    await runJob(worker, signal, 'loadLanguage', { langs: [{ code: 'vie', data: model }], options: { cacheMethod: 'none', lstmOnly: true, gzip: true } });
    await runJob(worker, signal, 'initialize', { langs: 'vie', oem: 1, config: {} });

    if (isPdf) {
      const [{ getDocument, GlobalWorkerOptions }, { default: pdfWorker }] = await Promise.all([
        import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      signal.throwIfAborted();
      GlobalWorkerOptions.workerSrc = localAsset(pdfWorker);
      const data = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      const task = getDocument({ data, isEvalSupported: false, enableXfa: false, maxImageSize: 30_000_000 });
      const abortPdf = () => { void task.destroy().catch(() => undefined); };
      signal.addEventListener('abort', abortPdf, { once: true });
      try {
        const pdf = await task.promise;
        if (pdf.numPages > MAX_PAGES) throw new Error(`Chọn PDF tối đa ${MAX_PAGES} trang hoặc tách các trang cần nhận dạng.`);
        const pages: OcrPage[] = [];
        for (let index = 1; index <= pdf.numPages; index++) {
          signal.throwIfAborted();
          const page = await pdf.getPage(index);
          const original = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: imageScale(original.width, original.height) });
          const canvas = makeCanvas(viewport.width, viewport.height);
          try {
            await page.render({ canvas, viewport }).promise;
            pages.push(await recognize(worker, signal, canvas, index, pdf.numPages, onProgress));
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
          }
        }
        return pages;
      } finally {
        signal.removeEventListener('abort', abortPdf);
        await task.destroy().catch(() => undefined);
      }
    }
    const image = await createImageBitmap(file);
    try {
      signal.throwIfAborted();
      const scale = Math.min(1, imageScale(image.width, image.height));
      const canvas = makeCanvas(image.width * scale, image.height * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Không thể dựng ảnh trên thiết bị này.');
      try {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return [await recognize(worker, signal, canvas, 1, 1, onProgress)];
      } finally { canvas.width = 0; canvas.height = 0; }
    } finally { image.close(); }
  } finally { worker.terminate(); }
}
