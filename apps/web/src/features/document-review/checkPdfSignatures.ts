import type { PdfSignatureResult } from './pdfSignatureIntegrity';

type WorkerResponse = { result: PdfSignatureResult } | { error: string };

export function checkPdfSignatures(bytes: Uint8Array, signal: AbortSignal): Promise<PdfSignatureResult> {
  signal.throwIfAborted();
  const payload = bytes.slice().buffer;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdfSignatureWorker.ts', import.meta.url), { type: 'module' });
    const timeout = window.setTimeout(() => fail(new Error('Kiểm tra chữ ký số vượt quá thời gian xử lý trên thiết bị này.')), 30_000);

    function finish() {
      window.clearTimeout(timeout);
      worker.terminate();
      signal.removeEventListener('abort', cancel);
    }

    function fail(error: unknown) {
      finish();
      reject(error);
    }

    function cancel() { fail(signal.reason); }

    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if ('error' in data) fail(new Error(data.error));
      else { finish(); resolve(data.result); }
    };
    worker.onerror = () => fail(new Error('Không khởi động được bộ kiểm tra chữ ký số trên trình duyệt.'));
    signal.addEventListener('abort', cancel, { once: true });
    try { worker.postMessage(payload, [payload]); }
    catch (error) { fail(error); }
  });
}
