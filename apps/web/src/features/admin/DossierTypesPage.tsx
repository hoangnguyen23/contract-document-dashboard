import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Checkbox, Select, fieldErrors } from '@/components/ui/Form';
import { LoadingRows, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import type { DossierType, DossierTypeRequirement } from '@/types/archive';

const empty = { code: '', name: '', description: '', active: true, sortOrder: 100, requirements: [] as DossierTypeRequirement[] };

/** Dossier types and the documents each requires before a supervisor can confirm a dossier complete. */
export default function DossierTypesPage() {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const types = useQuery({ queryKey: ['dossier-types'], queryFn: archiveApi.dossierTypes });
  const documentTypes = useQuery({ queryKey: ['document-types'], queryFn: archiveApi.documentTypes });
  const [editing, setEditing] = useState<DossierType | 'new' | null>(null);
  const [form, setForm] = useState(empty);
  const [adding, setAdding] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const open = (t: DossierType | 'new') => {
    setErrors({});
    setAdding('');
    setEditing(t);
    setForm(t === 'new' ? empty : { code: t.code, name: t.name, description: t.description ?? '', active: t.active, sortOrder: t.sortOrder, requirements: t.requirements });
  };
  const setRequirement = (index: number, change: Partial<DossierTypeRequirement>) =>
    setForm({ ...form, requirements: form.requirements.map((r, i) => (i === index ? { ...r, ...change } : r)) });
  const save = useMutation({
    mutationFn: () => {
      const requirements = form.requirements.map((r) => ({ documentTypeCode: r.documentTypeCode, required: r.required, note: r.note }));
      return editing === 'new'
        ? archiveApi.createDossierType({ code: form.code, name: form.name, description: form.description, sortOrder: form.sortOrder, requirements })
        : archiveApi.updateDossierType(form.code, { name: form.name, description: form.description, active: form.active, sortOrder: form.sortOrder, requirements });
    },
    onSuccess: (t) => { success('Đã lưu loại hồ sơ', t.name); setEditing(null); void client.invalidateQueries({ queryKey: ['dossier-types'] }); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  const typeName = (code: string) => documentTypes.data?.find((t) => t.code === code)?.name ?? code;
  const available = documentTypes.data?.filter((t) => t.active && !form.requirements.some((r) => r.documentTypeCode === t.code)) ?? [];

  return (
    <div className="max-w-5xl mx-auto">
      <PageHeader title="Loại hồ sơ" description="Mỗi loại hồ sơ có danh mục giấy tờ bắt buộc. Hồ sơ thiếu giấy tờ bắt buộc thì chưa xác nhận đủ được."
        actions={<Button onClick={() => open('new')}><Plus className="w-4 h-4" /> Thêm loại hồ sơ</Button>} />
      <Card>
        {types.isLoading ? <LoadingRows /> : (
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Loại hồ sơ</th><th className={thClass}>Giấy tờ bắt buộc</th><th className={thClass}>Số hồ sơ</th><th className={thClass}>Trạng thái</th><th className={thClass}></th></tr></thead>
            <tbody>
              {types.data?.map((t) => (
                <tr key={t.code} className={rowClass}>
                  <td className={tdClass} data-label="Loại hồ sơ"><span className="font-semibold">{t.name}</span><p className="text-xs font-mono text-slate-500">{t.code}</p>{t.description && <p className="text-xs text-slate-500">{t.description}</p>}</td>
                  <td className={tdClass} data-label="Giấy tờ bắt buộc">
                    <div className="flex flex-wrap gap-1">
                      {t.requirements.map((r) => <Badge key={r.documentTypeCode} variant={r.required ? 'indigo' : 'slate'}>{r.documentTypeName}{r.required ? '' : ' (tùy chọn)'}</Badge>)}
                    </div>
                  </td>
                  <td className={tdClass} data-label="Số hồ sơ">{t.dossierCount}</td>
                  <td className={tdClass} data-label="Trạng thái">{t.active ? <Badge variant="emerald">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}</td>
                  <td className={`${tdClass} text-right !py-1.5 align-middle`} data-label=""><Button size="sm" variant="ghost" onClick={() => open(t)}><Pencil className="w-3.5 h-3.5" /> Sửa</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={editing !== null} size="lg" onClose={() => setEditing(null)} title={editing === 'new' ? 'Thêm loại hồ sơ' : 'Sửa loại hồ sơ'} footer={
        <><Button variant="outline" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button></>
      }>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Mã loại hồ sơ" value={form.code} error={errors.code} disabled={editing !== 'new'} placeholder="VAY_TIEU_DUNG" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
            <Input label="Tên loại hồ sơ" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <Input label="Mô tả" value={form.description} error={errors.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">Danh mục giấy tờ</p>
            {errors.requirements && <p className="text-xs text-rose-600">{errors.requirements}</p>}
            {form.requirements.length === 0 && <p className="text-xs text-slate-500">Chưa có giấy tờ nào trong danh mục.</p>}
            {form.requirements.map((r, i) => (
              <div key={r.documentTypeCode} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] items-center rounded-lg border border-slate-200 dark:border-slate-800 p-2">
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{typeName(r.documentTypeCode)}</span>
                <input className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs" placeholder="Ghi chú (tùy chọn)"
                  value={r.note ?? ''} maxLength={300} onChange={(e) => setRequirement(i, { note: e.target.value })} aria-label={`Ghi chú cho ${typeName(r.documentTypeCode)}`} />
                <Checkbox label="Bắt buộc" checked={r.required} onChange={(v) => setRequirement(i, { required: v })} />
                <Button size="sm" variant="ghost" aria-label="Bỏ khỏi danh mục" onClick={() => setForm({ ...form, requirements: form.requirements.filter((_, j) => j !== i) })}><Trash2 className="w-3.5 h-3.5" /></Button>
              </div>
            ))}
            <div className="flex gap-2">
              <Select value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Thêm loại tài liệu vào danh mục">
                <option value="">Chọn loại tài liệu để thêm</option>
                {available.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
              </Select>
              <Button variant="outline" disabled={!adding} onClick={() => {
                setForm({ ...form, requirements: [...form.requirements, { documentTypeCode: adding, required: true, note: null }] });
                setAdding('');
              }}><Plus className="w-4 h-4" /> Thêm</Button>
            </div>
          </div>
          <Input label="Thứ tự hiển thị" type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} />
          {editing !== 'new' && <Checkbox label="Đang sử dụng" hint="Loại ngừng dùng không chọn được cho hồ sơ mới; hồ sơ cũ giữ nguyên." checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />}
        </div>
      </Modal>
    </div>
  );
}
