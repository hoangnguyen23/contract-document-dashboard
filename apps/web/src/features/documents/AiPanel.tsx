import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCheck, Cpu, Info, Loader2, LocateFixed, ShieldX } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { archiveApi } from '@/lib/archiveApi';
import type { AiRejected, AiResult, AiSuggestion, ExtractionField } from '@/types/archive';
import { type CommonHint, type CommonKey, type Details, displayValue, levelLabels, levelVariant, unconfirmedCount } from './aiFields';

/** One AI reading of a file: in progress, done, or not possible (service off or unreachable, no text). */
export interface AiRun {
  status: 'reading' | 'done' | 'off' | 'error';
  typeCode: string;
  result?: AiResult;
  message?: string;
}

export function useExtractionStatus() {
  return useQuery({ queryKey: ['extraction-status'], queryFn: archiveApi.extractionStatus, staleTime: 30_000 });
}

export function useExtractionFields() {
  return useQuery({ queryKey: ['extraction-fields'], queryFn: archiveApi.extractionFields, staleTime: Infinity });
}

/** The detail fields of a document type, e.g. borrower, amount and rate for a contract. */
export function useDetailFields(typeCode: string): ExtractionField[] {
  const fields = useExtractionFields();
  return fields.data?.byType[typeCode] ?? [];
}

export function ConfidenceBadge({ s }: { s: AiSuggestion }) {
  return (
    <Badge variant={levelVariant[s.level]} title={s.notes.join(' ') || undefined}>
      {s.origin === 'RULE' ? 'Quy tắc gợi ý' : 'AI gợi ý'} · {s.confidence}% ({levelLabels[s.level]})
    </Badge>
  );
}

