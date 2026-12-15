import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Camera, FileCheck2, Loader2, RotateCw, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { imagesToPdf, photoToPage } from '@/lib/imagesToPdf';
import { formatSize } from '@/lib/format';
import { checkImage, type QualityIssue } from '@/lib/imageQuality';

const MAX_PAGES = 30;
const MAX_BYTES = 10 * 1024 * 1024;
const SHORT: Record<QualityIssue['code'], string> = { BLURRY: 'Ảnh mờ', DARK: 'Ảnh tối', LOW_RESOLUTION: 'Ảnh nhỏ' };

interface Shot { key: number; file: File; preview: string; rotate: number; issues?: QualityIssue[] }

/**
 * Photograph a paper document page by page (the phone's camera opens directly) and join the pages into one PDF,
 * which then goes through the normal upload: virus scan, OCR and filling in the form.
 */
export function CapturePanel({ onDone, onCancel, disabled }: { onDone: (file: File) => void; onCancel: () => void; disabled?: boolean }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [documentMode, setDocumentMode] = useState(true);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);
  const shotsRef = useRef(shots);
  shotsRef.current = shots;

  // Release the preview images when the panel closes.
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.preview)), []);

  function add(files: FileList | null) {
    setError(undefined);
    const images = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
    const added = images.slice(0, Math.max(0, MAX_PAGES - shotsRef.current.length)).map((file): Shot =>
      ({ key: nextKey.current++, file, preview: URL.createObjectURL(file), rotate: 0 }));
    setShots((list) => [...list, ...added]);
    // Look for blur, darkness and low resolution in the background; a warning never stops the user.
    for (const shot of added)
      checkImage(shot.file).then((issues) => update(shot.key, (s) => ({ ...s, issues }))).catch(() => {});
    if (input.current) input.current.value = '';
  }

  const update = (key: number, change: (s: Shot) => Shot | null) =>
    setShots((list) => list.flatMap((s) => {
      if (s.key !== key) return [s];
      const next = change(s);
      if (!next) URL.revokeObjectURL(s.preview);
      return next ? [next] : [];
    }));

  function move(index: number, step: number) {
    setShots((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + step)), 0, item);
      return next;
    });
  }

  async function build() {
    setBuilding(true);
    setError(undefined);
    try {
      const pages = [];
      for (const shot of shots) pages.push(await photoToPage(shot.file, { rotate: shot.rotate, document: documentMode }));
      const pdf = imagesToPdf(pages);
      if (pdf.length > MAX_BYTES) {
        setError(`Tệp ghép được ${formatSize(pdf.length)}, vượt quá 10 MB. Hãy bớt trang hoặc chia thành nhiều tài liệu.`);
        return;
      }
      // Digits only, e.g. 202612141138 (also avoids a bracket pattern that Tailwind would read as a class).
      const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, '');
      onDone(new File([pdf], `chup-${stamp}.pdf`, { type: 'application/pdf' }));
      shots.forEach((s) => URL.revokeObjectURL(s.preview));
      setShots([]);
    } catch {
      setError('Không ghép được ảnh. Hãy chụp lại trang bị lỗi.');
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <Camera className="w-4 h-4 text-indigo-600" />
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Chụp giấy tờ thành một tệp PDF</h3>
        <button type="button" onClick={onCancel} aria-label="Đóng chế độ chụp" className="ml-auto p-1 rounded text-slate-400 hover:text-slate-700">
          <X className="w-4 h-4" />
        </button>
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-400">
        Chụp lần lượt từng trang trên nền phẳng, đủ sáng. Có thể đổi thứ tự, xoay hoặc bỏ trang trước khi ghép.
      </p>

      <input ref={input} type="file" accept="image/*" capture="environment" multiple className="hidden"
        aria-label="Chụp hoặc chọn ảnh trang giấy tờ" onChange={(e) => add(e.target.files)} />

      {shots.length > 0 && (
        <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {shots.map((shot, i) => (
            <li key={shot.key} className="relative rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1">
              <div className="relative aspect-[3/4] flex items-center justify-center overflow-hidden rounded">
                {shot.issues && shot.issues.length > 0 && (
                  <span className="absolute top-1 left-1 right-1 z-10 flex items-start gap-1 rounded bg-amber-100/95 dark:bg-amber-950/90 px-1.5 py-1 text-[11px] leading-tight text-amber-800 dark:text-amber-300"
                    role="note" title={shot.issues.map((x) => x.message).join(' ')}>
                    <AlertTriangle className="w-3 h-3 shrink-0 mt-px" />
                    <span>{shot.issues.map((x) => SHORT[x.code]).join(', ')}. Nên chụp lại.</span>
                  </span>
                )}
                <img src={shot.preview} alt={`Trang ${i + 1}`} style={{ transform: `rotate(${shot.rotate * 90}deg)` }}
                  className={'max-w-full max-h-full object-contain transition-transform ' + (documentMode ? 'grayscale contrast-150' : '')} />
              </div>
              <div className="flex items-center justify-between mt-1 text-slate-500">
                <span className="text-xs font-semibold tabular-nums">{i + 1}</span>
                <span className="flex">
                  <IconButton label={`Đưa trang ${i + 1} lên trước`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowLeft className="w-3.5 h-3.5" /></IconButton>
                  <IconButton label={`Đưa trang ${i + 1} ra sau`} disabled={i === shots.length - 1} onClick={() => move(i, 1)}><ArrowRight className="w-3.5 h-3.5" /></IconButton>
                  <IconButton label={`Xoay trang ${i + 1}`} onClick={() => update(shot.key, (s) => ({ ...s, rotate: (s.rotate + 1) % 4 }))}><RotateCw className="w-3.5 h-3.5" /></IconButton>
                  <IconButton label={`Bỏ trang ${i + 1}`} onClick={() => update(shot.key, () => null)}><Trash2 className="w-3.5 h-3.5" /></IconButton>
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}

      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" checked={documentMode} onChange={(e) => setDocumentMode(e.target.checked)} className="rounded" />
        Làm rõ chữ (chuyển đen trắng, tăng tương phản)
      </label>
      {shots.some((s) => s.issues?.length) && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Trang có cảnh báo vẫn ghép được, nhưng chữ có thể khó đọc khi tra cứu. Bấm thùng rác để bỏ trang đó rồi chụp lại.
        </p>
      )}
      {error && <p className="text-sm text-rose-600" role="alert">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => input.current?.click()} disabled={disabled || building || shots.length >= MAX_PAGES}>
          <Camera className="w-4 h-4" /> {shots.length ? 'Chụp thêm trang' : 'Chụp trang đầu tiên'}
        </Button>
        <Button onClick={() => void build()} disabled={disabled || building || shots.length === 0}>
          {building ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck2 className="w-4 h-4" />}
          {shots.length ? `Ghép ${shots.length} trang thành PDF` : 'Ghép thành PDF'}
        </Button>
      </div>
    </div>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 disabled:opacity-30 disabled:pointer-events-none">
      {children}
    </button>
  );
}
