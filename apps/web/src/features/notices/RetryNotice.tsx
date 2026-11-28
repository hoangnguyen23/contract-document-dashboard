import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ActionButton } from '@/components/common/ActionGuard';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api';
import { formatApiError, generateIdempotencyKey } from '@/lib/apiUtils';
import type { Notice } from '@/types/governance';

export function RetryNotice({ notice, onRefresh, onQueued }: { notice: Notice; onRefresh: (updated: Notice) => void; onQueued: (updated: Notice) => void }) {
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const intent = useRef<{ reason: string; key: string; tag: string } | undefined>(undefined);

  async function refresh() {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    try {
      const { data } = await apiClient.get<Notice>(`/api/v1/notices/${notice.id}`);
      if (data.id !== notice.id || data.version === notice.version) throw new Error('Chưa lấy được phiên bản thông báo mới hơn.');
      onRefresh(data);
    } catch (failure) {
      setError(formatApiError(failure).message);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || stale || !reason.trim() || !notice.allowedActions.includes('RETRY')) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      intent.current ??= { reason: reason.trim(), key: generateIdempotencyKey(), tag: `"r-${notice.version}"` };
      const request = intent.current;
      const { data } = await apiClient.post<Notice>(`/api/v1/notices/${notice.id}/commands`, {
        action: 'RETRY', reason: request.reason,
      }, { headers: { 'Idempotency-Key': request.key, 'If-Match': request.tag } });
      if (data.id !== notice.id || data.state !== 'QUEUED') throw new Error('Máy chủ chưa xác nhận thông báo đã vào hàng đợi.');
      void cache.invalidateQueries({ queryKey: ['notices-list'] });
      void cache.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      void cache.invalidateQueries({ queryKey: ['work-inbox'] });
      onQueued(data);
    } catch (failure) {
      const problem = formatApiError(failure);
      setError(problem.message);
      const unknown = problem.status === 0 || problem.status >= 500 || problem.code === 'IDEMPOTENCY_IN_PROGRESS';
      setUncertain(unknown);
      setStale(problem.status === 412);
      if (!unknown) intent.current = undefined;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  if (notice.state !== 'FAILED') return null;
  return <div className="space-y-2 rounded-lg border border-slate-800 p-3">
    <ActionButton action="RETRY" allowedActions={notice.allowedActions} blockedActions={notice.blockedActions} onClick={() => setOpen(true)}>
      Thử gửi lại
    </ActionButton>
    {open && <form onSubmit={submit} className="space-y-2">
      <label className="block text-sm">Lý do đưa thông báo vào hàng đợi lại
        <textarea value={reason} onChange={event => setReason(event.target.value)} disabled={busy || uncertain || stale} required maxLength={1000} className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white" />
      </label>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {uncertain && <p role="status" className="text-sm">Chưa rõ kết quả. Lần gửi lại sẽ dùng cùng mã yêu cầu.</p>}
      {stale && <p role="status" className="text-sm">Tải lại thông báo để rà soát trước khi gửi lại.</p>}
      <div className="flex gap-2">
        {stale ? <Button type="button" size="sm" isLoading={busy} onClick={() => void refresh()}>Tải phiên bản mới</Button> : <Button type="submit" size="sm" isLoading={busy} disabled={!reason.trim()}>{uncertain ? 'Gửi lại cùng yêu cầu' : 'Xác nhận đưa vào hàng đợi'}</Button>}
        <Button type="button" size="sm" variant="secondary" disabled={busy || uncertain} onClick={() => setOpen(false)}>Đóng</Button>
      </div>
    </form>}
  </div>;
}
