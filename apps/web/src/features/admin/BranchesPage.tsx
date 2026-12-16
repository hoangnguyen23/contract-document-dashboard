import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Checkbox, fieldErrors } from '@/components/ui/Form';
import { LoadingRows, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import type { Branch } from '@/types/archive';

export default function BranchesPage() {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches });
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);
  const [form, setForm] = useState({ code: '', name: '', address: '', active: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const open = (b: Branch | 'new') => {
    setErrors({});
    setEditing(b);
    setForm(b === 'new' ? { code: '', name: '', address: '', active: true } : { code: b.code, name: b.name, address: b.address ?? '', active: b.active });
  };
  const save = useMutation({
    mutationFn: () => editing === 'new' ? archiveApi.createBranch(form) : archiveApi.updateBranch((editing as Branch).id, form),
    onSuccess: (b) => { success('Đã lưu chi nhánh', b.code); setEditing(null); void client.invalidateQueries({ queryKey: ['branches'] }); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  return (
    <div className="max-w-5xl mx-auto">
      <PageHeader title="Chi nhánh" description="Nhân viên chỉ xem được khách hàng, hồ sơ và tài liệu thuộc chi nhánh của mình."
        actions={<Button onClick={() => open('new')}><Plus className="w-4 h-4" /> Thêm chi nhánh</Button>} />
      <Card>
        {branches.isLoading ? <LoadingRows /> : (
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Mã</th><th className={thClass}>Tên chi nhánh</th><th className={thClass}>Người dùng</th><th className={thClass}>Khách hàng</th><th className={thClass}>Trạng thái</th><th className={thClass}></th></tr></thead>
            <tbody>
              {branches.data?.map((b) => (
                <tr key={b.id} className={rowClass}>
                  <td className={`${tdClass} font-mono font-semibold`} data-label="Mã">{b.code}</td>
                  <td className={tdClass} data-label="Tên chi nhánh">{b.name}{b.address && <p className="text-xs text-slate-500">{b.address}</p>}</td>
                  <td className={tdClass} data-label="Người dùng">{b.userCount}</td>
                  <td className={tdClass} data-label="Khách hàng">{b.customerCount}</td>
                  <td className={tdClass} data-label="Trạng thái">{b.active ? <Badge variant="emerald">Hoạt động</Badge> : <Badge>Ngừng</Badge>}</td>
                  <td className={`${tdClass} text-right !py-1.5 align-middle`} data-label=""><Button size="sm" variant="ghost" onClick={() => open(b)}><Pencil className="w-3.5 h-3.5" /> Sửa</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Thêm chi nhánh' : 'Sửa chi nhánh'} footer={
        <><Button variant="outline" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button></>
      }>
        <div className="space-y-4">
          <Input label="Mã chi nhánh" value={form.code} error={errors.code} disabled={editing !== 'new'} placeholder="B03" onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <Input label="Tên chi nhánh" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Địa chỉ" value={form.address} error={errors.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          {editing !== 'new' && <Checkbox label="Đang hoạt động" checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />}
        </div>
      </Modal>
    </div>
  );
}
