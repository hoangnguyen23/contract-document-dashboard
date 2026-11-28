import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import type { OcrPage, OcrProgress } from './readDocument';

export type OcrField = 'personName' | 'title' | 'scopeText' | 'validFrom' | 'issuerReference';

type Suggestion = { field: OcrField; value: string; source: string; page: number };
const fields: Record<OcrField, { label: string; pattern: RegExp; max: number }> = {
  personName: { label: 'Họ tên người đại diện', pattern: /^(?:Họ (?:và )?tên người đại diện(?: theo pháp luật)?|Người đại diện theo pháp luật|Họ (?:và )?tên người được ủy quyền|Người được ủy quyền)\s*[:：]\s*(.+)$/iu, max: 120 },
  title: { label: 'Chức danh đại diện', pattern: /^(?:Chức danh(?: người đại diện)?|Chức vụ(?: người đại diện)?)\s*[:：]\s*(.+)$/iu, max: 120 },
  scopeText: { label: 'Phạm vi thẩm quyền', pattern: /^(?:Phạm vi (?:thẩm quyền|ủy quyền|uỷ quyền|đại diện))\s*[:：]\s*(.+)$/iu, max: 1000 },
  validFrom: { label: 'Hiệu lực đại diện từ ngày', pattern: /^(?:Có hiệu lực từ(?: ngày)?|Hiệu lực từ(?: ngày)?|Ngày bắt đầu hiệu lực)\s*[:：]?\s*(.+)$/iu, max: 20 },
  issuerReference: { label: 'Số văn bản / giấy phép', pattern: /^(?:Số văn bản(?: (?:ủy|uỷ) quyền)?|Số giấy (?:phép|chứng nhận đăng ký doanh nghiệp)|Mã văn bản)\s*[:：]\s*(.+)$/iu, max: 200 },
};

function dateValue(value: string) {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!iso && !local) return '';
  const ymd = iso ? value : `${local![3]}-${local![2].padStart(2, '0')}-${local![1].padStart(2, '0')}`;
  const date = new Date(`${ymd}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === ymd ? ymd : '';
}

function suggest(pages: OcrPage[]): Suggestion[] {
  const matches: Suggestion[] = [];
  const seen = new Set<string>();
  for (const { page, text } of pages) {
    for (const rawLine of text.split(/\r?\n/)) {
      const source = rawLine.replace(/\s+/g, ' ').trim();
      for (const [field, rule] of Object.entries(fields) as [OcrField, (typeof fields)[OcrField]][]) {
        const candidate = rule.pattern.exec(source)?.[1]?.trim();
        if (!candidate || candidate.length > rule.max) continue;
        const value = field === 'validFrom' ? dateValue(candidate) : candidate;
        const key = `${field}:${value}`;
        if (!value || seen.has(key)) continue;
        seen.add(key);
        matches.push({ field, value, source, page });
      }
    }
  }
  return matches;
}

type OcrState =
  | { status: 'idle' }
  | { status: 'reading'; progress?: OcrProgress }
  | { status: 'ready'; pages: OcrPage[] }
  | { status: 'error'; message: string };

export function DossierOcr({ onApply }: { onApply: (field: OcrField, value: string) => void }) {
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<OcrState>({ status: 'idle' });
  const [applied, setApplied] = useState<Partial<Record<OcrField, string>>>({});
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function cancel() {
    active.current?.abort();
    active.current = null;
    setState({ status: 'idle' });
  }

  async function read() {
    if (!file || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setApplied({});
    setState({ status: 'reading' });
    try {
      const { readDocument } = await import('./readDocument');
      controller.signal.throwIfAborted();
      const pages = await readDocument(file, controller.signal, (progress) => {
        if (!controller.signal.aborted) setState({ status: 'reading', progress });
      });
      if (!controller.signal.aborted) setState({ status: 'ready', pages });
    } catch (error) {
      if (!controller.signal.aborted) {
        setState({ status: 'error', message: error instanceof Error ? error.message : 'Không thể nhận dạng tài liệu.' });
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  const suggestions = state.status === 'ready' ? suggest(state.pages) : [];
  return (
    <section className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/50 p-4" aria-labelledby={`${inputId}-title`}>
      <h3 id={`${inputId}-title`} className="text-sm font-semibold text-slate-100">Điền từ tài liệu</h3>
      <p className="text-xs text-slate-300">Chọn ảnh JPEG, PNG hoặc PDF tối đa 5 trang, dung lượng tối đa 10 MiB. Tài liệu được nhận dạng ngay trên thiết bị. Kiểm tra từng giá trị trước khi điền, rồi đính kèm tài liệu chứng minh vào hồ sơ nháp.</p>
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-slate-300">Tài liệu đại diện hoặc ủy quyền</label>
        <input
          id={inputId}
          type="file"
          accept=".pdf,.jpeg,.jpg,.png,application/pdf,image/jpeg,image/png"
          className="block max-w-full rounded-md text-sm text-slate-200 file:mr-2 file:rounded-md file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500"
          disabled={state.status === 'reading'}
          onChange={(event) => { setFile(event.target.files?.[0] ?? null); setState({ status: 'idle' }); setApplied({}); }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => void read()} disabled={!file || state.status === 'reading'}>Nhận dạng chữ</Button>
        {state.status === 'reading' && <Button type="button" size="sm" variant="outline" onClick={cancel}>Dừng nhận dạng</Button>}
      </div>
      {state.status === 'reading' && (
        <p role="status" className="text-xs text-slate-300">{state.progress ? `Đang đọc trang ${state.progress.page}/${state.progress.pages}${state.progress.fraction === null ? '' : ` (${Math.round(state.progress.fraction * 100)}%)`}` : 'Đang chuẩn bị bộ nhận dạng tiếng Việt…'}</p>
      )}
      {state.status === 'error' && <p role="alert" className="text-sm text-rose-300">{state.message}</p>}
      {state.status === 'ready' && (
        <>
          {suggestions.length ? (
            <ul aria-label="Thông tin đọc được từ tài liệu" className="space-y-2">
              {suggestions.map(({ field, value, source, page }) => (
                <li key={`${field}:${value}`} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm">
                  <div className="min-w-0 break-words">
                    <p className="font-medium text-slate-100">{fields[field].label} · {value}</p>
                    <p className="text-xs text-slate-300">Trang {page} · {source}</p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => { onApply(field, value); setApplied((current) => ({ ...current, [field]: value })); }}>
                    {applied[field] === value ? 'Điền lại' : 'Điền vào hồ sơ'}
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p role="status" className="text-sm text-slate-300">Chưa tìm được giá trị gắn với trường trên hồ sơ. Bạn có thể đối chiếu văn bản nhận dạng và nhập tay.</p>}
          <details className="space-y-2 text-sm text-slate-200">
            <summary className="cursor-pointer">Xem văn bản đã nhận dạng</summary>
            {state.pages.map(({ page, text }) => (
              <div key={page} className="space-y-1 rounded-lg bg-slate-900 p-3">
                <p className="font-medium">Trang {page}</p>
                <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-300">{text || 'Không đọc được chữ ở trang này.'}</pre>
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
