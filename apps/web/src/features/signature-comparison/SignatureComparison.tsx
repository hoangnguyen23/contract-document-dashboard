import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatApiError } from '@/lib/apiUtils';
import type { Contract, StoredFile } from '@/types/business';
import { readContractPdf } from '@/features/document-review/contractPdfAccess';
import { SignaturePageCrop } from './SignaturePageCrop';
import {
  compareSignatureInk, isComparableSignatureFile, listReferenceContracts, listReferenceFiles, loadCurrentSample,
  readReferencePacket,
  type CurrentSignaturePacket, type PdfSample, type SignatureSide,
} from './signatureImageAnalysis';

const selectStyle = 'block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white';
const buttonStyle = 'rounded-lg border border-indigo-500 px-3 py-2 disabled:opacity-40';
const labels = { beneficiary: 'Doanh nghiệp', bank: 'Ngân hàng' };

export default function SignatureComparison({ contract, packet, files }: {
  contract: Contract;
  packet: CurrentSignaturePacket;
  files: StoredFile[];
}) {
  const [side, setSide] = useState<SignatureSide>('beneficiary');
  const [cursor, setCursor] = useState<string | null>(null);
  const [previousCursors, setPreviousCursors] = useState<(string | null)[]>([]);
  const [referenceContractId, setReferenceContractId] = useState('');
  const [referenceFileId, setReferenceFileId] = useState('');
  const [currentFileId, setCurrentFileId] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [pair, setPair] = useState<{ current: PdfSample; historical: PdfSample }>();
  const [currentInk, setCurrentInk] = useState<Uint8Array>();
  const [referenceInk, setReferenceInk] = useState<Uint8Array>();
  const [score, setScore] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  const currentFiles = files.filter(file => packet.signedCopyIds.includes(file.id) && isComparableSignatureFile(file, contract));
  const contracts = useQuery({
    queryKey: ['signature-reference-contracts', contract.id, cursor],
    queryFn: ({ signal }) => listReferenceContracts(contract, cursor, signal),
    gcTime: 0,
    retry: false,
  });
  const selection = contracts.data?.items.find(item => item.id === referenceContractId);
  const reference = useQuery({
    queryKey: ['signature-reference-files', contract.id, packet.id, side, selection?.id],
    queryFn: async ({ signal }) => {
      if (!selection) throw new Error('Cần chọn hợp đồng tham chiếu.');
      const target = await readReferencePacket(contract, selection, packet, side, signal);
      return { target, candidates: await listReferenceFiles(target, signal) };
    },
    gcTime: 0,
    enabled: !!selection,
    retry: false,
  });
  const referenceFile = reference.data?.candidates.find(file => file.id === referenceFileId);
  const currentFile = currentFiles.find(file => file.id === currentFileId);
  const canLoad = !!selection && !!currentFile && !!referenceFile && authorized && !reference.isError && !contracts.isError;

  function clearPair() {
    request.current?.abort();
    request.current = null;
    setPair(undefined);
    setCurrentInk(undefined);
    setReferenceInk(undefined);
    setScore(undefined);
    setError('');
    setBusy(false);
  }

  function changeSelection() {
    clearPair();
    setAuthorized(false);
  }

  function changePage(next: string | null) {
    setReferenceContractId('');
    setReferenceFileId('');
    setCursor(next);
    changeSelection();
  }

  async function loadPdfs() {
    if (!canLoad || !selection || !currentFile || !referenceFile || request.current) return;
    clearPair();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(new Error('Quá thời gian tải PDF để đối chiếu.')), 30_000);
    request.current = controller;
    setBusy(true);
    try {
      const target = await readReferencePacket(contract, selection, packet, side, controller.signal);
      if (!target.packet.signedCopyIds.includes(referenceFile.id)) {
        throw new Error('Bản ký cũ không còn thuộc hồ sơ ký đã xác minh.');
      }
      const current = await loadCurrentSample(contract, packet.id, currentFile.id, controller.signal);
      const historical = await readContractPdf(target.contract, referenceFile.id, 'signed', controller.signal);
      if (current.file.sha256 === historical.file.sha256) {
        throw new Error('Hai tài liệu có cùng nội dung tệp. Hãy chọn một bản ký khác.');
      }
      controller.signal.throwIfAborted();
      setPair({ current, historical });
    } catch (failure) {
      if (request.current === controller) setError(formatApiError(controller.signal.reason ?? failure).message);
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <section aria-label="Đối chiếu nét ký" className="space-y-3 rounded-lg border border-slate-700 p-3">
    <h4 className="font-semibold">Đối chiếu nét ký với hồ sơ cũ</h4>
    <p className="text-slate-300">Chọn bản ký đã xác minh cùng quan hệ khách hàng, rồi tự khoanh chữ ký trên từng PDF. Chỉ số hình dạng chỉ hỗ trợ người kiểm soát. Dữ liệu vùng nét và điểm được giữ trong lần xem này.</p>
    <div className="grid gap-2 md:grid-cols-2">
      <label>Bên ký<select className={selectStyle} value={side} disabled={busy} onChange={event => {
        setSide(event.target.value as SignatureSide);
        setReferenceFileId('');
        changeSelection();
      }}>
        <option value="beneficiary">{labels.beneficiary}</option>
        <option value="bank">{labels.bank}</option>
      </select></label>
      <label>Bản ký đang xác minh<select className={selectStyle} value={currentFileId} disabled={busy} onChange={event => {
        setCurrentFileId(event.target.value);
        changeSelection();
      }}>
        <option value="">Chọn PDF đã quét sạch</option>
        {currentFiles.map(file => <option key={file.id} value={file.id}>{file.filename}</option>)}
      </select></label>
      <label>Hợp đồng tham chiếu<select className={selectStyle} value={referenceContractId} disabled={busy || contracts.isFetching} onChange={event => {
        setReferenceContractId(event.target.value);
        setReferenceFileId('');
        changeSelection();
      }}>
        <option value="">Chọn hợp đồng cũ</option>
        {contracts.data?.items.map(item => <option key={item.id} value={item.id}>{item.id} · {new Date(item.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</option>)}
      </select></label>
      <label>PDF tham chiếu<select className={selectStyle} value={referenceFileId} disabled={busy || reference.isFetching || !reference.data} onChange={event => {
        setReferenceFileId(event.target.value);
        changeSelection();
      }}>
        <option value="">Chọn PDF từ hồ sơ đã xác minh</option>
        {reference.data?.candidates.map(file => <option key={file.id} value={file.id}>{file.filename}</option>)}
      </select></label>
    </div>
    {(previousCursors.length > 0 || !!contracts.data?.nextCursor) && <div className="flex flex-wrap gap-3">
      <button type="button" className={buttonStyle} disabled={!previousCursors.length || busy || contracts.isFetching} onClick={() => {
        changePage(previousCursors.at(-1) ?? null);
        setPreviousCursors(previousCursors.slice(0, -1));
      }}>Trang hợp đồng trước</button>
      <button type="button" className={buttonStyle} disabled={!contracts.data?.nextCursor || busy || contracts.isFetching} onClick={() => {
        setPreviousCursors([...previousCursors, cursor]);
        changePage(contracts.data?.nextCursor ?? null);
      }}>Trang hợp đồng sau</button>
    </div>}
    {(contracts.isFetching || reference.isFetching || busy) && <p role="status">Đang tải tài liệu và kiểm tra phạm vi…</p>}
    {(error || contracts.isError || reference.isError) && <p role="alert" className="text-rose-300">
      {error || formatApiError(contracts.error ?? reference.error).message}
    </p>}
    {!contracts.isError && contracts.data?.items.length === 0 && <p>Trang này chưa có hợp đồng tham chiếu phù hợp.</p>}
    {reference.data?.candidates.length === 0 && <p>Hồ sơ ký cũ chưa có PDF sạch được cấp quyền đọc đầy đủ.</p>}
    {!currentFiles.length && <p>Hồ sơ đang xác minh chưa có PDF ký sạch được cấp quyền đọc đầy đủ.</p>}
    {!!currentFile && referenceFile && reference.data && <>
      <p className="text-xs text-slate-300">Hai hồ sơ ghi tên {packet.authority[side].personName} ở bên {labels[side]}. Xác minh đây là cùng một người trước khi dùng mẫu.</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={authorized} disabled={busy} onChange={event => {
          if (!event.target.checked) clearPair();
          setAuthorized(event.target.checked);
        }} />
        <span>Tôi đã đối chiếu danh tính người ký và được phép dùng bản cũ cho lần đối chiếu này.</span>
      </label>
      {!pair && <button type="button" className={buttonStyle} disabled={!canLoad || busy} onClick={() => void loadPdfs()}>Mở hai PDF để khoanh nét ký</button>}
    </>}
    {pair && canLoad && <>
      <div className="grid gap-3 lg:grid-cols-2">
        <SignaturePageCrop sample={pair.current} label="Bản ký hiện tại" onCrop={ink => { setCurrentInk(ink); setScore(undefined); }} />
        <SignaturePageCrop sample={pair.historical} label="Bản ký tham chiếu" onCrop={ink => { setReferenceInk(ink); setScore(undefined); }} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonStyle} disabled={!currentInk || !referenceInk} onClick={() => {
          if (currentInk && referenceInk) setScore(compareSignatureInk(currentInk, referenceInk));
        }}>Tính độ tương đồng hình dạng</button>
        <button type="button" className={buttonStyle} onClick={clearPair}>Đóng hai PDF và bỏ vùng nét</button>
      </div>
      {score !== undefined && <div role="status" className="rounded-lg border border-indigo-500 p-3">
        <p className="font-semibold">Chỉ số hình dạng {score}/100</p>
        <p className="text-slate-300">Chữ, dấu hoặc vùng khoanh nhầm có thể làm đổi kết quả. Kiểm soát viên vẫn quyết định theo bằng chứng và thẩm quyền.</p>
      </div>}
    </>}
  </section>;
}
