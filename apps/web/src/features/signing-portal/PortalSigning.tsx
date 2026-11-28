import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { SignaturePad } from '@/features/signing/SignaturePad';
import { portalApi, PortalProblem, portalError, type PortalRequest, type PortalStatus, type PortalSubmission } from './portalApi';
import { PortalSmartCa } from './PortalSmartCa';

function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) { setUrl(undefined); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

type Draft = PortalSubmission & { preview: Blob };

export function PortalSigning({ request, onSubmitted, onRestore }: {
  request: PortalRequest;
  onSubmitted: (status: PortalStatus) => void;
  onRestore: () => void;
}) {
  const documentRef = useRef<HTMLCanvasElement | null>(null);
  const operation = useRef<AbortController | null>(null);
  const [artifact, setArtifact] = useState<Blob>();
  const [hasInk, setHasInk] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [digitalPending, setDigitalPending] = useState(false);
  const artifactUrl = useObjectUrl(artifact);
  const previewUrl = useObjectUrl(draft?.preview);
  const warn = hasInk || !!draft;

  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!warn) return;
    function confirmLeave(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener('beforeunload', confirmLeave);
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, [warn]);

  async function readArtifact() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    try {
      const pdf = await portalApi.artifact(request, controller.signal);
      if (!controller.signal.aborted) setArtifact(pdf);
    } catch (failure) {
      if (!controller.signal.aborted) setError(portalError(failure, 'Không thể xác minh và mở bản PDF đã duyệt.'));
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function clear() {
    const canvas = documentRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
    setReviewed(false);
    setError('');
  }

  function prepare() {
    const canvas = documentRef.current;
    if (!canvas || !hasInk || blocked || operation.current) return;
    try {
      const png = canvas.toDataURL('image/png');
      const prefix = 'data:image/png;base64,';
      const pngBase64 = png.startsWith(prefix) ? png.slice(prefix.length) : '';
      const raw = pngBase64 && atob(pngBase64);
      if (!raw || raw.length > 512 * 1024) throw new Error('Invalid signature image');
      const bytes = Uint8Array.from(raw, value => value.charCodeAt(0));
      setReviewed(false);
      setError('');
      setDraft({ key: crypto.randomUUID(), artifactHash: request.artifactHash, pngBase64, preview: new Blob([bytes], { type: 'image/png' }) });
    } catch {
      setError('Không thể chuẩn bị hình chữ ký. Vui lòng vẽ lại nét ký.');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !reviewed || blocked || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    try {
      const status = await portalApi.submit(request, draft, controller.signal);
      if (controller.signal.aborted) return;
      onSubmitted(status);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const unknown = !(failure instanceof PortalProblem) || failure.status >= 500 || failure.code === 'IDEMPOTENCY_IN_PROGRESS';
      const needsRestore = failure instanceof PortalProblem && [401, 403, 404, 409, 412, 429].includes(failure.status) && !unknown;
      setUncertain(unknown);
      setBlocked(needsRestore);
      setError(portalError(failure, unknown ? 'Chưa xác định việc nộp chữ ký đã thành công.' : 'Chữ ký chưa được tiếp nhận. Kiểm tra lại yêu cầu trước khi thử lại.'));
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function checkSubmission() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    try {
      const status = await portalApi.status(controller.signal);
      if (controller.signal.aborted) return;
      if (status.inviteId !== request.inviteId) throw new Error('Invitation session changed');
      if (status.status === 'SUBMITTED' && status.evidenceFileId) { onSubmitted(status); return; }
      if (status.status === 'REDEEMED' && uncertain) {
        setError('Chưa thấy biên nhận. Bạn có thể gửi lại cùng yêu cầu.');
        return;
      }
      onRestore();
    } catch (failure) {
      if (!controller.signal.aborted) setError(portalError(failure, 'Chưa kiểm tra được trạng thái tiếp nhận.'));
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="space-y-6">
    <dl className="grid gap-3 rounded-xl bg-slate-100 p-4 text-sm sm:grid-cols-2">
      <div><dt className="text-slate-600">Đại diện được mời</dt><dd className="font-medium">{request.recipientName}</dd></div>
      <div><dt className="text-slate-600">Phiên ký hết hạn</dt><dd className="font-medium">{new Date(request.expiresAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (giờ Việt Nam)</dd></div>
      <div className="min-w-0 sm:col-span-2"><dt className="text-slate-600">Mã hợp đồng</dt><dd className="break-all font-mono">{request.contractId}</dd></div>
    </dl>
    <section aria-labelledby="portal-pdf" className="space-y-3">
      <h2 id="portal-pdf" className="font-semibold">Bản hợp đồng đã duyệt</h2>
      {!artifactUrl ? <Button type="button" isLoading={busy} onClick={() => void readArtifact()}>Mở PDF để rà soát</Button> : <>
        <object data={artifactUrl} type="application/pdf" aria-label="Xem bản hợp đồng đã duyệt" className="h-72 w-full rounded-lg border border-slate-200 sm:h-96">
          <p className="p-3 text-sm">Thiết bị này cần mở PDF trong thẻ mới.</p>
        </object>
        <a href={artifactUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-medium text-indigo-700 underline">Mở PDF trong thẻ mới</a>
      </>}
    </section>
    <PortalSmartCa request={request} canStart={!!artifactUrl && !hasInk && !draft && !busy && !blocked} onHandwritingBlocked={setDigitalPending} onSubmitted={onRestore} />
    {artifactUrl && !digitalPending && <section className="space-y-3 border-t border-slate-200 pt-5" aria-labelledby="portal-ink">
      <h2 id="portal-ink" className="font-semibold">Ký tay trên màn hình</h2>
      {!draft ? <>
        <SignaturePad canvas={documentRef} disabled={busy || blocked} onInk={() => setHasInk(true)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!hasInk || busy || blocked} onClick={clear}>Xóa nét ký</Button>
          <Button type="button" disabled={!hasInk || busy || blocked} onClick={prepare}>Rà soát chữ ký</Button>
        </div>
      </> : <form className="space-y-3" onSubmit={submit}>
        {previewUrl && <img src={previewUrl} alt="Nét ký vừa vẽ" width={900} height={300} className="h-auto w-full rounded-lg border border-slate-200 bg-white" />}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" required className="mt-1" checked={reviewed} disabled={busy || uncertain || blocked} onChange={event => setReviewed(event.target.checked)} />
          <span>Tôi đã rà soát bản PDF ở trên, xem lại nét ký và đồng ý nộp nét ký làm bằng chứng cho hợp đồng này.</span>
        </label>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" disabled={busy || uncertain || blocked} onClick={() => { setDraft(undefined); clear(); }}>Vẽ lại</Button>
          <Button type="submit" isLoading={busy} disabled={!reviewed || blocked}>{uncertain ? 'Gửi lại cùng yêu cầu' : 'Nộp chữ ký'}</Button>
        </div>
      </form>}
    </section>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {(blocked || uncertain) && <Button type="button" variant="outline" disabled={busy} onClick={() => void checkSubmission()}>Kiểm tra trạng thái tiếp nhận</Button>}
  </div>;
}
