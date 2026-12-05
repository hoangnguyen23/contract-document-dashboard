import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';
import type { PageResponse } from '@/types/business';
import type { IntentReply, IntentRequest, WorkIntent } from './workIntentTypes';

type DeadlineItem = {
  id: string;
  state: string;
  dueAt?: string;
  subject?: string;
  contractId?: string;
  currentDueAt?: string;
  type?: keyof typeof obligationTypes;
  currentVersion?: { terms?: { endExclusive?: string | null } } | null;
};
const obligationTypes = { NOTICE_ACK: 'Xác nhận thông báo', REMEDIATION: 'Khắc phục sự cố', TERM_REVIEW: 'Rà soát kỳ hạn', CLOSEOUT: 'Thanh lý' };
const obligationStates = { OPEN: 'Đang mở', EVIDENCE_SUBMITTED: 'Đã nộp bằng chứng', RETURNED: 'Đã trả bổ sung' };
type ObligationState = keyof typeof obligationStates;
const views = [
  { id: 'expiring-contracts', label: 'Hợp đồng sắp hết hạn trong 30 ngày', short: 'Sắp hết hạn', path: '/contracts', params: { expiring30: 'true' }, due: false },
  { id: 'overdue-reviews', label: 'Vòng duyệt đang mở và quá hạn', short: 'Duyệt quá hạn', path: '/rounds', params: { state: 'OPEN' }, due: true },
  { id: 'overdue-obligations', label: 'Nghĩa vụ quá hạn', short: 'Nghĩa vụ quá hạn', path: '/obligations', params: {}, due: true },
  { id: 'failed-notices', label: 'Thông báo phát đi thất bại', short: 'Gửi thất bại', path: '/notices', params: { state: 'FAILED' }, due: false },
  { id: 'readiness-review', label: 'Hợp đồng cần rà soát điều kiện hiệu lực', short: 'Cần rà soát hiệu lực', path: '/contracts', params: { readiness: 'REVIEW_REQUIRED' }, due: false },
] as const satisfies ReadonlyArray<{ id: WorkIntent; label: string; short: string; path: string; params: Record<string, string>; due: boolean }>;
type View = typeof views[number];
type Draft = { key: string; text: string; result?: 'working' | 'unsupported' | 'error' | WorkIntent };
const aiEnabled = import.meta.env.VITE_WORK_INBOX_AI === 'true';

