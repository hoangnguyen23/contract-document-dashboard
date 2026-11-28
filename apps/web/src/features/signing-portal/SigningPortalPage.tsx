import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { PortalSigning } from './PortalSigning';
import { portalApi, PortalProblem, portalError, type PortalRequest, type PortalStatus } from './portalApi';

type Screen = { kind: 'exchange' | 'loading' } | { kind: 'request'; request: PortalRequest } | { kind: 'receipt'; receipt: PortalStatus } | { kind: 'unavailable'; message: string };

async function loadScreen(signal: AbortSignal): Promise<Screen> {
  const status = await portalApi.status(signal);
  if (status.status === 'SUBMITTED' && status.evidenceFileId) return { kind: 'receipt', receipt: status };
  if (status.status !== 'REDEEMED') return { kind: 'unavailable', message: 'Yêu cầu ký không còn khả dụng. Liên hệ nhân viên phụ trách hợp đồng.' };
  const request = await portalApi.request(signal);
  if (request.inviteId !== status.inviteId) throw new Error('Invitation session changed');
  return { kind: 'request', request };
}

const scanMessage = {
  SCANNING: 'Hệ thống đang quét an toàn bản ký.',
  CLEAN: 'Bản ký đã quét an toàn và chờ xử lý theo quy trình xác minh.',
  INFECTED: 'Bản ký không qua kiểm tra an toàn. Liên hệ nhân viên phụ trách hợp đồng.',
  SCAN_FAILED: 'Chưa quét được bản ký. Liên hệ nhân viên phụ trách hợp đồng.',
  DISPOSED: 'Tệp bản ký đã được xử lý theo chính sách lưu trữ.',
};

