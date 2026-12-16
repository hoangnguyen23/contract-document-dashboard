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
import type { DocumentType } from '@/types/archive';

export default function DocumentTypesPage() {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const types = useQuery({ queryKey: ['document-types'], queryFn: archiveApi.documentTypes });
  const [editing, setEditing] = useState<DocumentType | 'new' | null>(null);
  const [form, setForm] = useState({ code: '', name: '', description: '', hasExpiry: false, active: true, sortOrder: 100, watermark: true, retention: '10' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const open = (t: DocumentType | 'new') => {
    setErrors({});
    setEditing(t);
    setForm(t === 'new' ? { code: '', name: '', description: '', hasExpiry: false, active: true, sortOrder: 100, watermark: true, retention: '10' }
      : { code: t.code, name: t.name, description: t.description ?? '', hasExpiry: t.hasExpiry, active: t.active, sortOrder: t.sortOrder, watermark: t.watermark, retention: t.retentionYears == null ? '' : String(t.retentionYears) });
  };
  const save = useMutation({
    mutationFn: () => editing === 'new'
      ? archiveApi.createDocumentType({ code: form.code, name: form.name, description: form.description, hasExpiry: form.hasExpiry, sortOrder: form.sortOrder, watermark: form.watermark, retentionYears: form.retention.trim() ? Number(form.retention) : 0 })
      : archiveApi.updateDocumentType(form.code, { name: form.name, description: form.description, hasExpiry: form.hasExpiry, active: form.active, sortOrder: form.sortOrder, watermark: form.watermark, retentionYears: form.retention.trim() ? Number(form.retention) : 0 }),
    onSuccess: (t) => { success('Đã lưu loại tài liệu', t.name); setEditing(null); void client.invalidateQueries({ queryKey: ['document-types'] }); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  return (
    <div className="max-w-5xl mx-auto">
      <PageHeader title="Loại tài liệu" description="Danh mục dùng để phân loại khi tải lên và để lọc khi tra cứu."
        actions={<Button onClick={() => open('new')}><Plus className="w-4 h-4" /> Thêm loại</Button>} />
      <Card>
        {types.isLoading ? <LoadingRows /> : (
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Mã</th><th className={thClass}>Tên loại</th><th className={thClass}>Có hạn dùng</th><th className={thClass}>Đóng dấu</th><th className={thClass}>Lưu trữ</th><th className={thClass}>Số tài liệu</th><th className={thClass}>Trạng thái</th><th className={thClass}></th></tr></thead>
            <tbody>
              {types.data?.map((t) => (
                <tr key={t.code} className={rowClass}>
                  <td className={`${tdClass} font-mono text-xs`} data-label="Mã">{t.code}</td>
                  <td className={tdClass} data-label="Tên loại"><span className="font-semibold">{t.name}</span>{t.description && <p className="text-xs text-slate-500">{t.description}</p>}</td>
                  <td className={tdClass} data-label="Có hạn dùng">{t.hasExpiry ? 'Có' : 'Không'}</td>
                  <td className={tdClass} data-label="Đóng dấu">{t.watermark ? 'Có' : 'Không'}</td>
                  <td className={tdClass} data-label="Lưu trữ">{t.retentionYears == null ? 'Vĩnh viễn' : `${t.retentionYears} năm`}</td>
                  <td className={tdClass} data-label="Số tài liệu">{t.documentCount}</td>
                  <td className={tdClass} data-label="Trạng thái">{t.active ? <Badge variant="emerald">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}</td>
                  <td className={`${tdClass} text-right !py-1.5 align-middle`} data-label=""><Button size="sm" variant="ghost" onClick={() => open(t)}><Pencil className="w-3.5 h-3.5" /> Sửa</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Thêm loại tài liệu' : 'Sửa loại tài liệu'} footer={
        <><Button variant="outline" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button></>
      }>
        <div className="space-y-4">
          <Input label="Mã loại" value={form.code} error={errors.code} disabled={editing !== 'new'} placeholder="SAO_KE" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          <Input label="Tên loại" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Mô tả" value={form.description} error={errors.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Input label="Thứ tự hiển thị" type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} />
          <Input label="Thời hạn lưu trữ sau khi hồ sơ vào lưu trữ (năm, để trống nếu lưu vĩnh viễn)" type="number" min={1} max={100} value={form.retention} error={errors.retentionYears} onChange={(e) => setForm({ ...form, retention: e.target.value })} />
          <Checkbox label="Loại tài liệu có ngày hết hạn" hint="Gợi ý người dùng nhập ngày hết hạn để được cảnh báo." checked={form.hasExpiry} onChange={(v) => setForm({ ...form, hasExpiry: v })} />
          <Checkbox label="Đóng dấu tên người xem" hint="Tệp xem và tải xuống được in mờ tên, chi nhánh, thời điểm và địa chỉ IP của người mở, để truy được nguồn nếu bị lộ." checked={form.watermark} onChange={(v) => setForm({ ...form, watermark: v })} />
          {editing !== 'new' && <Checkbox label="Đang sử dụng" hint="Loại ngừng dùng không còn chọn được khi tải lên, tài liệu cũ vẫn giữ nguyên." checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />}
        </div>
      </Modal>
    </div>
  );
}
