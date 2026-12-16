import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, LoadError, LoadingRows, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { segmentClass, segmentListClass } from '@/components/ui/styles';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { dossierStatusLabels, dossierStatusVariant, formatDate } from '@/lib/format';
import type { RetentionView } from '@/types/archive';

const views: { key: RetentionView; label: string; empty: string }[] = [
  { key: 'due', label: 'Đến hạn tiêu hủy', empty: 'Không có hồ sơ nào hết thời hạn lưu trữ.' },
  { key: 'proposed', label: 'Chờ duyệt', empty: 'Không có đề xuất tiêu hủy nào chờ duyệt.' },
  { key: 'held', label: 'Đang phong tỏa', empty: 'Không có hồ sơ nào bị phong tỏa.' },
  { key: 'disposed', label: 'Đã tiêu hủy', empty: 'Chưa tiêu hủy hồ sơ nào.' },
  { key: 'all', label: 'Tất cả hồ sơ lưu trữ', empty: 'Chưa có hồ sơ lưu trữ.' },
];

/** Archived dossiers by retention: due for disposal, awaiting approval, under legal hold, disposed. */
export default function RetentionPage() {
  const { isAdmin } = usePermission();
  const [params, setParams] = useSearchParams();
  const view = (views.find((v) => v.key === params.get('view'))?.key ?? (isAdmin ? 'proposed' : 'due')) as RetentionView;
  const rows = useQuery({ queryKey: ['retention-list', view], queryFn: () => archiveApi.retention(view) });
  const current = views.find((v) => v.key === view)!;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader title="Thời hạn lưu trữ" description="Hồ sơ hết thời hạn lưu trữ được kiểm soát viên đề xuất tiêu hủy, quản trị viên (người khác) duyệt. Hồ sơ phong tỏa không được tiêu hủy." />
      <div className={segmentListClass}>
        {views.map((v) => (
          <button key={v.key} type="button" aria-pressed={v.key === view} className={segmentClass(v.key === view)} onClick={() => setParams({ view: v.key })}>{v.label}</button>
        ))}
      </div>
      <Card>
        <CardHeader><h2 className="font-semibold text-slate-900 dark:text-white">{current.label}</h2></CardHeader>
        {rows.isLoading ? <LoadingRows /> : rows.isError ? <LoadError error={rows.error} onRetry={() => void rows.refetch()} /> : rows.data?.length ? (
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Hồ sơ</th>{isAdmin && <th className={thClass}>Chi nhánh</th>}<th className={thClass}>Lưu trữ</th><th className={thClass}>Lưu đến</th><th className={thClass}>Tình trạng</th></tr></thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={r.dossierId} className={rowClass}>
                  <td className={tdClass} data-label="Hồ sơ">
                    <Link to={`/dossiers/${r.dossierId}`} className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">{r.code}</Link>
                    <p className="text-xs text-slate-500">{r.title} · {r.customerName}</p>
                  </td>
                  {isAdmin && <td className={tdClass} data-label="Chi nhánh">{r.branchCode}</td>}
                  <td className={tdClass} data-label="Lưu trữ">{formatDate(r.archivedAt)}</td>
                  <td className={tdClass} data-label="Lưu đến">{r.retentionUntil ? formatDate(r.retentionUntil) : 'Vĩnh viễn'}</td>
                  <td className={tdClass} data-label="Tình trạng">
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={dossierStatusVariant[r.status]}>{dossierStatusLabels[r.status]}</Badge>
                      {r.due && <Badge variant="amber">Hết hạn</Badge>}
                      {r.legalHold && <Badge variant="rose">Phong tỏa</Badge>}
                      {r.proposal && <Badge variant="indigo">Chờ duyệt tiêu hủy</Badge>}
                    </div>
                    {r.proposal && <p className="text-xs text-slate-500 mt-1">{r.proposal.proposedByName}: {r.proposal.reason}</p>}
                    {r.legalHold && r.legalHoldReason && <p className="text-xs text-slate-500 mt-1">{r.legalHoldReason}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <EmptyState title={current.empty} />}
      </Card>
    </div>
  );
}
