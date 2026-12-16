import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquarePlus, RotateCcw, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { insightApi } from '@/lib/insightApi';
import { formatDateTime } from '@/lib/format';
import type { Annotation, AnnotationColor } from '@/types/insights';

export interface Rect { page: number; x: number; y: number; w: number; h: number }

const colors: Record<AnnotationColor, { box: string; dot: string; label: string }> = {
  amber: { box: 'border-amber-500 bg-amber-400/20', dot: 'bg-amber-500', label: 'Vàng: cần xem lại' },
  rose: { box: 'border-rose-500 bg-rose-400/20', dot: 'bg-rose-500', label: 'Đỏ: sai, phải sửa' },
  sky: { box: 'border-sky-500 bg-sky-400/20', dot: 'bg-sky-500', label: 'Xanh dương: thông tin' },
  emerald: { box: 'border-emerald-500 bg-emerald-400/20', dot: 'bg-emerald-500', label: 'Xanh lá: đã khớp' },
};

export function useAnnotations(documentId: string | null, versionNo: number | undefined) {
  return useQuery({
    queryKey: ['annotations', documentId, versionNo],
    queryFn: () => insightApi.annotations(documentId!, versionNo),
    enabled: !!documentId && versionNo != null,
  });
}

/** The marks on one page, plus the drawing surface when the user is adding a note. */
export function AnnotationOverlay({ page, notes, drawing, draft, selected, onDraw, onSelect }: {
  page: number;
  notes: Annotation[];
  drawing: boolean;
  draft: Rect | null;
  selected: string | null;
  onDraw: (rect: Rect) => void;
  onSelect: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const shown = drag ? { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) }
    : draft?.page === page ? draft : null;
  const numbered = notes.filter((n) => n.page === page);
  return (
    <div ref={box} className={`absolute inset-0 z-[3] ${drawing ? 'cursor-crosshair' : 'pointer-events-none'}`} data-annotation-layer={page}
      onPointerDown={(e) => { if (!drawing) return; e.preventDefault(); (e.target as HTMLElement).setPointerCapture(e.pointerId); const p = at(e); setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
      onPointerMove={(e) => { if (drag) { const p = at(e); setDrag({ ...drag, x1: p.x, y1: p.y }); } }}
      onPointerUp={() => {
        if (!drag) return;
        let { x, y, w, h } = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
        // A click without dragging drops a small pin centred on the spot.
        if (w < 0.01 && h < 0.01) { w = 0.05; h = 0.035; x = Math.min(1 - w, Math.max(0, x - w / 2)); y = Math.min(1 - h, Math.max(0, y - h / 2)); }
        setDrag(null);
        onDraw({ page, x, y, w, h });
      }}>
      {numbered.map((n) => (
        <button key={n.id} type="button" data-annot={n.id} onClick={() => onSelect(n.id)} title={`${n.createdByName}: ${n.body}`}
          className={`absolute pointer-events-auto rounded-sm border-2 transition-shadow ${colors[n.color].box} ${n.resolvedAt ? 'opacity-35 border-dashed' : ''} ${selected === n.id ? 'ring-4 ring-indigo-400/60 shadow-lg' : 'hover:ring-2 hover:ring-indigo-300/60'}`}
          style={{ left: `${n.x * 100}%`, top: `${n.y * 100}%`, width: `${n.w * 100}%`, height: `${n.h * 100}%` }}>
          <span className={`absolute -top-2.5 -left-2.5 grid place-items-center w-5 h-5 rounded-full text-[10px] font-bold text-white shadow ${colors[n.color].dot}`}>
            {notes.indexOf(n) + 1}
          </span>
        </button>
      ))}
      {shown && <div className="absolute border-2 border-dashed border-indigo-500 bg-indigo-400/15 rounded-sm" style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }} />}
    </div>
  );
}

