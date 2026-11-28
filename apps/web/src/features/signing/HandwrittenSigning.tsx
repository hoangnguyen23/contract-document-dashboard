import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api';
import { formatApiError, generateIdempotencyKey } from '@/lib/apiUtils';
import type { Contract, StoredFile } from '@/types/business';
import { createHandwrittenPdf, loadSigningSource, uploadHandwrittenCopy, type SigningSource } from './handwrittenApi';
import { SignaturePad } from './SignaturePad';

const scannerLabels: Record<StoredFile['state'], string> = {
  SCANNING: 'Đang quét',
  CLEAN: 'Đã qua quét mã độc',
  INFECTED: 'Phát hiện mã độc',
  SCAN_FAILED: 'Quét thất bại',
  DISPOSED: 'Đã xử lý theo chính sách lưu trữ',
};

function PdfPreview({ blob, title }: { blob: Blob; title: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  if (!url) return null;
  return (
    <div className="space-y-2">
      <object data={url} type="application/pdf" aria-label={title} className="h-60 w-full rounded-lg border border-slate-700 sm:h-80">
        <p>Thiết bị này không hiển thị PDF trong trang. Mở bản PDF bằng liên kết bên dưới.</p>
      </object>
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block rounded text-sm text-indigo-300 underline focus-visible:outline">{title} trong thẻ mới</a>
    </div>
  );
}

interface Draft {
  file: File;
  key: string;
}

export function HandwrittenSigning({ contract, onCloseGuard }: { contract: Contract; onCloseGuard?: (dirty: boolean) => void }) {
  const [source, setSource] = useState<SigningSource | null>(null);
  const [sourcePdf, setSourcePdf] = useState<Blob | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [receipt, setReceipt] = useState<StoredFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [hasInk, setHasInk] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const sourceRequest = useRef<AbortController | null>(null);
  const commandRunning = useRef(false);
  useEffect(() => () => sourceRequest.current?.abort(), []);
  useEffect(() => {
    onCloseGuard?.((hasInk || !!draft || busy) && !receipt);
    return () => onCloseGuard?.(false);
  }, [hasInk, draft, busy, receipt, onCloseGuard]);
  const scan = useQuery<StoredFile>({
    queryKey: ['handwritten-copy-scan', contract.id, receipt?.id],
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<StoredFile>(`/api/v1/files/${encodeURIComponent(receipt!.id)}`, { signal });
      if (data.id !== receipt!.id || data.targetId !== contract.id || data.targetKind !== 'CONTRACT') {
        throw new Error('Tài liệu trả về không khớp bản ký vừa lưu.');
      }
      return data;
    },
    enabled: !!receipt,
    retry: false,
    refetchInterval: query => {
      if (query.state.error) return false;
      const state = query.state.data?.state ?? receipt?.state;
      return state === 'SCANNING' ? 3000 : false;
    },
  });

  async function loadSource() {
    if (commandRunning.current) return;
    commandRunning.current = true;
    const controller = new AbortController();
    sourceRequest.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const loaded = await loadSigningSource(contract.id, controller.signal);
      if (controller.signal.aborted) return;
      setSource(loaded);
      setSourcePdf(new Blob([loaded.bytes], { type: 'application/pdf' }));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(formatApiError(error).message);
    } finally {
      commandRunning.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function clearInk() {
    const pad = canvas.current;
    if (pad) pad.getContext('2d')?.clearRect(0, 0, pad.width, pad.height);
    setHasInk(false);
    setMessage('');
  }

  async function prepare() {
    const pad = canvas.current;
    if (!pad || !source || !hasInk || commandRunning.current) return;
    commandRunning.current = true;
    setBusy(true);
    setMessage('');
    try {
      const png = await new Promise<Blob>((resolve, reject) => {
        pad.toBlob(blob => blob ? resolve(blob) : reject(new Error('Không thể lưu nét ký trên thiết bị này.')), 'image/png');
      });
      const file = await createHandwrittenPdf(source, await png.arrayBuffer());
      setDraft({ file, key: generateIdempotencyKey() });
      setAccepted(false);
    } catch (error) {
      setMessage(formatApiError(error).message);
    } finally {
      commandRunning.current = false;
      setBusy(false);
    }
  }

  async function upload() {
    if (!accepted || !source || !draft || commandRunning.current || receipt) return;
    commandRunning.current = true;
    setBusy(true);
    setMessage('');
    try {
      setReceipt(await uploadHandwrittenCopy(source, draft.file, draft.key));
    } catch (error) {
      setMessage(`${formatApiError(error).message} Bạn có thể gửi lại chính bản PDF hiện tại hoặc kiểm tra danh sách tài liệu trước khi làm bản mới.`);
    } finally {
      commandRunning.current = false;
      setBusy(false);
    }
  }

  if (!contract.allowedActions.includes('SIGN') || contract.state !== 'PREPARED' || !contract.approvedArtifactId || !contract.approvedArtifactHash) return null;
  const currentReceipt = scan.data ?? receipt;
  const sourceChanged = source && (source.artifactId !== contract.approvedArtifactId || source.artifactHash !== contract.approvedArtifactHash);
  return (
    <section className="space-y-4 rounded-xl border border-slate-700 bg-slate-950/60 p-4" aria-label="Ký tay lên PDF hợp đồng">
      <div>
        <h4 className="font-semibold text-slate-100">Ký tay lên PDF hợp đồng</h4>
        <p className="mt-1 text-sm text-slate-400">Mở bản đã duyệt, ký trên màn hình rồi lưu bản PDF kèm trang chữ ký để kiểm soát viên đối chiếu.</p>
      </div>
      {!source && <Button type="button" size="sm" disabled={busy} onClick={loadSource}>{busy ? 'Đang mở PDF…' : 'Mở bản PDF đã duyệt'}</Button>}
      {sourceChanged && <p role="alert" className="text-sm text-amber-200">Bản PDF đã duyệt đã thay đổi. Đóng và mở lại phần ký để lấy đúng bản hiện tại.</p>}
      {sourcePdf && !draft && <PdfPreview blob={sourcePdf} title="Mở PDF đã duyệt" />}
      {source && !draft && (
        <div className="space-y-2">
          <SignaturePad canvas={canvas} disabled={busy || !!sourceChanged} onInk={() => setHasInk(true)} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={!hasInk || busy} onClick={clearInk}>Xóa nét ký</Button>
            <Button type="button" size="sm" disabled={!hasInk || busy || !!sourceChanged} onClick={prepare}>{busy ? 'Đang tạo PDF…' : 'Xem bản PDF có chữ ký'}</Button>
          </div>
        </div>
      )}
      {draft && <PdfPreview blob={draft.file} title="Mở PDF có chữ ký" />}
      {draft && !receipt && (
        <>
          <label className="flex items-start gap-2 text-sm text-slate-200">
            <input type="checkbox" className="mt-1" checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)} />
            <span>Tôi xác nhận đã kiểm tra bản PDF và đồng ý lưu nét ký trong bản này để kiểm soát viên xem xét.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => {
              if (message && !window.confirm('Nếu máy chủ đã nhận bản PDF, tài liệu đó vẫn nằm trong hợp đồng. Bạn muốn bỏ bản đang xem?')) return;
              setDraft(null); setAccepted(false); setMessage(''); setHasInk(false);
            }}>Vẽ lại</Button>
            <Button type="button" size="sm" disabled={busy || !accepted || !!sourceChanged} onClick={upload}>{busy ? 'Đang lưu…' : 'Lưu bản ký vào hợp đồng'}</Button>
          </div>
        </>
      )}
      {message && <p role="alert" className="text-sm text-rose-200">{message}</p>}
      {currentReceipt && (
        <div className="space-y-2 rounded-lg border border-slate-700 p-3 text-sm">
          <p role="status">{scannerLabels[currentReceipt.state] ?? currentReceipt.state}</p>
          <p className="break-all text-slate-400">Mã tài liệu {currentReceipt.id}</p>
          {currentReceipt.state === 'CLEAN' && <p className="text-slate-300">Có thể chọn tài liệu này khi lập hồ sơ ký. Việc xác minh người ký và thẩm quyền được thực hiện ở bước kiểm soát.</p>}
          {scan.isError && <p role="alert" className="text-amber-200">Chưa cập nhật được trạng thái quét.</p>}
          <Button type="button" variant="secondary" size="sm" disabled={scan.isFetching} onClick={() => { void scan.refetch(); }}>Cập nhật trạng thái quét</Button>
        </div>
      )}
    </section>
  );
}