function Receipt({ initial }: { initial: PortalStatus }) {
  const [receipt, setReceipt] = useState(initial);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [checking, setChecking] = useState(false);
  const { inviteId, evidenceFileId, scanState } = receipt;
  const waiting = !scanState || scanState === 'SCANNING';

  useEffect(() => {
    if (!waiting && refresh === 0) return;
    const controller = new AbortController();
    async function check() {
      setChecking(true);
      try {
        const current = await portalApi.status(controller.signal);
        if (controller.signal.aborted) return;
        if (current.inviteId !== inviteId || current.status !== 'SUBMITTED' || current.evidenceFileId !== evidenceFileId) throw new Error('Receipt binding mismatch');
        setReceipt(current);
        setError('');
        setRefresh(0);
        if (!current.scanState || current.scanState === 'SCANNING') timer = window.setTimeout(() => void check(), 4_000);
      } catch (failure) {
        if (!controller.signal.aborted) setError(portalError(failure, 'Chưa cập nhật được trạng thái quét.'));
      } finally {
        if (!controller.signal.aborted) setChecking(false);
      }
    }
    let timer = window.setTimeout(() => void check(), refresh ? 0 : 4_000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [inviteId, evidenceFileId, waiting, refresh]);

  return <section className="space-y-3 rounded-xl border border-slate-200 p-5" aria-labelledby="portal-receipt">
    <h2 id="portal-receipt" className="text-lg font-semibold">Đã tiếp nhận bản ký</h2>
    <p role="status">{scanState ? scanMessage[scanState] : 'Đang chờ cập nhật kết quả quét.'}</p>
    <p className="break-all text-sm text-slate-600">Mã tài liệu {evidenceFileId}</p>
    <p className="text-sm text-slate-600">Hợp đồng còn qua bước kiểm tra bằng chứng và thẩm quyền trước khi có thể có hiệu lực.</p>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {waiting && <Button type="button" variant="outline" isLoading={checking} onClick={() => setRefresh(current => current + 1)}>Cập nhật trạng thái</Button>}
  </section>;
}

export function SigningPortalPage({ initialToken, invalidLink }: { initialToken: string | null; invalidLink: boolean }) {
  const secure = window.location.protocol === 'https:' && !!window.crypto?.subtle && window.isSecureContext;
  const [token, setToken] = useState(initialToken);
  const [screen, setScreen] = useState<Screen>(() => secure && !invalidLink ? { kind: initialToken ? 'exchange' : 'loading' } : {
    kind: 'unavailable', message: secure ? 'Liên kết ký không hợp lệ. Hãy mở đúng liên kết do nhân viên phụ trách cung cấp.' : 'Mở cổng ký qua địa chỉ HTTPS đã được cung cấp.',
  });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef<AbortController | null>(null);

  function load(signal: AbortSignal) {
    return loadScreen(signal)
      .then(next => { if (!signal.aborted) setScreen(next); })
      .catch((failure: unknown) => {
        if (signal.aborted) return;
        const missingSession = failure instanceof PortalProblem && failure.status === 401;
        setScreen({ kind: 'unavailable', message: missingSession ? 'Không có phiên ký đang hoạt động. Hãy mở lời mời của bạn hoặc liên hệ nhân viên phụ trách.' : portalError(failure, 'Không thể tải yêu cầu ký.') });
      });
  }

  useEffect(() => {
    function reloadFromCache(event: PageTransitionEvent) { if (event.persisted) window.location.reload(); }
    window.addEventListener('pageshow', reloadFromCache);
    return () => { operation.current?.abort(); window.removeEventListener('pageshow', reloadFromCache); };
  }, []);

  useEffect(() => {
    if (!secure || invalidLink || initialToken) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [secure, invalidLink, initialToken]);

  async function restore() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setScreen({ kind: 'loading' });
    try { await load(controller.signal); }
    finally { if (operation.current === controller) operation.current = null; }
  }

  async function exchange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !/^\d{8}$/.test(code) || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    try {
      const session = await portalApi.exchange(token, code, controller.signal);
      if (controller.signal.aborted) return;
      setToken(null);
      setCode('');
      const request = await portalApi.request(controller.signal);
      if (controller.signal.aborted) return;
      if (session.csrfToken !== request.csrfToken) throw new Error('Session mismatch');
      setScreen({ kind: 'request', request });
    } catch (failure) {
      if (controller.signal.aborted) return;
      const detail = portalError(failure, 'Chưa xác nhận được lời mời. Kiểm tra kết nối và thử lại.');
      setCode('');
      if (failure instanceof PortalProblem && [409, 429].includes(failure.status)) {
        setToken(null);
        setScreen({ kind: 'unavailable', message: detail });
      } else {
        setError(detail);
      }
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <main className="min-h-dvh bg-slate-100 p-4 text-slate-900 sm:p-8">
    <div className="mx-auto max-w-4xl space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      <header className="space-y-1 border-b border-slate-200 pb-5">
        <h1 className="text-xl font-semibold sm:text-2xl">Cổng ký hợp đồng doanh nghiệp</h1>
      </header>
      {screen.kind === 'loading' && <p role="status">Đang kiểm tra phiên ký…</p>}
      {screen.kind === 'unavailable' && <p role="alert">{screen.message}</p>}
      {screen.kind === 'exchange' && <form className="max-w-md space-y-4" onSubmit={exchange} autoComplete="off">
        <p className="text-sm text-slate-700">Nhập mã 8 chữ số đã nhận qua kênh riêng với liên kết mời.</p>
        <label className="block text-sm font-medium">Mã xác nhận
          <input type="text" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required disabled={!token || busy} value={code} onChange={event => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 8))} className="mt-2 block w-full rounded-lg border border-slate-300 p-3 text-lg tracking-widest focus-visible:outline-indigo-600" />
        </label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {token ? <Button type="submit" isLoading={busy} disabled={code.length !== 8}>Xác nhận lời mời</Button> : <Button type="button" isLoading={busy} onClick={() => void restore()}>Tải phiên ký</Button>}
      </form>}
      {screen.kind === 'request' && <PortalSigning request={screen.request} onSubmitted={receipt => setScreen({ kind: 'receipt', receipt })} onRestore={() => void restore()} />}
      {screen.kind === 'receipt' && <Receipt key={screen.receipt.inviteId} initial={screen.receipt} />}
      {screen.kind === 'unavailable' && secure && !invalidLink && !token && <Button type="button" variant="outline" onClick={() => void restore()}>Kiểm tra lại</Button>}
    </div>
  </main>;
}