/** One line on what the AI did: reading, how long it took, or why it could not help (the rules still did). */
export function AiStatusNote({ run, onRetry }: { run?: AiRun; onRetry?: () => void }) {
  if (!run) return null;
  if (run.status === 'reading') return (
    <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" role="status">
      <Loader2 className="w-3.5 h-3.5 animate-spin" /> AI đang đọc tài liệu qua Gemini API của Google (chữ của tài liệu được gửi đi); bạn vẫn có thể nhập tiếp.
    </p>
  );
  if (run.status !== 'done' || !run.result) return (
    <p className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400" role="status">
      <Cpu className="w-3.5 h-3.5 shrink-0 mt-px" />
      <span>{run.message ?? 'Trợ lý AI không chạy'}; các ô được điền bằng quy tắc như trước.
        {onRetry && <button type="button" onClick={onRetry} className="ml-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline">Thử lại</button>}</span>
    </p>
  );
  const r = run.result;
  return (
    <p className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400" role="status">
      <Cpu className="w-3.5 h-3.5 shrink-0 mt-px text-indigo-500" />
      <span>
        AI ({r.model}, qua Gemini API của Google) đọc xong trong {(r.millis / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây:
        {' '}{r.fields.length} gợi ý{r.rejected.length > 0 && `, bỏ ${r.rejected.length} giá trị không có trong tài liệu`}.
        {' '}Bấm vào ô để xem đoạn gốc.
      </span>
    </p>
  );
}

const COMMON_LABELS: Record<CommonKey, string> = { documentNumber: 'Số hiệu', issuedOn: 'Ngày ban hành', expiresOn: 'Ngày hết hạn' };

/** What the AI said about number and dates: filled in, agreeing, or different from what the form holds (both shown). */
export function CommonHints({ hints, onUse, onKeep, onLocate }: {
  hints: Partial<Record<CommonKey, CommonHint>>;
  onUse: (key: CommonKey, value: string) => void;
  onKeep: (key: CommonKey) => void;
  onLocate: (s: AiSuggestion) => void;
}) {
  const entries = (Object.entries(hints) as [CommonKey, CommonHint][]);
  if (entries.length === 0) return null;
  return (
    <ul className="space-y-1.5" aria-label="Gợi ý của AI cho số hiệu và ngày">
      {entries.map(([key, h]) => h.kind === 'conflict' ? (
        <li key={key} className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/5 px-3 py-2 text-xs space-y-1.5">
          <p className="font-medium text-amber-800 dark:text-amber-300">{COMMON_LABELS[key]}: {h.suggestion.origin === 'RULE' ? 'gợi ý' : 'AI đọc'} khác giá trị đang có, hãy chọn một.</p>
          <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
            <span>{h.current === h.suggestion.rule ? 'Quy tắc' : 'Đang nhập'}: <b>{displayValue(h.suggestion.kind, h.current ?? '')}</b></span>
            <span className="text-slate-400">·</span>
            <button type="button" onClick={() => onLocate(h.suggestion)} className="hover:underline">{h.suggestion.origin === 'RULE' ? 'Gợi ý' : 'AI'}: <b>{h.suggestion.display}</b></button>
            <ConfidenceBadge s={h.suggestion} />
            <span className="ml-auto flex gap-1.5">
              <Button size="sm" variant="outline" onClick={() => onUse(key, h.suggestion.value)}>{h.suggestion.origin === 'RULE' ? 'Dùng gợi ý' : 'Dùng giá trị AI'}</Button>
              <Button size="sm" variant="ghost" onClick={() => onKeep(key)}>Giữ nguyên</Button>
            </span>
          </div>
        </li>
      ) : (
        <li key={key} className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <button type="button" onClick={() => onLocate(h.suggestion)}
            className="inline-flex items-center gap-1 font-medium text-indigo-700 dark:text-indigo-300 hover:underline">
            <LocateFixed className="w-3.5 h-3.5" /> {COMMON_LABELS[key]}: {h.suggestion.display}
          </button>
          {h.suggestion.origin === 'AI' && (h.kind === 'agree' || h.suggestion.agreesWithRule) ? <Badge variant="emerald">AI và quy tắc khớp</Badge> : <ConfidenceBadge s={h.suggestion} />}
          {h.suggestion.origin === 'RULE' && h.suggestion.aiDisplay && <span className="text-amber-700 dark:text-amber-400">AI đọc khác: {h.suggestion.aiDisplay}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * The details of a document type (amount, borrower, representative...). AI suggestions stay marked until a person
 * confirms or edits them, and only confirmed or typed values are saved.
 */
export function DetailsEditor({ fields, details, suggestions, rejected, onChange, onLocate, disabled }: {
  fields: ExtractionField[];
  details: Details;
  suggestions: AiSuggestion[];
  rejected: AiRejected[];
  onChange: (next: Details) => void;
  onLocate: (s: AiSuggestion | null) => void;
  disabled?: boolean;
}) {
  if (fields.length === 0) return null;
  const pending = unconfirmedCount(details);
  const byKey = Object.fromEntries(suggestions.map((s) => [s.key, s]));
  const set = (key: string, value: string, state: Details['states'][string]) =>
    onChange({ values: { ...details.values, [key]: value }, states: { ...details.states, [key]: state } });
  const confirmAll = () => onChange({ values: details.values, states: Object.fromEntries(Object.entries(details.states)
    .map(([k, s]) => [k, s === 'ai' ? 'confirmed' : s])) });
  const ownRejected = rejected.filter((r) => fields.some((f) => f.key === r.key));
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-3" aria-label="Thông tin chính">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Thông tin chính</h3>
        {pending > 0 && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={confirmAll} disabled={disabled}>
            <CheckCheck /> Xác nhận tất cả ({pending})
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => {
          const state = details.states[f.key];
          const s = byKey[f.key];
          const value = details.values[f.key] ?? '';
          const wide = f.key === 'scope' || f.key === 'collateral' || f.key === 'address' || f.key === 'term';
          return (
            <div key={f.key} className={'space-y-1 ' + (wide ? 'sm:col-span-2' : '')}>
              <div className="flex flex-wrap items-center gap-1.5 min-h-5">
                <label htmlFor={'detail-' + f.key} className="text-[13px] font-medium text-slate-700 dark:text-slate-300">{f.label}</label>
                {state === 'ai' && s && <ConfidenceBadge s={s} />}
                {state === 'confirmed' && <Badge variant="indigo"><Check className="w-3 h-3" /> Đã xác nhận</Badge>}
                {state === 'edited' && <Badge variant="slate">Tự nhập</Badge>}
              </div>
              <div className="flex gap-1.5">
                <input id={'detail-' + f.key} value={value} disabled={disabled} maxLength={500}
                  inputMode={f.kind === 'MONEY' || f.kind === 'TAX_CODE' ? 'numeric' : undefined}
                  placeholder={f.kind === 'MONEY' ? 'VD: 12.000.000.000' : f.kind === 'PERCENT' ? 'VD: 7,9%/năm' : undefined}
                  onFocus={() => onLocate(s ?? null)}
                  onChange={(e) => set(f.key, e.target.value, 'edited')}
                  className={'w-full rounded-lg border px-3 py-1.5 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 '
                    + (state === 'ai' ? 'border-indigo-300 dark:border-indigo-500/50 bg-indigo-50/40 dark:bg-indigo-500/5' : 'border-slate-300 dark:border-slate-700')} />
                {state === 'ai' && (
                  <Button size="sm" variant="outline" className="h-auto" disabled={disabled} aria-label={'Xác nhận ' + f.label}
                    onClick={() => set(f.key, value, 'confirmed')}><Check /></Button>
                )}
              </div>
              {state === 'ai' && s?.agreesWithRule === false && (
                <p className="text-[11.5px] text-amber-700 dark:text-amber-400">{s.origin === 'RULE' ? `AI đọc được: ${s.aiDisplay}` : `Quy tắc cũ đọc được: ${s.ruleDisplay}`}</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="flex items-start gap-1.5 text-[11.5px] text-slate-500 dark:text-slate-400">
        <Info className="w-3.5 h-3.5 shrink-0 mt-px" />
        AI chỉ gợi ý. Chỉ những ô bạn đã xác nhận hoặc tự nhập mới được lưu{pending > 0 ? `; còn ${pending} gợi ý chưa xác nhận` : ''}.
      </p>
      {ownRejected.length > 0 && (
        <details className="text-[11.5px] text-slate-500 dark:text-slate-400">
          <summary className="cursor-pointer select-none inline-flex items-center gap-1"><ShieldX className="w-3.5 h-3.5" /> Đã bỏ {ownRejected.length} giá trị AI đưa ra nhưng không khớp tài liệu</summary>
          <ul className="mt-1 space-y-0.5 pl-5 list-disc">
            {ownRejected.map((r) => <li key={r.key}><b>{r.label}</b>: “{r.value}” – {r.reason}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

/**
 * The text that was read from the file, with every AI value marked faintly and the chosen one marked strongly and
 * scrolled into view, so a person can check each suggestion against the document itself.
 */
export function SourceText({ text, suggestions, active, className = 'max-h-[60vh]', title }: {
  text: string;
  suggestions: AiSuggestion[];
  active: AiSuggestion | null;
  className?: string;
  title?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const parts = useMemo(() => {
    const spans = suggestions.filter((s) => s.end > s.start && s.end <= text.length)
      .filter((s) => !active || s.key === active.key || s.end <= active.start || s.start >= active.end);
    if (active && !spans.some((s) => s.key === active.key) && active.end <= text.length) spans.push(active);
    spans.sort((a, b) => a.start - b.start);
    const out: ReactNode[] = [];
    let cursor = 0;
    for (const s of spans) {
      if (s.start < cursor) continue;
      if (s.start > cursor) out.push(text.slice(cursor, s.start));
      const strong = active?.key === s.key && active.start === s.start;
      out.push(
        <mark key={s.key + s.start} data-active={strong || undefined} title={s.label}
          className={strong ? 'bg-amber-300 dark:bg-amber-400/50 text-inherit rounded-sm ring-2 ring-amber-400/70'
            : 'bg-indigo-100 dark:bg-indigo-500/20 text-inherit rounded-sm'}>
          {text.slice(s.start, s.end)}
        </mark>,
      );
      cursor = s.end;
    }
    out.push(text.slice(cursor));
    return out;
  }, [text, suggestions, active]);

  useEffect(() => {
    const mark = box.current?.querySelector<HTMLElement>('mark[data-active]');
    if (mark && box.current) box.current.scrollTo({ top: mark.offsetTop - box.current.clientHeight / 3, behavior: 'smooth' });
  }, [active]);

  return (
    <div className="space-y-1.5">
      <p className="eyebrow">{title ?? 'Nội dung tài liệu (chữ máy đọc được)'}</p>
      <div ref={box} data-testid="source-text"
        className={'relative overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words ' + className}>
        {parts}
      </div>
    </div>
  );
}
