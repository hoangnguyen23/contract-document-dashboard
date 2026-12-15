import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FolderPlus, Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Form';
import { EmptyState, LoadError, LoadingRows, PageHeader, Pagination } from '@/components/ui/Page';
import { cn } from '@/components/ui/Button';
import { usePermission } from '@/hooks/usePermission';
import { useDebounced } from '@/hooks/useDebounced';
import { archiveApi } from '@/lib/archiveApi';
import { dossierStatusLabels } from '@/lib/format';
import { DossierForm } from './DossierForm';
import { DossierList } from './DossierList';

const tabs = [['', 'Tất cả'], ...Object.entries(dossierStatusLabels)] as const;

export default function DossiersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { isAdmin } = usePermission();
  const [creating, setCreating] = useState(false);
  const qInput = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const branchId = params.get('branchId') ?? '';
  const page = Number(params.get('page') ?? 0);
  const q = useDebounced(qInput);
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches, enabled: isAdmin });
  const list = useQuery({
    queryKey: ['dossiers', { q, status, branchId, page }],
    queryFn: () => archiveApi.dossiers({ q, status, branchId, page, size: 20 }),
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
      <PageHeader title="Hồ sơ" description="Mỗi hồ sơ gom các tài liệu của một khách hàng cho một mục đích."
        actions={<Button onClick={() => setCreating(true)}><FolderPlus className="w-4 h-4" /> Tạo hồ sơ</Button>} />
      <Card>
        <div className="p-4 space-y-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" onClick={() => set('status', key)}
                className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold', status === key
                  ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700')}>
                {label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_240px]">
            <Input icon={<Search className="w-4 h-4" />} placeholder="Mã hồ sơ, tên hồ sơ, khách hàng hoặc mã số thuế" value={qInput} onChange={(e) => set('q', e.target.value)} aria-label="Tìm hồ sơ" />
            {isAdmin && (
              <Select value={branchId} onChange={(e) => set('branchId', e.target.value)} aria-label="Chi nhánh">
                <option value="">Tất cả chi nhánh</option>
                {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
              </Select>
            )}
          </div>
        </div>
        {list.isLoading ? <LoadingRows /> : list.isError ? <LoadError error={list.error} onRetry={() => void list.refetch()} /> : list.data && list.data.items.length > 0 ? (
          <>
            <DossierList items={list.data.items} />
            <Pagination page={list.data.page} size={list.data.size} total={list.data.total} onChange={(p) => set('page', String(p))} />
          </>
        ) : <EmptyState title="Không có hồ sơ" hint="Đổi bộ lọc hoặc tạo hồ sơ mới." />}
      </Card>
      <DossierForm open={creating} onClose={() => setCreating(false)} onSaved={(d) => navigate(`/dossiers/${d.id}`)} />
    </div>
  );
}
