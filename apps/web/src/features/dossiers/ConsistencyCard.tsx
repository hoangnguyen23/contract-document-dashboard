import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, AlertTriangle, Info, RefreshCw, ShieldCheck, Scale } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button, cn } from '@/components/ui/Button';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import type { DocumentSummary, FindingSeverity } from '@/types/archive';

const severity: Record<FindingSeverity, { icon: ReactNode; label: string; className: string }> = {
  ERROR: { icon: <AlertOctagon className="w-4 h-4 text-rose-500" />, label: 'Nghiêm trọng', className: 'border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30' },
  WARNING: { icon: <AlertTriangle className="w-4 h-4 text-amber-500" />, label: 'Cần xem', className: 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30' },
  INFO: { icon: <Info className="w-4 h-4 text-sky-500" />, label: 'Lưu ý', className: 'border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30' },
};

export function useConsistency(dossierId: string, version: string) {
  return useQuery({ queryKey: ['consistency', dossierId, version], queryFn: () => archiveApi.dossierConsistency(dossierId), staleTime: 60_000 });
}

/** Contradictions found between the dossier's documents: who signs, expired powers of attorney, capital, tax codes. */
export function ConsistencyCard({ dossierId, version, documents, onOpen }: {
  dossierId: string; version: string; documents: DocumentSummary[]; onOpen: (id: string) => void;
}) {
  const report = useConsistency(dossierId, version);
  const data = report.data;
  const titleOf = (id: string) => documents.find((d) => d.id === id)?.title ?? 'Tài liệu';
  return (
    <Card>
      <CardHeader className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Scale className="w-4 h-4 text-indigo-500" /> Đối chiếu chéo giấy tờ</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Hệ thống so người ký, người đại diện, thời hạn ủy quyền, vốn điều lệ và mã số thuế giữa các tài liệu. Đây là gợi ý để kiểm tra, không phải kết luận.
          </p>
        </div>
        <Button size="sm" variant="ghost" isLoading={report.isFetching} onClick={() => void report.refetch()} aria-label="Kiểm tra lại"><RefreshCw className="w-3.5 h-3.5" /></Button>
      </CardHeader>
      {report.isLoading && <p className="px-5 py-4 text-sm text-slate-500">Đang đối chiếu…</p>}
      {report.isError && <p className="px-5 py-4 text-sm text-rose-600">Không đối chiếu được. Hãy thử lại.</p>}
      {data && (
        <div className="px-5 py-4 space-y-3">
          {(data.facts.legalRepresentative || data.facts.charterCapital) && (
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 text-xs">
              {data.facts.legalRepresentative && <div><dt className="inline text-slate-500">Người đại diện theo ĐKKD mới nhất: </dt><dd className="inline font-semibold text-slate-800 dark:text-slate-200">{data.facts.legalRepresentative}</dd></div>}
              {data.facts.charterCapital != null && <div><dt className="inline text-slate-500">Vốn điều lệ: </dt><dd className="inline font-semibold text-slate-800 dark:text-slate-200">{data.facts.charterCapital.toLocaleString('vi-VN')} đồng</dd></div>}
              {data.facts.grantees.length > 0 && <div className="sm:col-span-2"><dt className="inline text-slate-500">Người được ủy quyền: </dt><dd className="inline font-semibold text-slate-800 dark:text-slate-200">{data.facts.grantees.join(', ')}</dd></div>}
            </dl>
          )}
          {data.findings.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300"><ShieldCheck className="w-4 h-4" /> Không thấy điểm mâu thuẫn giữa {data.documentsChecked} tài liệu.</p>
          ) : (
            <ul className="space-y-2">
              {data.findings.map((f, i) => (
                <li key={i} className={cn('rounded-lg border p-3 text-sm', severity[f.severity].className)}>
                  <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">{severity[f.severity].icon} {f.title}
                    <span className="ml-auto text-[10px] uppercase tracking-wider text-slate-500">{severity[f.severity].label}</span></p>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{f.message}</p>
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    {f.documentIds.map((id) => (
                      <button key={id} type="button" onClick={() => onOpen(id)} className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline">Mở “{titleOf(id)}”</button>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-slate-400">
            Đã đối chiếu {data.documentsChecked} tài liệu lúc {formatDateTime(data.checkedAt)}
            {data.documentsWithoutText > 0 && ` · ${data.documentsWithoutText} tài liệu chưa có nội dung chữ nên chưa đối chiếu được`}.
          </p>
        </div>
      )}
    </Card>
  );
}
