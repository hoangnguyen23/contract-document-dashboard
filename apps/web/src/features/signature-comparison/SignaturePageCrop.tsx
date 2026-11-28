import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { formatApiError } from '@/lib/apiUtils';
import { cropSignature, renderSignaturePage, type Crop, type PdfSample } from './signatureImageAnalysis';

const coordinates = [
  { key: 'left', label: 'Cách trái (%)' },
  { key: 'top', label: 'Cách trên (%)' },
  { key: 'width', label: 'Chiều rộng (%)' },
  { key: 'height', label: 'Chiều cao (%)' },
] as const;

const startingArea = { left: 0.15, top: 0.38, width: 0.7, height: 0.23 };
type Point = { x: number; y: number };
type RenderedPage = Awaited<ReturnType<typeof renderSignaturePage>>;

function rect(start: Point, end: Point): Crop {
  return { left: Math.min(start.x, end.x), top: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

export function SignaturePageCrop({ sample, label, onCrop }: {
  sample: PdfSample;
  label: string;
  onCrop: (ink: Uint8Array | undefined) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ pointer: number; start: Point } | undefined>(undefined);
  const [pageNumber, setPageNumber] = useState<number | null>(null);
  const [page, setPage] = useState<RenderedPage>();
  const [area, setArea] = useState<Crop>();
  const [error, setError] = useState('');
  const [cropReady, setCropReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(new Error('Quá thời gian dựng trang PDF.')), 30_000);
    let rendered: RenderedPage | undefined;
    let unmounted = false;
    void renderSignaturePage(sample.bytes, pageNumber, controller.signal).then(result => {
      rendered = result;
      if (controller.signal.aborted || unmounted) {
        result.canvas.width = 0;
        result.canvas.height = 0;
        return;
      }
      setPage(result);
    }).catch(failure => {
      if (!unmounted) setError(formatApiError(controller.signal.reason ?? failure).message);
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      unmounted = true;
      window.clearTimeout(timeout);
      controller.abort();
      if (rendered) {
        rendered.canvas.width = 0;
        rendered.canvas.height = 0;
      }
    };
  }, [sample, pageNumber]);

  useEffect(() => {
    if (!page || !canvas.current) return;
    const view = canvas.current;
    view.width = page.canvas.width;
    view.height = page.canvas.height;
    view.getContext('2d')?.drawImage(page.canvas, 0, 0);
    return () => {
      view.width = 0;
      view.height = 0;
    };
  }, [page]);

  function updateArea(next: Crop | undefined) {
    setArea(next);
    setCropReady(false);
    setError('');
    onCrop(undefined);
  }

  function movePage(next: number) {
    setPage(undefined);
    setPageNumber(next);
    updateArea(undefined);
  }

  function point(event: PointerEvent<HTMLDivElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    const betweenEdges = (value: number) => Math.max(0, Math.min(1, value));
    return {
      x: betweenEdges((event.clientX - bounds.left) / bounds.width),
      y: betweenEdges((event.clientY - bounds.top) / bounds.height),
    };
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = point(event);
    drag.current = { pointer: event.pointerId, start };
    updateArea(rect(start, start));
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    setArea(rect(drag.current.start, point(event)));
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    move(event);
    drag.current = undefined;
  }

  function updateCoordinate(key: keyof Crop, value: string) {
    if (!area) return;
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    const next = { ...area, [key]: Math.min(1, Math.max(0, number / 100)) };
    next.width = Math.min(1 - next.left, next.width);
    next.height = Math.min(1 - next.top, next.height);
    updateArea(next);
  }

  function keepCrop() {
    if (!page || !area) return;
    try {
      onCrop(cropSignature(page.canvas, area));
      setCropReady(true);
      setError('');
    } catch (failure) {
      onCrop(undefined);
      setCropReady(false);
      setError(formatApiError(failure).message);
    }
  }

  return <div className="min-w-0 space-y-2 rounded-lg border border-slate-700 p-3">
    <h5 className="font-semibold">{label}</h5>
    <p className="break-words text-xs text-slate-300">{sample.file.filename}</p>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {!page && !error && <p role="status">Đang dựng trang PDF…</p>}
    {page && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="underline disabled:opacity-40" disabled={page.pageNumber < 2} onClick={() => movePage(page.pageNumber - 1)}>Trang trước</button>
        <span>Trang {page.pageNumber}/{page.pages}</span>
        <button type="button" className="underline disabled:opacity-40" disabled={page.pageNumber >= page.pages} onClick={() => movePage(page.pageNumber + 1)}>Trang sau</button>
      </div>
      <p className="text-xs text-slate-300">Kéo để khoanh một chữ ký, rồi áp dụng vùng chọn. Để cuộn trên điện thoại, kéo ở ngoài khung ảnh.</p>
      <div className="relative touch-none overflow-hidden rounded bg-white" onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={() => { drag.current = undefined; updateArea(undefined); }} onLostPointerCapture={() => { drag.current = undefined; }}>
        <canvas ref={canvas} className="block h-auto w-full" aria-label={`PDF ${label}, trang ${page.pageNumber}`} />
        {area && <div aria-hidden="true" className="pointer-events-none absolute border-2 border-indigo-700 bg-indigo-400/10" style={{
          left: `${100 * area.left}%`, top: `${100 * area.top}%`, width: `${100 * area.width}%`, height: `${100 * area.height}%`,
        }} />}
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer underline">Nhập tọa độ vùng chọn</summary>
        {!area && <button type="button" className="mt-2 underline" onClick={() => updateArea(startingArea)}>Tạo khung chọn</button>}
        {area && <div className="mt-2 grid grid-cols-2 gap-2">
          {coordinates.map(({ key, label: coordinateLabel }) => <label key={key}>
            {coordinateLabel}
            <input type="number" min={0} max={100} value={Math.round(100 * area[key])} onChange={event => updateCoordinate(key, event.target.value)} className="block w-full rounded border border-slate-700 bg-slate-950 px-2 py-1" />
          </label>)}
        </div>}
      </details>
      <button type="button" disabled={!area || !area.width || !area.height} onClick={keepCrop} className="rounded border border-indigo-500 px-3 py-2 disabled:opacity-40">Áp dụng vùng chọn</button>
      {cropReady && <p role="status">Đã chọn vùng nét ký trên trang {page.pageNumber}.</p>}
    </>}
  </div>;
}
