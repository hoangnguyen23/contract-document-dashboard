import { useRef, useState } from 'react';
import { readDocument } from '@/features/ocr/readDocument';

/** Runs Vietnamese OCR in the browser so scanned files become searchable. */
export function useOcr() {
  const [progress, setProgress] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  async function run(file: File): Promise<string | undefined> {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    try {
      const pages = await readDocument(file, abort.signal, (p) => {
        const percent = p.fraction == null ? '' : ` ${Math.round(p.fraction * 100)}%`;
        setProgress(`Đang nhận dạng chữ trang ${p.page}/${p.pages}${percent}`);
      });
      return pages.map((page) => page.text).join('\n\n').trim() || undefined;
    } finally {
      setProgress(null);
      if (controller.current === abort) controller.current = null;
    }
  }

  return { run, progress, cancel: () => controller.current?.abort() };
}
