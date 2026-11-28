import { useId, useRef, type PointerEvent, type RefObject } from 'react';

type Point = { x: number; y: number };

export function SignaturePad({ canvas, disabled, onInk }: {
  canvas: RefObject<HTMLCanvasElement | null>;
  disabled: boolean;
  onInk: () => void;
}) {
  const label = useId();
  const stroke = useRef<({ pointerId: number } & Point) | null>(null);

  function point(event: PointerEvent<HTMLCanvasElement>): Point {
    const pad = event.currentTarget;
    const rect = pad.getBoundingClientRect();
    const x = (event.clientX - rect.left) * pad.width / rect.width;
    const y = (event.clientY - rect.top) * pad.height / rect.height;
    return { x: Math.max(0, Math.min(pad.width, x)), y: Math.max(0, Math.min(pad.height, y)) };
  }

  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || stroke.current || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    stroke.current = { pointerId: event.pointerId, ...point(event) };
  }

  function draw(event: PointerEvent<HTMLCanvasElement>) {
    const last = stroke.current;
    if (disabled || last?.pointerId !== event.pointerId) return;
    const next = point(event);
    const ctx = event.currentTarget.getContext('2d');
    if (ctx && Math.hypot(next.x - last.x, next.y - last.y) >= 1) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#15253b';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(next.x, next.y);
      ctx.stroke();
      stroke.current = { pointerId: event.pointerId, ...next };
      onInk();
    }
  }

  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.pointerId === event.pointerId) stroke.current = null;
  }

  return <div className="space-y-2">
    <p className="text-sm font-medium" id={label}>Vẽ chữ ký trong khung</p>
    <canvas ref={canvas} width={900} height={300} aria-labelledby={label} aria-disabled={disabled}
      className="h-auto w-full touch-none rounded-lg border border-slate-300 bg-white"
      onPointerDown={begin} onPointerMove={draw} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      Thiết bị cần hỗ trợ vùng ký để ghi nhận nét tay.
    </canvas>
  </div>;
}
