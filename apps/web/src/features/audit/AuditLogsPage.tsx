import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Form';
import { EmptyState, LoadError, LoadingRows, PageHeader, Pagination, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { usePermission } from '@/hooks/usePermission';
import { useDebounced } from '@/hooks/useDebounced';
import { archiveApi, downloadUrl } from '@/lib/archiveApi';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { auditActionLabels, formatDateTime } from '@/lib/format';
import { IntegrityCard } from './IntegrityCard';

export default function AuditLogsPage() {
  const [params, setParams] = useSearchParams();
  const { isAdmin } = usePermission();
  const get = (k: string) => params.get(k) ?? '';
  const username = useDebounced(get('username'));
  const page = Number(get('page') || 0);
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches, enabled: isAdmin });
  const filters = { action: get('action'), username, from: get('from'), to: get('to'), branchId: get('branchId'), page, size: 30 };
  const list = useQuery({ queryKey: ['audit', filters], queryFn: () => archiveApi.auditLogs(filters), placeholderData: keepPreviousData });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Nhật ký thao tác" description={isAdmin ? 'Toàn bộ thao tác trong hệ thống.' : 'Thao tác của người dùng thuộc chi nhánh bạn.'}
        actions={list.data?.total ? <DownloadLink href={downloadUrl('/api/v1/audit-logs/export.xlsx', { ...filters, page: undefined, size: undefined })}>Xuất Excel</DownloadLink> : undefined} />
      {isAdmin && <IntegrityCard />}
      <Card>
        <div className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 border-b border-slate-100 dark:border-slate-800">
          <Select label="Thao tác" value={get('action')} onChange={(e) => set('action', e.target.value)}>
            <option value="">Tất cả</option>
            {Object.entries(auditActionLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input label="Người thực hiện" value={get('username')} placeholder="demo.staff" onChange={(e) => set('username', e.target.value)} />
          <Input label="Từ ngày" type="date" value={get('from')} onChange={(e) => set('from', e.target.value)} />
          <Input label="Đến ngày" type="date" value={get('to')} onChange={(e) => set('to', e.target.value)} />
          {isAdmin && (
            <Select label="Chi nhánh" value={get('branchId')} onChange={(e) => set('branchId', e.target.value)}>
              <option value="">Tất cả</option>
              {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
            </Select>
          )}
        </div>
        {list.isLoading ? <LoadingRows /> : list.isError ? <LoadError error={list.error} onRetry={() => void list.refetch()} /> : list.data && list.data.items.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead><tr>
                  <th className={thClass}>Thời gian</th><th className={thClass}>Người thực hiện</th><th className={thClass}>Thao tác</th>
                  <th className={thClass}>Chi tiết</th><th className={thClass}>Địa chỉ IP</th>
                </tr></thead>
                <tbody>
                  {list.data.items.map((e) => (
                    <tr key={e.id} className={rowClass}>
                      <td className={`${tdClass} whitespace-nowrap`} data-label="Thời gian">{formatDateTime(e.at)}</td>
                      <td className={tdClass} data-label="Người thực hiện">{e.username ?? '—'}{e.branchCode && <span className="text-xs text-slate-500"> · {e.branchCode}</span>}</td>
                      <td className={tdClass} data-label="Thao tác"><span className={e.action === 'LOGIN_FAILED' || e.action === 'DOCUMENT_DELETED' ? 'text-rose-600 font-semibold' : 'font-semibold'}>{auditActionLabels[e.action] ?? e.action}</span></td>
                      <td className={tdClass} data-label="Chi tiết">{e.detail ?? '—'}</td>
                      <td className={`${tdClass} font-mono text-xs`} data-label="Địa chỉ IP">{e.ipAddress ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={list.data.page} size={list.data.size} total={list.data.total} onChange={(p) => set('page', String(p))} />
          </>
        ) : <EmptyState title="Không có bản ghi" />}
      </Card>
    </div>
  );
}
