import { useEffect, useRef, useState } from 'react';
import { formatApiError } from '@/lib/apiUtils';
import type { Contract, StoredFile } from '@/types/business';
import { listSignedContractPdfs, readContractPdf, readCurrentContract } from './contractPdfAccess';
import type { PageComparison } from './pdfTextComparison';
import type { PdfSignatureResult } from './pdfSignatureIntegrity';
import { checkPdfSignatures } from './checkPdfSignatures';

const labels: Record<PageComparison['status'], string> = {
  'text-matches': 'Văn bản trùng khớp', 'text-differs': 'Phát hiện khác biệt văn bản',
  'page-added': 'Bản ký có thêm trang', 'page-removed': 'Bản ký thiếu trang',
  indeterminate: 'Không đủ văn bản để đối chiếu',
};

function Excerpts({ title, lines, count }: { title: string; lines: PageComparison['approvedExcerpts']; count?: number }) {
  return (
    <div className="space-y-2">
      <h5 className="font-semibold text-slate-200">{title}</h5>
      {lines.length ? (
        <ul className="space-y-2">
          {lines.map(item => (
            <li key={item.line} className="break-words rounded border border-slate-700 bg-slate-950/60 p-2">
              <span className="block text-xs text-slate-400">Dòng trích xuất {item.line}</span>
              {item.value}
            </li>
          ))}
        </ul>
      ) : <p className="text-slate-400">Không có đoạn trích.</p>}
      {count !== undefined && count > lines.length && <p className="text-xs text-slate-400">Hiển thị {lines.length} trong {count} dòng khác biệt.</p>}
    </div>
  );
}

