import { FileImage, FileText } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { formatDate, formatDateTime, ocrLabels, scanLabels, scanVariant } from '@/lib/format';
import type { DocumentSummary } from '@/types/archive';
import { Highlight } from '@/components/ui/Highlight';
import { ExpiryBadge } from './DocumentViewer';
import { ReviewBadge } from './ReviewPanel';

/** Document rows; `showContext` adds the customer and dossier columns used by search. */
export function DocumentTable({ items, onOpen, showContext = true, highlight = [] }: {
  items: DocumentSummary[];
  highlight?: string[];
  onOpen: (id: string) => void;
  showContext?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead>
          <tr>
            <th className={thClass}>Tài liệu</th>
            <th className={thClass}>Loại</th>
            {showContext && <th className={thClass}>Khách hàng / Hồ sơ</th>}
            <th className={thClass}>Ngày ban hành</th>
            <th className={thClass}>Hết hạn</th>
            <th className={thClass}>Cập nhật</th>
          </tr>
        </thead>
        <tbody>
          {items.map((doc) => (
            <tr key={doc.id} className={`${rowClass} cursor-pointer`} onClick={() => onOpen(doc.id)}>
              <td className={tdClass + " min-w-[18rem]"} data-label="Tài liệu">
                <div className="flex gap-3">
                  {doc.contentType === 'application/pdf'
                    ? <span className="grid place-items-center w-8 h-8 shrink-0 rounded-lg bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-600/10 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20"><FileText className="w-4 h-4" /></span>
                    : <span className="grid place-items-center w-8 h-8 shrink-0 rounded-lg bg-sky-50 text-sky-600 ring-1 ring-inset ring-sky-600/10 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20"><FileImage className="w-4 h-4" /></span>}
                  <div className="min-w-0">
                    <button type="button" className="font-medium text-left text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 focus-visible:outline-none focus-visible:underline"><Highlight text={doc.title} words={highlight} /></button>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {doc.documentNumber && <>Số <Highlight text={doc.documentNumber} words={highlight} /> · </>}v{doc.currentVersion}
                      {doc.scanStatus !== 'CLEAN' && doc.scanStatus !== 'SKIPPED' && <Badge className="ml-2" variant={scanVariant[doc.scanStatus]}>{scanLabels[doc.scanStatus]}</Badge>}
                      {doc.ocrStatus === 'PENDING' && <Badge className="ml-2" variant="amber">{ocrLabels.PENDING}</Badge>}
                      <ReviewBadge className="ml-2" doc={doc} />
                    </p>
                    {doc.reviewStatus === 'REJECTED' && doc.reviewNote && <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">Trả lại: {doc.reviewNote}</p>}
                    {doc.tags.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{doc.tags.map((t) => <Badge key={t} variant="indigo">{t}</Badge>)}</p>}
                    {doc.snippet && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 italic line-clamp-2">“<Highlight text={doc.snippet} words={highlight} />”</p>}
                  </div>
                </div>
              </td>
              <td className={tdClass + " min-w-[8rem]"} data-label="Loại">{doc.typeName}</td>
              {showContext && (
                <td className={tdClass + " min-w-[13rem]"} data-label="Khách hàng / Hồ sơ">
                  <p className="font-medium"><Highlight text={doc.customerName} words={highlight} /></p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400"><Highlight text={doc.dossierCode} words={highlight} /> · {doc.branchCode}</p>
                </td>
              )}
              <td className={tdClass + " whitespace-nowrap"} data-label="Ngày ban hành">{formatDate(doc.issuedOn)}</td>
              <td className={tdClass + " whitespace-nowrap"} data-label="Hết hạn">
                <span className="flex flex-wrap items-center gap-1.5">{formatDate(doc.expiresOn)} <ExpiryBadge expiresOn={doc.expiresOn} /></span>
              </td>
              <td className={tdClass + " whitespace-nowrap text-slate-500 dark:text-slate-400"} data-label="Cập nhật">{formatDateTime(doc.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