function normalise(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

function matchWorkQuestion(input: string): WorkIntent | undefined {
  if (/\b(khong|chua qua han|ngoai tru)\b/.test(input)) return;
  const late = /\b(qua han|tre han|qua thoi han)\b/.test(input);
  const matches: WorkIntent[] = [];
  if (late && /\b(duyet|tham dinh)\b/.test(input)) matches.push('overdue-reviews');
  if (late && /\bnghia vu\b/.test(input)) matches.push('overdue-obligations');
  if (/\bhop dong\b/.test(input) && /\bsap het (han|hieu luc)\b/.test(input) &&
      (!/\d/.test(input) || /\b30 ngay\b/.test(input))) matches.push('expiring-contracts');
  if (/\bthong bao\b/.test(input) && /\b(gui|phat)\b/.test(input) &&
      /\b(loi|that bai)\b/.test(input)) matches.push('failed-notices');
  if (/\bra soat\b/.test(input) && /\bhieu luc\b/.test(input)) matches.push('readiness-review');
  return matches.length === 1 ? matches[0] : undefined;
}

function detailUrl(view: View, id: string) {
  const path = view.path === '/rounds' ? '/approvals' : view.path;
  return `${path}?${new URLSearchParams({ id })}`;
}

export function WorkInbox({ scope, serverTime }: { scope: string; serverTime?: string }) {
  const [params, setParams] = useSearchParams();
  const { hash, key } = useLocation();
  const title = useRef<HTMLHeadingElement>(null);
  const worker = useRef<Worker | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const requestId = useRef(0);
  const view = views.find(option => option.id === params.get('work'));
  const [draft, setDraft] = useState<Draft>();
  const currentDraft = draft?.key === key ? draft : undefined;
  const question = currentDraft?.text ?? view?.label ?? '';
  const suggestion = views.find(option => option.id === currentDraft?.result);
  const working = currentDraft?.result === 'working';
  useEffect(() => {
    if (hash === '#work-inbox-title') title.current?.focus();
  }, [hash, key]);
  useEffect(() => () => {
    window.clearTimeout(timeout.current);
    worker.current?.terminate();
    worker.current = null;
  }, [key]);

  function cancelInference() {
    requestId.current++;
    window.clearTimeout(timeout.current);
    timeout.current = undefined;
    worker.current?.terminate();
    worker.current = null;
  }

  function select(option: View) {
    cancelInference();
    setDraft(undefined);
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('work', option.id);
      return next;
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working || !question.trim()) return;
    const input = normalise(question);
    const option = views.find(candidate => [candidate.label, candidate.short].some(label => normalise(label) === input));
    if (option) { select(option); return; }
    if (!aiEnabled || typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
      setDraft({ key, text: question, result: matchWorkQuestion(input) ?? 'unsupported' });
      return;
    }
    const id = ++requestId.current;
    setDraft({ key, text: question, result: 'working' });
    let classifier: Worker;
    try {
      classifier = worker.current ?? new Worker(new URL('./workIntent.worker.ts', import.meta.url), { type: 'module' });
      worker.current = classifier;
    } catch {
      setDraft({ key, text: question, result: 'error' });
      return;
    }
    function finish(result: Draft['result']) {
      if (worker.current !== classifier || requestId.current !== id) return;
      window.clearTimeout(timeout.current);
      timeout.current = undefined;
      if (result === 'error') cancelInference();
      setDraft({ key, text: question, result });
    }
    classifier.onerror = () => finish('error');
    classifier.onmessageerror = () => finish('error');
    classifier.onmessage = (message: MessageEvent<IntentReply>) => {
      const reply = message.data;
      if (reply?.id !== id) return;
      if (reply.kind === 'suggestion' && views.some(candidate => candidate.id === reply.intent)) finish(reply.intent);
      else finish(reply.kind === 'unsupported' ? matchWorkQuestion(input) ?? 'unsupported' : 'error');
    };
    timeout.current = window.setTimeout(() => finish('error'), 120_000);
    classifier.postMessage({ id, question } satisfies IntentRequest);
  }

  return <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" aria-labelledby="work-inbox-title">
    <h3 id="work-inbox-title" ref={title} tabIndex={-1} className="mb-3 font-bold text-slate-900 dark:text-white">Việc cần theo dõi</h3>
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
      <input aria-label="Nội dung tra cứu" value={question} onChange={event => { if (working) cancelInference(); setDraft({ key, text: event.target.value }); }} maxLength={160} placeholder={aiEnabled ? 'Ví dụ “Có hồ sơ nào đã trễ hạn duyệt?”' : 'Ví dụ “Vòng duyệt đang mở và quá hạn”'} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700" />
      <button type="submit" disabled={working || !question.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Tra cứu</button>
    </form>
    <div className="mt-3 flex flex-wrap gap-2" aria-label="Tra cứu có sẵn">
      {views.map(option => <button key={option.id} type="button" aria-pressed={view === option} onClick={() => select(option)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm aria-pressed:border-indigo-500 dark:border-slate-700">{option.short}</button>)}
    </div>
    {working && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <p role="status">Đang phân loại câu hỏi trên thiết bị. Lần đầu cần tải mô hình từ ứng dụng.</p>
      <button type="button" onClick={() => { cancelInference(); setDraft({ key, text: question }); }} className="underline">Dừng</button>
    </div>}
    {suggestion && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <p role="status">Trợ lý gợi ý mục <strong>{suggestion.label}</strong>.</p>
      <button type="button" onClick={() => select(suggestion)} className="rounded-lg border border-indigo-500 px-3 py-1.5 font-semibold">Tra cứu mục này</button>
    </div>}
    {currentDraft?.result === 'unsupported' && <p role="status" className="mt-3 text-sm text-slate-500">Chọn một mục tra cứu có sẵn để lấy đúng dữ liệu nghiệp vụ.</p>}
    {currentDraft?.result === 'error' && <p role="status" className="mt-3 text-sm text-rose-600 dark:text-rose-300">Trợ lý cục bộ chưa khả dụng. Bạn vẫn có thể chọn một mục tra cứu.</p>}
    {view && !currentDraft?.result && <SearchResults key={`${key}-${view.id}`} view={view} scope={scope} serverTime={serverTime} />}
  </section>;
}

function SearchResults({ view, scope, serverTime }: { view: View; scope: string; serverTime?: string }) {
  const [obligationState, setObligationState] = useState<ObligationState>('OPEN');
  const [pagingTime, setPagingTime] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const [previous, setPrevious] = useState<Array<string | undefined>>([]);
  const [obligationId, setObligationId] = useState<string>();
  const dueBefore = view.due ? pagingTime ?? serverTime : undefined;
  const obligations = view.path === '/obligations';
  const result = useQuery({
    queryKey: ['work-inbox', scope, view.id, dueBefore, obligations ? obligationState : null, cursor],
    enabled: !view.due || !!dueBefore,
    retry: false,
    queryFn: async ({ signal }) => {
      const params = { ...view.params, ...(obligations ? { state: obligationState } : {}), limit: 20, cursor, dueBefore };
      const response = await apiClient.get<PageResponse<DeadlineItem>>(`/api/v1${view.path}`, { params, signal });
      return response.data;
    },
  });

  function reset() {
    setPagingTime(undefined);
    setPrevious([]);
    setCursor(undefined);
    setObligationId(undefined);
  }

  function goBack() {
    setObligationId(undefined);
    setCursor(previous.at(-1));
    setPrevious(previous.slice(0, -1));
  }

  function goForward() {
    if (!result.data?.nextCursor) return;
    setPagingTime(dueBefore);
    setObligationId(undefined);
    setPrevious([...previous, cursor]);
    setCursor(result.data.nextCursor);
  }

  function refresh() {
    if (!cursor && (!view.due || dueBefore === serverTime)) void result.refetch();
    reset();
  }

  return <div className="mt-4 space-y-2 text-sm">
    <h4 className="font-semibold">{view.label}</h4>
    {obligations && <label className="block">Trạng thái <select value={obligationState} onChange={event => { setObligationState(event.target.value as ObligationState); reset(); }} className="ml-2 rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
      {Object.entries(obligationStates).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
    </select></label>}
    {view.due && !dueBefore && <p role="status">Cần thời điểm máy chủ để xác định quá hạn.</p>}
    {result.isFetching && <p role="status">Đang lấy dữ liệu…</p>}
    {result.isError && <p role="alert" className="text-red-500">{formatApiError(result.error).message}</p>}
    {!result.isError && result.data && <>
      <p className="text-xs text-slate-500">{dueBefore ? `Mốc kiểm tra quá hạn ${formatTime(dueBefore)}` : `Dữ liệu lúc ${formatTime(result.data.asOf)}`}</p>
      {result.data.items.length === 0 ? <p>Không có kết quả trong phạm vi bạn được xem.</p> : <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {result.data.items.map(item => {
          const deadline = item.currentDueAt ?? item.dueAt;
          const end = item.currentVersion?.terms?.endExclusive;
          return <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 break-words">
              <span>{item.subject || (item.type && obligationTypes[item.type]) || item.id}</span>
              {deadline && <span className="ml-2 text-slate-500">Hạn {formatTime(deadline)}</span>}
              {end && <span className="ml-2 text-slate-500">Hết hiệu lực từ {end}</span>}
            </div>
            {obligations ? <button type="button" aria-expanded={obligationId === item.id} className="font-medium text-indigo-500 underline" onClick={() => setObligationId(obligationId === item.id ? undefined : item.id)}>Chi tiết nghĩa vụ</button> : <Link className="font-medium text-indigo-500 underline" to={detailUrl(view, item.id)}>Mở chi tiết</Link>}
            {obligationId === item.id && <ObligationDetail id={item.id} scope={scope} />}
          </li>;
        })}
      </ul>}
    </>}
    {(result.data || result.isError) && <div className="flex flex-wrap gap-3">
      {(previous.length > 0 || result.data?.nextCursor) && <>
        <button type="button" disabled={result.isFetching || !previous.length} onClick={goBack}>Trang trước</button>
        <button type="button" disabled={result.isFetching || result.isError || !result.data?.nextCursor} onClick={goForward}>Trang tiếp</button>
      </>}
      <button type="button" disabled={result.isFetching} className="underline" onClick={refresh}>Làm mới danh sách</button>
    </div>}
  </div>;
}

function formatTime(date: string) {
  return new Date(date).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function ObligationDetail({ id, scope }: { id: string; scope: string }) {
  const detail = useQuery({
    queryKey: ['work-inbox-obligation', scope, id],
    retry: false,
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<DeadlineItem & { basisText: string; contractId: string; currentDueAt: string }>(`/api/v1/obligations/${encodeURIComponent(id)}`, { signal });
      if (data.id !== id) throw new Error('Chi tiết trả về không khớp nghĩa vụ đã chọn.');
      return data;
    },
  });
  if (detail.isError) return <p className="basis-full text-red-500" role="alert">{formatApiError(detail.error).message}</p>;
  if (!detail.data) return <p className="basis-full" role="status">Đang tải nghĩa vụ…</p>;
  const { basisText, contractId, currentDueAt, state } = detail.data;
  return <div className="basis-full space-y-1 rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
    {basisText && <p className="break-words">{basisText}</p>}
    <p>{obligationStates[state as ObligationState] ?? state} · Hạn {formatTime(currentDueAt)}</p>
    <Link className="font-medium text-indigo-500 underline" to={'/obligations?id='+id+'&contractId='+contractId}>Xử lý nghĩa vụ</Link>
    <Link className="font-medium text-indigo-500 underline" to={detailUrl(views[0], contractId)}>Mở hợp đồng liên quan</Link>
  </div>;
}