function ComparisonResult({ pages, approved, signed, ocr }: { pages: PageComparison[]; approved: StoredFile; signed: StoredFile; ocr: boolean }) {
  const matched = pages.filter(page => page.status === 'text-matches').length;
  const indeterminate = pages.filter(page => page.status === 'indeterminate').length;
  const differences = pages.length - matched - indeterminate;
  return (
    <div className="space-y-3 text-sm text-slate-300" aria-live="polite">
      {ocr && <p className="text-amber-200">So sánh văn bản OCR. Hãy xem trang gốc để xác nhận khác biệt do chất lượng ảnh hoặc lỗi nhận dạng.</p>}
      <p>{matched} trang có văn bản trùng khớp · {differences} trang có khác biệt · {indeterminate} trang chưa đối chiếu được.</p>
      <dl className="space-y-1 break-all text-xs text-slate-400">
        <div><dt className="inline font-semibold">PDF đã duyệt </dt><dd className="inline">{approved.filename} · {approved.sha256}</dd></div>
        <div><dt className="inline font-semibold">Bản ký </dt><dd className="inline">{signed.filename} · {signed.sha256}</dd></div>
      </dl>
      <p className="text-xs text-slate-400">Kết quả dựa trên văn bản trích xuất và thứ tự trang. Hãy mở PDF để xem ảnh scan, nét ký và bố cục. Trang bổ sung, kể cả trang ghi nhận nét ký, chỉ được ghi nhận là khác biệt về số trang.</p>
      <ul className="max-h-80 space-y-2 overflow-y-auto">
        {pages.map(page => (
          <li key={page.page} className="rounded-lg border border-slate-700 px-3 py-2">
            {page.status === 'text-matches' || page.status === 'indeterminate' ? (
              <p className={page.status === 'indeterminate' ? 'text-amber-200' : 'text-slate-400'}>Trang {page.page} · {labels[page.status]}</p>
            ) : (
              <details>
                <summary className="cursor-pointer text-amber-200">Trang {page.page} · {labels[page.status]}{page.containsPriorityClause ? ' · Có từ khóa điều khoản cần rà soát' : ''}</summary>
                {page.orderOnly ? <p className="mt-2">Các dòng trích xuất giống nhau nhưng thứ tự khác.</p> : (
                  <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                    <Excerpts title="PDF đã duyệt" lines={page.approvedExcerpts} count={page.approvedLineCount} />
                    <Excerpts title="Bản ký" lines={page.signedExcerpts} count={page.signedLineCount} />
                  </div>
                )}
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SignatureIntegrityResult({ result, file }: { result: PdfSignatureResult; file: StoredFile }) {
  const coverage = {
    'whole-file': 'Phạm vi khai báo đến cuối tệp',
    'earlier-revision': 'Phạm vi khai báo chỉ đến phiên bản PDF trước, còn byte nằm sau mốc ký',
    unknown: 'Chưa xác định được phạm vi byte',
  };
  return <div className="space-y-2 rounded-lg border border-slate-700 p-3 text-sm text-slate-300" role="status">
    <h5 className="font-semibold text-slate-100">Kiểm tra toàn vẹn chữ ký số</h5>
    <p className="break-all text-xs">{file.filename} · SHA-256 {file.sha256}</p>
    {result.signatures.length === 0 ? <p>Không tìm thấy trường chữ ký số có dữ liệu trong PDF.</p> : <ol className="list-decimal space-y-2 pl-5">
      {result.signatures.map((item, index) => <li key={index}>
        <p className={item.status === 'match' ? 'text-slate-200' : 'text-amber-200'}>{item.detail}</p>
        <p className="text-xs text-slate-400">{coverage[item.coverage]}{item.format && ` · ${item.format}`}</p>
      </li>)}
    </ol>}
    <p className="text-xs text-slate-400">Chuỗi chứng thư, tình trạng thu hồi, dấu thời gian và thẩm quyền người ký vẫn cần xác minh riêng. Kết quả này hỗ trợ rà soát hồ sơ ký.</p>
  </div>;
}

export function ContractDocumentReview({ contract }: { contract: Contract }) {
  // Reset the selection and abort in-flight reads when the approved source changes.
  return <ReviewPanel key={`${contract.id}:${contract.approvedArtifactId}:${contract.approvedArtifactHash}`} contract={contract} />;
}

function ReviewPanel({ contract }: { contract: Contract }) {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ pages: PageComparison[]; approved: StoredFile; signed: StoredFile; ocr: boolean } | null>(null);
  const [signatureCheck, setSignatureCheck] = useState<{ result: PdfSignatureResult; file: StoredFile } | null>(null);
  const action = useRef<AbortController | null>(null);
  const temporaryUrls = useRef(new Map<string, number>());
  useEffect(() => {
    const urls = temporaryUrls.current;
    return () => {
      action.current?.abort();
      for (const [url, timer] of urls) {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  async function loadFiles(append = false) {
    action.current?.abort();
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setError('');
    if (!append) {
      setFiles(null);
      setSelected('');
      setNextCursor(null);
      setResult(null);
      setSignatureCheck(null);
    }
    try {
      const current = await readCurrentContract(contract, controller.signal);
      const page = await listSignedContractPdfs(current, append ? nextCursor : null, controller.signal);
      controller.signal.throwIfAborted();
      setFiles(previous => append ? [...(previous ?? []), ...page.items.filter(item => !previous?.some(known => known.id === item.id))] : page.items);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (!controller.signal.aborted) setError(formatApiError(cause).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function checkSignature() {
    if (!selected) return;
    action.current?.abort();
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setError('');
    setSignatureCheck(null);
    try {
      const current = await readCurrentContract(contract, controller.signal);
      const signed = await readContractPdf(current, selected, 'signed', controller.signal);
      const result = await checkPdfSignatures(signed.bytes, controller.signal);
      await readCurrentContract(current, controller.signal);
      controller.signal.throwIfAborted();
      setSignatureCheck({ result, file: signed.file });
    } catch (cause) {
      if (!controller.signal.aborted) setError(formatApiError(cause).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function compare(ocr = false) {
    if (!selected || !contract.approvedArtifactId) return;
    action.current?.abort();
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const current = await readCurrentContract(contract, controller.signal);
      const [approved, signed, parser] = await Promise.all([
        readContractPdf(current, contract.approvedArtifactId, 'approved', controller.signal),
        readContractPdf(current, selected, 'signed', controller.signal),
        import('./pdfTextComparison'),
      ]);
      const comparePdfs = ocr ? parser.compareScannedPdfs : parser.compareContractPdfs;
      const pages = await comparePdfs(approved.bytes, signed.bytes, controller.signal);
      await readCurrentContract(current, controller.signal);
      controller.signal.throwIfAborted();
      setResult({ pages, approved: approved.file, signed: signed.file, ocr });
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(formatApiError(cause).message);
        controller.abort();
        setBusy(false);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function download(kind: 'approved' | 'signed') {
    if (!result) return;
    const comparedFile = result[kind];
    action.current?.abort();
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setError('');
    try {
      const current = await readCurrentContract(contract, controller.signal);
      const checked = await readContractPdf(current, comparedFile.id, kind, controller.signal);
      if (checked.file.sha256 !== comparedFile.sha256) throw new Error('Nội dung tài liệu đã thay đổi. Đối chiếu lại trước khi tải.');
      controller.signal.throwIfAborted();
      const copy = new Uint8Array(checked.bytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${kind === 'approved' ? 'da-duyet' : 'ban-ky'}-${comparedFile.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      const urls = temporaryUrls.current;
      urls.set(url, window.setTimeout(() => { URL.revokeObjectURL(url); urls.delete(url); }, 30_000));
    } catch (cause) {
      if (!controller.signal.aborted) setError(formatApiError(cause).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (!contract.approvedArtifactId || !contract.approvedArtifactHash) return null;
  const buttonClass = 'rounded border border-slate-600 px-3 py-2 text-sm text-slate-100 hover:bg-slate-800 disabled:opacity-50';
  return (
    <section className="space-y-3 rounded-xl border border-slate-700 p-4">
      <h4 className="font-bold text-slate-100">Đối chiếu bản ký</h4>
      <button type="button" className={buttonClass} disabled={busy} onClick={() => void loadFiles()}>
        {files ? 'Làm mới bản ký' : 'Tìm bản ký để đối chiếu'}
      </button>
      {files && !files.length && <p className="text-sm text-slate-400">Chưa tìm thấy bản ký PDF sạch mà bạn có quyền đọc đầy đủ.</p>}
      {files && files.length > 0 && (
        <label className="block text-sm text-slate-300">
          Bản ký PDF
          <select className="mt-1 block w-full rounded border border-slate-600 bg-slate-900 p-2" value={selected} disabled={busy} onChange={event => { setSelected(event.target.value); setResult(null); setSignatureCheck(null); setError(''); }}>
            <option value="">Chọn một bản ký</option>
            {files.map(file => <option key={file.id} value={file.id}>{file.filename} · {file.sha256.slice(0, 12)}</option>)}
          </select>
        </label>
      )}
      {nextCursor && <button type="button" className={buttonClass} disabled={busy} onClick={() => void loadFiles(true)}>Tải thêm bản ký</button>}
      {selected && <button type="button" className={`${buttonClass} ml-2`} disabled={busy} onClick={() => void compare()}>So sánh PDF</button>}
      {selected && <button type="button" className={`${buttonClass} ml-2`} disabled={busy} onClick={() => void compare(true)}>So sánh ảnh scan bằng OCR (tối đa 5 trang mỗi bản)</button>}
      {selected && <button type="button" className={`${buttonClass} ml-2`} disabled={busy} onClick={() => void checkSignature()}>Kiểm tra chữ ký số</button>}
      {busy && <div className="flex flex-wrap items-center gap-2"><p role="status" className="text-sm text-slate-400">Đang đọc tài liệu…</p><button type="button" className={buttonClass} onClick={() => { action.current?.abort(); setBusy(false); }}>Hủy</button></div>}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {signatureCheck && <SignatureIntegrityResult {...signatureCheck} />}
      {result && (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void download('approved')}>Tải PDF đã duyệt</button>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void download('signed')}>Tải bản ký</button>
          </div>
          <ComparisonResult {...result} />
        </>
      )}
    </section>
  );
}
