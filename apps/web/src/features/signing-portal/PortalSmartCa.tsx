import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { portalApi, portalError, type DigitalStatus, type PortalRequest } from './portalApi';

const descriptions: Record<DigitalStatus['status'], string> = {
  UNAVAILABLE: '', NOT_STARTED: 'Ký bằng chứng thư đã được gắn với lời mời.',
  PREPARING: 'Đang kiểm tra chứng thư và chuẩn bị PDF.', STARTING: 'Đang gửi yêu cầu tới SmartCA.',
  WAITING: 'Mở ứng dụng VNPT SmartCA để kiểm tra mã tài liệu và xác nhận. Sau đó cập nhật kết quả tại đây.',
  UNKNOWN: 'Chưa xác định được kết quả. Hãy cập nhật hoặc liên hệ nhân viên phụ trách để đối soát.',
  REJECTED: 'Yêu cầu ký số chưa được chấp nhận. Liên hệ nhân viên phụ trách nếu cần cấp lại lời mời.',
  BLOCKED: 'Kết quả ký số chưa qua kiểm tra bằng chứng. Liên hệ nhân viên phụ trách hợp đồng.',
  SUBMITTED: 'Đã tiếp nhận bằng chứng ký số.', EXPIRED: 'Giao dịch đã hết hạn hoặc lời mời đã bị thu hồi.',
};

function blocksHandwriting(status: DigitalStatus['status']) {
  return ['PREPARING', 'STARTING', 'WAITING', 'UNKNOWN', 'SUBMITTED'].includes(status);
}

export function PortalSmartCa({ request, canStart, onHandwritingBlocked, onSubmitted }: {
  request: PortalRequest;
  canStart: boolean;
  onHandwritingBlocked: (blocked: boolean) => void;
  onSubmitted: () => void;
}) {
  const [state, setState] = useState<DigitalStatus>();
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const startKey = useRef<string | null>(null);
  const current = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    current.current = controller;
    void portalApi.digitalStatus(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setState(result);
      onHandwritingBlocked(blocksHandwriting(result.status));
    }).catch(failure => {
      if (!controller.signal.aborted) setError(portalError(failure, 'Chưa kiểm tra được trạng thái SmartCA.'));
    }).finally(() => {
      if (current.current === controller) current.current = null;
    });
    return () => { controller.abort(); current.current?.abort(); };
  }, [onHandwritingBlocked, request.inviteId]);

  async function command(start: boolean) {
    if (current.current || (start && (!confirmed || !canStart))) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError('');
    try {
      if (start) startKey.current ??= crypto.randomUUID();
      const result = await portalApi.digitalCommand(request, start ? { startKey: startKey.current! } : null, controller.signal);
      if (controller.signal.aborted) return;
      setState(result);
      onHandwritingBlocked(blocksHandwriting(result.status));
      if (result.status === 'SUBMITTED') onSubmitted();
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(portalError(failure, 'Chưa nhận được kết quả SmartCA. Bạn có thể cập nhật giao dịch hoặc gửi lại cùng yêu cầu.'));
        if (start) onHandwritingBlocked(true);
      }
    } finally {
      if (current.current === controller) current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if ((!state || state.status === 'UNAVAILABLE') && !error) return null;
  function start(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void command(true); }

  return <section className="space-y-3 border-t border-slate-200 pt-5" aria-labelledby="portal-smartca">
    <h2 id="portal-smartca" className="font-semibold">Ký số VNPT SmartCA · Sandbox</h2>
    {state && <p role="status" className="text-sm">{descriptions[state.status]}</p>}
    {state?.documentId && <p className="break-all text-sm">Mã tài liệu SmartCA {state.documentId}</p>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {state?.status === 'NOT_STARTED' && <form onSubmit={start} className="space-y-2">
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={confirmed} disabled={!canStart || busy} onChange={event => setConfirmed(event.target.checked)} />Tôi đã rà soát bản PDF và đồng ý gửi yêu cầu ký số sang SmartCA sandbox.</label>
      <Button type="submit" size="sm" disabled={!canStart || !confirmed} isLoading={busy}>{startKey.current ? 'Gửi lại cùng yêu cầu' : 'Yêu cầu ký số'}</Button>
    </form>}
    {(error || state && blocksHandwriting(state.status)) && <Button type="button" size="sm" variant="outline" isLoading={busy} onClick={() => void command(false)}>Cập nhật giao dịch SmartCA</Button>}
  </section>;
}
