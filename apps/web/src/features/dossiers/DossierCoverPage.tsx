import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { archiveApi } from '@/lib/archiveApi';
import { dossierStatusLabels, formatDate, formatDateTime } from '@/lib/format';

/** The address a QR code on the paper folder opens: this dossier's page, behind sign-in and the branch check. */
export function dossierLink(id: string, origin = window.location.origin) {
  return `${origin}/dossiers/${id}`;
}

/**
 * A printable A4 cover for the paper folder: who the dossier belongs to, a QR code that opens it in the archive,
 * and a table of contents of the documents stored. Always printed in light colours.
 */
export default function DossierCoverPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const dossier = useQuery({ queryKey: ['dossier', id], queryFn: () => archiveApi.dossier(id) });
  const documents = useQuery({
    queryKey: ['documents', { dossierId: id, cover: true }],
    queryFn: () => archiveApi.documents({ dossierId: id, size: 100, sort: 'title' }),
  });
  const [qr, setQr] = useState<string>();
  const [printedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(dossierLink(id), { margin: 0, width: 360, errorCorrectionLevel: 'M' }).then((url) => { if (live) setQr(url); });
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    if (!dossier.data) return;
    const previous = document.title;
    // The title becomes the suggested file name when saving the cover as PDF.
    document.title = `Bìa hồ sơ ${dossier.data.code}`;
    return () => { document.title = previous; };
  }, [dossier.data]);

  if (dossier.isError) return <p className="p-8 text-center text-slate-600">Không mở được hồ sơ này hoặc bạn không có quyền xem.</p>;
  const d = dossier.data;
  const docs = documents.data?.items ?? [];

  return (
    <div className="cover-page min-h-screen bg-slate-200 py-6 print:bg-white print:py-0 text-slate-900">
      <div className="no-print max-w-[210mm] mx-auto mb-4 flex flex-wrap items-center gap-2 px-4">
        <Link to={`/dossiers/${id}`} className="inline-flex items-center gap-1 text-sm text-slate-700 hover:underline">
          <ArrowLeft className="w-4 h-4" /> Quay lại hồ sơ
        </Link>
        <p className="text-sm text-slate-600 ml-auto">Kẹp trang này lên đầu bìa hồ sơ giấy. Quét mã QR để mở hồ sơ trên hệ thống.</p>
        <Button onClick={() => window.print()} disabled={!d || !qr || documents.isLoading}><Printer className="w-4 h-4" /> In bìa</Button>
      </div>

      <article className="bg-white mx-auto w-full max-w-[210mm] min-h-[297mm] p-[14mm] shadow-lg print:shadow-none print:max-w-none print:min-h-0 print:p-0">
        {!d ? <p className="text-slate-500">Đang tải…</p> : (
          <>
            <header className="flex items-start gap-6 border-b-2 border-slate-900 pb-5">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Kho lưu trữ hồ sơ · {d.branchName}</p>
                <h1 className="mt-2 text-3xl font-bold tracking-tight font-mono">{d.code}</h1>
                <p className="mt-1 text-lg font-semibold">{d.title}</p>
                <dl className="mt-4 grid grid-cols-[8rem_minmax(0,1fr)] gap-y-1 text-sm">
                  <dt className="text-slate-500">Khách hàng</dt><dd className="font-semibold">{d.customerName}</dd>
                  <dt className="text-slate-500">Mã số thuế</dt><dd className="font-mono">{d.customerTaxCode}</dd>
                  <dt className="text-slate-500">Chi nhánh</dt><dd>{d.branchCode} · {d.branchName}</dd>
                  <dt className="text-slate-500">Trạng thái</dt><dd>{dossierStatusLabels[d.status]}</dd>
                  <dt className="text-slate-500">Lập ngày</dt><dd>{formatDate(d.createdAt)}{d.createdByName ? ` · ${d.createdByName}` : ''}</dd>
                </dl>
              </div>
              <figure className="shrink-0 text-center">
                {qr ? <img src={qr} alt={`Mã QR mở hồ sơ ${d.code}`} className="w-[42mm] h-[42mm]" /> : <div className="w-[42mm] h-[42mm] bg-slate-100" />}
                <figcaption className="mt-1 text-[10px] text-slate-500 max-w-[42mm]">Quét để mở hồ sơ (cần đăng nhập)</figcaption>
              </figure>
            </header>

            <section className="mt-6">
              <h2 className="text-sm font-bold uppercase tracking-wider">Mục lục tài liệu ({docs.length})</h2>
              {docs.length === 0 ? <p className="mt-2 text-sm text-slate-500">Hồ sơ chưa có tài liệu.</p> : (
                <table className="mt-2 w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-400 text-left">
                      <th className="py-1.5 pr-2 w-8">#</th><th className="py-1.5 pr-2">Tài liệu</th><th className="py-1.5 pr-2">Loại</th>
                      <th className="py-1.5 pr-2">Số hiệu</th><th className="py-1.5 pr-2 whitespace-nowrap">Ban hành</th>
                      <th className="py-1.5 whitespace-nowrap">Hết hạn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((doc, i) => (
                      <tr key={doc.id} className="border-b border-slate-200 align-top break-inside-avoid">
                        <td className="py-1.5 pr-2 tabular-nums">{String(i + 1).padStart(2, '0')}</td>
                        <td className="py-1.5 pr-2">{doc.title}</td>
                        <td className="py-1.5 pr-2">{doc.typeName}</td>
                        <td className="py-1.5 pr-2 font-mono text-xs">{doc.documentNumber ?? ''}</td>
                        <td className="py-1.5 pr-2 whitespace-nowrap">{doc.issuedOn ? formatDate(doc.issuedOn) : ''}</td>
                        <td className="py-1.5 whitespace-nowrap">{doc.expiresOn ? formatDate(doc.expiresOn) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <footer className="mt-8 pt-3 border-t border-slate-300 text-[11px] text-slate-500 flex flex-wrap gap-x-4">
              <span>In lúc {formatDateTime(printedAt)}{user ? ` bởi ${user.displayName}` : ''}</span>
              <span className="ml-auto">Bản điện tử là bản gốc lưu trữ; mục lục đúng tại thời điểm in.</span>
            </footer>
          </>
        )}
      </article>
    </div>
  );
}
