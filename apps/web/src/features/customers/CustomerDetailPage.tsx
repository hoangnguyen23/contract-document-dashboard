import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, FolderPlus, Landmark, Pencil } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState, isNotFound, LoadError, LoadingRows, PageHeader } from '@/components/ui/Page';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import { DossierForm } from '@/features/dossiers/DossierForm';
import { DossierList } from '@/features/dossiers/DossierList';
import { DocumentTable } from '@/features/documents/DocumentTable';
import { DocumentViewer } from '@/features/documents/DocumentViewer';
import { CustomerForm } from './CustomerForm';
import { useToast } from '@/context/ToastContext';

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="text-sm text-slate-800 dark:text-slate-200 mt-0.5 break-words">{value || '—'}</dd>
    </div>
  );
}

export default function CustomerDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const customer = useQuery({ queryKey: ['customer', id], queryFn: () => archiveApi.customer(id) });
  const dossiers = useQuery({ queryKey: ['dossiers', { customerId: id }], queryFn: () => archiveApi.dossiers({ customerId: id, size: 100 }) });
  const { showApiError } = useToast();
  const openLegal = useMutation({
    mutationFn: () => archiveApi.customerLegal(id),
    onSuccess: (legal) => navigate(`/dossiers/${legal.id}`),
    onError: (error) => showApiError(error),
  });
  const documents = useQuery({ queryKey: ['documents', { customerId: id }], queryFn: () => archiveApi.documents({ customerId: id, size: 10 }) });

  if (customer.isLoading) return <LoadingRows />;
  if (customer.isError && !isNotFound(customer.error)) return <LoadError error={customer.error} onRetry={() => void customer.refetch()} />;
  if (!customer.data) return <EmptyState title="Không tìm thấy khách hàng" hint="Khách hàng không tồn tại hoặc thuộc chi nhánh khác." />;
  const c = customer.data;
  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <Link to="/customers" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"><ArrowLeft className="w-4 h-4" /> Danh sách khách hàng</Link>
      <PageHeader title={c.name} description={`MST ${c.taxCode} · ${c.branchName}`} actions={
        <>
          <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /> Sửa thông tin</Button>
          <Button variant="outline" isLoading={openLegal.isPending} onClick={() => openLegal.mutate()}><Landmark className="w-4 h-4" /> Hồ sơ pháp lý dùng chung</Button>
          <Button onClick={() => setCreating(true)}><FolderPlus className="w-4 h-4" /> Tạo hồ sơ</Button>
        </>
      } />
      <Card>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Info label="Địa chỉ" value={c.address} />
            <Info label="Người liên hệ" value={c.contactName} />
            <Info label="Điện thoại" value={c.contactPhone} />
            <Info label="Email" value={c.contactEmail} />
            <div className="sm:col-span-2"><Info label="Ghi chú" value={c.note} /></div>
            <Info label="Ngày tạo" value={formatDateTime(c.createdAt)} />
            <Info label="Cập nhật" value={formatDateTime(c.updatedAt)} />
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><h2 className="font-bold text-slate-900 dark:text-white">Hồ sơ ({c.dossierCount})</h2></CardHeader>
        {dossiers.isLoading ? <LoadingRows /> : dossiers.isError ? <LoadError error={dossiers.error} onRetry={() => void dossiers.refetch()} /> : dossiers.data?.items.length
          ? <DossierList items={dossiers.data.items} showCustomer={false} />
          : <EmptyState title="Khách hàng chưa có hồ sơ" hint='Bấm "Tạo hồ sơ" để bắt đầu lưu tài liệu.' />}
      </Card>
      <Card>
        <CardHeader className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 dark:text-white">Tài liệu mới cập nhật</h2>
          <Link to={`/search?q=${encodeURIComponent(c.taxCode)}`} className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">Xem tất cả ({c.documentCount})</Link>
        </CardHeader>
        {documents.data?.items.length
          ? <DocumentTable items={documents.data.items} onOpen={setOpen} />
          : <EmptyState title="Chưa có tài liệu" />}
      </Card>
      <CustomerForm open={editing} customer={c} onClose={() => setEditing(false)} />
      <DossierForm open={creating} customerId={c.id} onClose={() => setCreating(false)} onSaved={(d) => navigate(`/dossiers/${d.id}`)} />
      <DocumentViewer documentId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
