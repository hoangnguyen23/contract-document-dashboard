import { verifyPdfSignatureIntegrity } from './pdfSignatureIntegrity';

self.addEventListener('message', async ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    const result = await verifyPdfSignatureIntegrity(new Uint8Array(data), new AbortController().signal);
    self.postMessage({ result });
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : 'Không đọc được chữ ký số trong PDF.' });
  }
});
