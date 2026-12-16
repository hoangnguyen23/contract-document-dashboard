import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Checkbox, fieldErrors } from '@/components/ui/Form';
import { EmptyState, LoadingRows, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { segmentClass, segmentListClass } from '@/components/ui/styles';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { formatDate } from '@/lib/format';
import type { StorageLocation } from '@/types/archive';
import { StorageMap } from './StorageMap';

const empty = { code: '', name: '', capacity: '', active: true };

/** The branch's store room: locations for paper folders, and folders out on loan. */
export default function PaperStoragePage() {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const { canReview, isAdmin } = usePermission();
  const [params, setParams] = useSearchParams();
  const overdueOnly = params.get('tab') === 'overdue';
  const locations = useQuery({ queryKey: ['storage-locations'], queryFn: archiveApi.storageLocations });
  const loans = useQuery({ queryKey: ['loans', overdueOnly], queryFn: () => archiveApi.loans(overdueOnly ? 'overdue' : 'open') });
  const [editing, setEditing] = useState<StorageLocation | 'new' | null>(null);
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const open = (l: StorageLocation | 'new') => {
    setErrors({});
    setEditing(l);
    setForm(l === 'new' ? empty : { code: l.code, name: l.name, capacity: l.capacity ? String(l.capacity) : '', active: l.active });
  };
  const save = useMutation({
    mutationFn: () => {
      const capacity = form.capacity.trim() ? Number(form.capacity) : null;
      return editing === 'new'
        ? archiveApi.createStorageLocation({ code: form.code, name: form.name, capacity })
        : archiveApi.updateStorageLocation((editing as StorageLocation).id, { name: form.name, capacity, active: form.active });
    },
    onSuccess: (l) => { success('Đã lưu vị trí kho', `${l.code} – ${l.name}`); setEditing(null); void client.invalidateQueries({ queryKey: ['storage-locations'] }); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader title="Kho hồ sơ giấy" description="Vị trí cất bản giấy gốc của từng hồ sơ và các hồ sơ giấy đang được mượn."
        actions={canReview && !isAdmin ? <Button onClick={() => open('new')}><Plus className="w-4 h-4" /> Thêm vị trí</Button> : undefined} />

      <StorageMap />

      <Card>
        <CardHeader className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900 dark:text-white">Hồ sơ giấy đang được mượn</h2>
          <div className={segmentListClass}>
            <button type="button" aria-pressed={!overdueOnly} className={segmentClass(!overdueOnly)} onClick={() => setParams({})}>Tất cả</button>
            <button type="button" aria-pressed={overdueOnly} className={segmentClass(overdueOnly)} onClick={() => setParams({ tab: 'overdue' })}>Quá hạn</button>
          </div>
        </CardHeader>
        {loans.isLoading ? <LoadingRows /> : loans.data?.length ? (
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Hồ sơ</th><th className={thClass}>Người mượn</th><th className={thClass}>Mục đích</th><th className={thClass}>Hạn trả</th></tr></thead>
            <tbody>
              {loans.data.map((l) => (
                <tr key={l.id} className={rowClass}>
                  <td className={tdClass} data-label="Hồ sơ"><Link to={`/dossiers/${l.dossierId}`} className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">{l.dossierCode}</Link>
                    <p className="text-xs text-slate-500">{l.customerName}{l.locationName && ` · ${l.locationName}`}</p></td>
                  <td className={tdClass} data-label="Người mượn">{l.borrowerName}{l.borrowerUnit && <p className="text-xs text-slate-500">{l.borrowerUnit}</p>}</td>
                  <td className={tdClass} data-label="Mục đích">{l.purpose}</td>
                  <td className={tdClass} data-label="Hạn trả">{formatDate(l.dueOn)} {l.overdue && <Badge variant="rose">Quá hạn</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <EmptyState title={overdueOnly ? 'Không có hồ sơ giấy quá hạn trả' : 'Không có hồ sơ giấy nào đang được mượn'} />}
      </Card>

      <Card>
        <CardHeader><h2 className="font-semibold text-slate-900 dark:text-white">Vị trí trong kho</h2></CardHeader>
        {locations.isLoading ? <LoadingRows /> : locations.data?.length ? (
          <table className={tableClass}>
            <thead><tr>{isAdmin && <th className={thClass}>Chi nhánh</th>}<th className={thClass}>Mã</th><th className={thClass}>Vị trí</th><th className={thClass}>Đang chứa</th><th className={thClass}>Đang mượn</th><th className={thClass}>Trạng thái</th><th className={thClass}></th></tr></thead>
            <tbody>
              {locations.data.map((l) => (
                <tr key={l.id} className={rowClass}>
                  {isAdmin && <td className={tdClass} data-label="Chi nhánh">{l.branchCode}</td>}
                  <td className={`${tdClass} font-mono`} data-label="Mã">{l.code}</td>
                  <td className={tdClass} data-label="Vị trí">{l.name}</td>
                  <td className={tdClass} data-label="Đang chứa">{l.dossierCount}{l.capacity ? ` / ${l.capacity}` : ''}</td>
                  <td className={tdClass} data-label="Đang mượn">{l.lentCount}</td>
                  <td className={tdClass} data-label="Trạng thái">{l.active ? <Badge variant="emerald">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}</td>
                  <td className={`${tdClass} text-right !py-1.5 align-middle`} data-label="">{canReview && <Button size="sm" variant="ghost" onClick={() => open(l)}><Pencil className="w-3.5 h-3.5" /> Sửa</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <EmptyState title="Chưa khai báo vị trí kho" hint={canReview ? 'Bấm "Thêm vị trí" để khai báo tủ, kệ, hộp lưu hồ sơ giấy.' : undefined} />}
      </Card>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Thêm vị trí kho' : 'Sửa vị trí kho'} footer={
        <><Button variant="outline" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button></>
      }>
        <div className="space-y-4">
          <Input label="Mã vị trí" value={form.code} error={errors.code} disabled={editing !== 'new'} placeholder="T2-A-01" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          <Input label="Mô tả" value={form.name} error={errors.name} placeholder="Kho tầng 2 – Tủ A – Ngăn 1" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Sức chứa (số hồ sơ, để trống nếu không giới hạn)" type="number" min={1} value={form.capacity} error={errors.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
          {editing !== 'new' && <Checkbox label="Đang sử dụng" checked={form.active} onChange={(active) => setForm({ ...form, active })} />}
        </div>
      </Modal>
    </div>
  );
}
