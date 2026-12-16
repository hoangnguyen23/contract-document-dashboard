import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { RotateCcw, Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Form';
import { insightApi } from '@/lib/insightApi';
import { EmptyState, LoadError, LoadingRows, PageHeader, Pagination } from '@/components/ui/Page';
import { usePermission } from '@/hooks/usePermission';
import { useDebounced } from '@/hooks/useDebounced';
import { archiveApi, downloadUrl } from '@/lib/archiveApi';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { SavedSearches } from './SavedSearches';
import { dossierStatusLabels } from '@/lib/format';
import { DocumentTable } from '@/features/documents/DocumentTable';
import { DocumentGrid, ViewToggle, useDocumentView } from '@/features/documents/DocumentGrid';
import { queryWords } from '@/lib/text';
import { DocumentViewer } from '@/features/documents/DocumentViewer';
import { useDocumentTypes } from '@/features/documents/DocumentFields';

const FILTERS = ['q', 'typeCode', 'branchId', 'dossierStatus', 'issuedFrom', 'issuedTo', 'expiry', 'tag', 'sort', 'review'] as const;

/** Search every document the user may see by text, classification, dates and expiry. */
export default function SearchPage() {
  const [view, setView] = useDocumentView();
  const [params, setParams] = useSearchParams();
  const { isAdmin } = usePermission();
  const types = useDocumentTypes();
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches, enabled: isAdmin });
  const [open, setOpen] = useState<string | null>(null);
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>;
  const page = Number(params.get('page') ?? 0);
  const q = useDebounced(filters.q);
  const expanded = useQuery({ queryKey: ['abbreviation-use', q], queryFn: () => insightApi.explainSearch(q), enabled: !!q?.trim(), staleTime: 60_000 });

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
  };

  const result = useQuery({
    queryKey: ['documents', 'search', { ...filters, q, page }],
    queryFn: () => archiveApi.documents({ ...filters, q, expiry: filters.expiry as '' | 'EXPIRING' | 'EXPIRED', page, size: 20 }),
    placeholderData: keepPreviousData,
  });

  const active = FILTERS.some((k) => k !== 'sort' && filters[k]);
  // The filters as a stable query string (fixed order, no page), which is what a saved search stores.
  const savedQuery = active ? new URLSearchParams(FILTERS.filter((k) => filters[k]).map((k) => [k, filters[k]])).toString() : '';

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader title="Tra cứu tài liệu" description="Tìm theo tên, số hiệu, khách hàng, mã số thuế, mã hồ sơ, thẻ hoặc nội dung chữ trong tài liệu. Có thể gõ không dấu."
        actions={result.data?.total ? <DownloadLink href={downloadUrl('/api/v1/documents/export.xlsx', { ...filters, q })}>Xuất Excel</DownloadLink> : undefined} />
      <Card className="mb-6">
        <div className="p-5 space-y-4">
          <Input icon={<Search className="w-4 h-4" />} placeholder="VD: minh anh hop dong 2026" value={filters.q}
            onChange={(e) => set('q', e.target.value)} autoFocus aria-label="Từ khóa tìm kiếm" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Loại tài liệu" value={filters.typeCode} onChange={(e) => set('typeCode', e.target.value)}>
              <option value="">Tất cả</option>
              {types.data?.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
            </Select>
            {isAdmin && (
              <Select label="Chi nhánh" value={filters.branchId} onChange={(e) => set('branchId', e.target.value)}>
                <option value="">Tất cả</option>
                {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
              </Select>
            )}
            <Select label="Trạng thái hồ sơ" value={filters.dossierStatus} onChange={(e) => set('dossierStatus', e.target.value)}>
              <option value="">Tất cả</option>
              {Object.entries(dossierStatusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Select label="Thời hạn" value={filters.expiry} onChange={(e) => set('expiry', e.target.value)}>
              <option value="">Tất cả</option>
              <option value="EXPIRING">Sắp hết hạn (30 ngày)</option>
              <option value="EXPIRED">Đã hết hạn</option>
            </Select>
            <Select label="Rà soát" value={filters.review} onChange={(e) => set('review', e.target.value)}>
              <option value="">Tất cả</option>
              <option value="PENDING">Chưa rà soát</option>
              <option value="ACCEPTED">Đạt</option>
              <option value="REJECTED">Bị trả lại</option>
            </Select>
            <Input label="Ban hành từ ngày" type="date" value={filters.issuedFrom} onChange={(e) => set('issuedFrom', e.target.value)} />
            <Input label="Đến ngày" type="date" value={filters.issuedTo} onChange={(e) => set('issuedTo', e.target.value)} />
            <Input label="Thẻ" value={filters.tag} placeholder="VD: bản gốc" onChange={(e) => set('tag', e.target.value)} />
            <Select label="Sắp xếp" value={filters.sort} onChange={(e) => set('sort', e.target.value)}>
              <option value="">Phù hợp nhất</option>
              <option value="updatedAt">Mới cập nhật</option>
              <option value="issuedOn">Ngày ban hành mới nhất</option>
              <option value="expiresOn">Sắp hết hạn trước</option>
              <option value="title">Tên A–Z</option>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {active && (
              <Button variant="ghost" size="sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                <RotateCcw className="w-3.5 h-3.5" /> Xóa bộ lọc
              </Button>
            )}
            <SavedSearches query={savedQuery} onRun={(query) => setParams(new URLSearchParams(query), { replace: true })} />
          </div>
        </div>
      </Card>

      {expanded.data && expanded.data.length > 0 && (
        <div className="-mt-3 mb-4 flex flex-wrap items-center gap-2 text-xs" data-testid="abbreviation-chips">
          <span className="text-slate-500">Đã hiểu từ viết tắt:</span>
          {expanded.data.map((x) => (
            <span key={x.typed} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 ring-1 ring-inset ring-indigo-200 dark:ring-indigo-400/20 px-2.5 py-1 text-indigo-800 dark:text-indigo-200">
              <b>{x.typed}</b> <span aria-hidden>↔</span> {x.alsoFinds}
            </span>
          ))}
        </div>
      )}

      <Card>
        {result.isLoading ? <LoadingRows /> : result.isError ? <LoadError error={result.error} onRetry={() => void result.refetch()} /> : result.data && result.data.items.length > 0 ? (
          <>
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
              <p className="text-sm text-slate-500"><b className="text-slate-900 dark:text-white tabular-nums">{result.data.total.toLocaleString('vi-VN')}</b> tài liệu</p>
              <ViewToggle view={view} onChange={setView} />
            </div>
            {view === 'grid'
              ? <DocumentGrid items={result.data.items} onOpen={setOpen} highlight={queryWords(filters.q)} />
              : <DocumentTable items={result.data.items} onOpen={setOpen} highlight={queryWords(filters.q)} />}
            <Pagination page={result.data.page} size={result.data.size} total={result.data.total}
              onChange={(p) => { const next = new URLSearchParams(params); next.set('page', String(p)); setParams(next); }} />
          </>
        ) : (
          <EmptyState title="Không tìm thấy tài liệu phù hợp" hint={active ? 'Thử bỏ bớt bộ lọc hoặc đổi từ khóa.' : 'Chưa có tài liệu nào trong phạm vi của bạn.'} />
        )}
      </Card>
      <DocumentViewer documentId={open} onClose={() => setOpen(null)} highlight={filters.q} />
    </div>
  );
}