/** The list of notes on this version, the form for a new one, and the drawing switch. */
export function AnnotationsCard({ documentId, versionNo, notes, canWrite, isSupervisor, drawing, setDrawing, draft, setDraft, selected, setSelected }: {
  documentId: string;
  versionNo: number;
  notes: Annotation[];
  canWrite: boolean;
  isSupervisor: boolean;
  drawing: boolean;
  setDrawing: (v: boolean) => void;
  draft: Rect | null;
  setDraft: (r: Rect | null) => void;
  selected: string | null;
  setSelected: (id: string | null) => void;
}) {
  const client = useQueryClient();
  const { showApiError } = useToast();
  const [body, setBody] = useState('');
  const [color, setColor] = useState<AnnotationColor>('amber');
  const [showResolved, setShowResolved] = useState(false);
  const refresh = () => void client.invalidateQueries({ queryKey: ['annotations', documentId] });
  const add = useMutation({
    mutationFn: () => insightApi.addAnnotation(documentId, { versionNo, ...draft!, color, body: body.trim() }),
    onSuccess: (a) => { setBody(''); setDraft(null); setDrawing(false); setSelected(a.id); refresh(); },
    onError: showApiError,
  });
  const resolve = useMutation({ mutationFn: (a: Annotation) => insightApi.resolveAnnotation(a.id, !a.resolvedAt), onSuccess: refresh, onError: (e) => showApiError(e) });
  const remove = useMutation({ mutationFn: (id: string) => insightApi.deleteAnnotation(id), onSuccess: refresh, onError: (e) => showApiError(e) });
  const open = notes.filter((n) => !n.resolvedAt).length;
  const list = notes.filter((n) => showResolved || !n.resolvedAt || n.id === selected);

  const jump = (n: Annotation) => {
    setSelected(n.id);
    const pin = document.querySelector(`[data-annot="${n.id}"]`);
    if (pin) pin.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else document.querySelector(`[data-page="${n.page}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3" data-testid="annotations">
      <div className="flex items-center justify-between gap-2">
        <h3 className="eyebrow">Ghi chú trên trang {notes.length > 0 && `(${open} chưa xử lý)`}</h3>
        {canWrite && (
          <Button size="sm" variant={drawing ? 'primary' : 'outline'} onClick={() => { setDrawing(!drawing); setDraft(null); }}>
            {drawing ? <><X /> Thôi vẽ</> : <><MessageSquarePlus /> Ghi chú</>}
          </Button>
        )}
      </div>
      {drawing && !draft && <p className="text-xs text-indigo-700 dark:text-indigo-300">Kéo chuột khoanh vùng trên trang (hoặc bấm một điểm) để ghi chú. Người khác đang mở tài liệu sẽ thấy ngay.</p>}
      {draft && (
        <div className="space-y-2 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 p-2.5">
          <p className="text-xs text-slate-600 dark:text-slate-300">Vùng đã chọn ở trang {draft.page}</p>
          <Textarea aria-label="Nội dung ghi chú" rows={2} maxLength={1000} value={body} autoFocus onChange={(e) => setBody(e.target.value)}
            placeholder="Ví dụ: Số tiền ở đây khác với giấy đề nghị vay" />
          <div className="flex items-center gap-1.5">
            {(Object.keys(colors) as AnnotationColor[]).map((c) => (
              <button key={c} type="button" aria-label={colors[c].label} title={colors[c].label} onClick={() => setColor(c)}
                className={`w-5 h-5 rounded-full ${colors[c].dot} ${color === c ? 'ring-2 ring-offset-2 ring-slate-500 dark:ring-offset-slate-900' : ''}`} />
            ))}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Hủy</Button>
            <Button size="sm" disabled={!body.trim()} isLoading={add.isPending} onClick={() => add.mutate()}>Lưu</Button>
          </div>
        </div>
      )}
      {notes.length === 0 && !draft && <p className="text-xs text-slate-500">Chưa có ghi chú nào trên phiên bản này.</p>}
      <ol className="space-y-1.5 max-h-64 overflow-y-auto">
        {list.map((n) => (
          <li key={n.id}>
            <div role="button" tabIndex={0} onClick={() => jump(n)} onKeyDown={(e) => { if (e.key === 'Enter') jump(n); }}
              className={`group rounded-lg border px-2.5 py-2 text-xs cursor-pointer ${selected === n.id ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'} ${n.resolvedAt ? 'opacity-60' : ''}`}>
              <div className="flex items-start gap-2">
                <span className={`mt-0.5 grid place-items-center w-4 h-4 rounded-full text-[9px] font-bold text-white shrink-0 ${colors[n.color].dot}`}>{notes.indexOf(n) + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className={`text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words ${n.resolvedAt ? 'line-through' : ''}`}>{n.body}</p>
                  <p className="text-slate-500 mt-0.5">{n.createdByName} · trang {n.page} · {formatDateTime(n.createdAt)}</p>
                  {n.resolvedAt && <p className="text-emerald-700 dark:text-emerald-400">Đã xử lý bởi {n.resolvedByName}</p>}
                </div>
                {canWrite && (
                  <span className="flex gap-0.5 opacity-70 group-hover:opacity-100">
                    <button type="button" title={n.resolvedAt ? 'Mở lại' : 'Đánh dấu đã xử lý'} aria-label={n.resolvedAt ? 'Mở lại ghi chú' : 'Đánh dấu đã xử lý'}
                      onClick={(e) => { e.stopPropagation(); resolve.mutate(n); }} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700">
                      {n.resolvedAt ? <RotateCcw className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </button>
                    {(n.mine || isSupervisor) && (
                      <button type="button" title="Xóa ghi chú" aria-label="Xóa ghi chú" onClick={(e) => { e.stopPropagation(); remove.mutate(n.id); }}
                        className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {notes.some((n) => n.resolvedAt) && (
        <button type="button" className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline" onClick={() => setShowResolved(!showResolved)}>
          {showResolved ? 'Ẩn ghi chú đã xử lý' : `Hiện ${notes.filter((n) => n.resolvedAt).length} ghi chú đã xử lý`}
        </button>
      )}
    </section>
  );
}
