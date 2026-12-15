import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Form';
import { EmptyState, LoadError, LoadingRows, PageHeader, Pagination, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { usePermission } from '@/hooks/usePermission';
import { useDebounced } from '@/hooks/useDebounced';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import { CustomerForm } from './CustomerForm';

export default function CustomersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { isAdmin } = usePermission();
  const [creating, setCreating] = useState(false);
  const qInput = params.get('q') ?? '';
  const branchId = params.get('branchId') ?? '';
  const page = Number(params.get('page') ?? 0);
  const q = useDebounced(qInput);
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches, enabled: isAdmin });
  const list = useQuery({
    queryKey: ['customers', { q, branchId, page }],
    queryFn: () => archiveApi.customers({ q, branchId, page, size: 20 }),
    placeholderData: keepPreviousData,
  });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Khách hàng" description="Doanh nghiệp có hồ sơ lưu trữ tại ngân hàng."
        actions={<Button onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> Thêm khách hàng</Button>} />
      <Card>
        <div className="p-4 grid gap-3 sm:grid-cols-[1fr_240px] border-b border-slate-100 dark:border-slate-800">
          <Input icon={<Search className="w-4 h-4" />} placeholder="Tìm theo tên hoặc mã số thuế" value={qInput} onChange={(e) => set('q', e.target.value)} aria-label="Tìm khách hàng" />
          {isAdmin && (
            <Select value={branchId} onChange={(e) => set('branchId', e.target.value)} aria-label="Chi nhánh">
              <option value="">Tất cả chi nhánh</option>
              {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
            </Select>
          )}
        </div>
        {list.isLoading ? <LoadingRows /> : list.isError ? <LoadError error={list.error} onRetry={() => void list.refetch()} /> : list.data && list.data.items.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead><tr>
                  <th className={thClass}>Doanh nghiệp</th><th className={thClass}>Mã số thuế</th><th className={thClass}>Liên hệ</th>
                  <th className={thClass}>Chi nhánh</th><th className={thClass}>Hồ sơ / Tài liệu</th><th className={thClass}>Cập nhật</th>
                </tr></thead>
                <tbody>
                  {list.data.items.map((c) => (
                    <tr key={c.id} className={`${rowClass} cursor-pointer`} onClick={() => navigate(`/customers/${c.id}`)}>
                      <td className={tdClass} data-label="Doanh nghiệp"><span className="font-semibold text-slate-900 dark:text-white">{c.name}</span>
                        {c.address && <p className="text-xs text-slate-500">{c.address}</p>}</td>
                      <td className={`${tdClass} font-mono`} data-label="Mã số thuế">{c.taxCode}</td>
                      <td className={tdClass} data-label="Liên hệ">{c.contactName ?? '—'}{c.contactPhone && <p className="text-xs text-slate-500">{c.contactPhone}</p>}</td>
                      <td className={tdClass} data-label="Chi nhánh">{c.branchCode}</td>
                      <td className={tdClass} data-label="Hồ sơ / Tài liệu">{c.dossierCount} / {c.documentCount}</td>
                      <td className={tdClass} data-label="Cập nhật">{formatDateTime(c.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={list.data.page} size={list.data.size} total={list.data.total} onChange={(p) => set('page', String(p))} />
          </>
        ) : <EmptyState title="Chưa có khách hàng" hint={q ? 'Không có kết quả cho từ khóa này.' : 'Bấm "Thêm khách hàng" để bắt đầu.'} />}
      </Card>
      <CustomerForm open={creating} onClose={() => setCreating(false)} onSaved={(c) => navigate(`/customers/${c.id}`)} />
    </div>
  );
}
