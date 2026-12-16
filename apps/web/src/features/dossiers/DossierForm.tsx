import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, Textarea, fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import { archiveApi } from '@/lib/archiveApi';
import type { Dossier } from '@/types/archive';

/** Create a dossier (optionally for a fixed customer) or edit its title and note. */
export function DossierForm({ open, onClose, customerId, dossier, onSaved }: {
  open: boolean;
  onClose: () => void;
  customerId?: string;
  dossier?: Dossier | null;
  onSaved?: (dossier: Dossier) => void;
}) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const [customer, setCustomer] = useState('');
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [typeCode, setTypeCode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const q = useDebounced(search);
  const customers = useQuery({
    queryKey: ['customers', 'picker', q],
    queryFn: () => archiveApi.customers({ q, size: 50 }),
    enabled: open && !customerId && !dossier,
  });
  const types = useQuery({ queryKey: ['dossier-types'], queryFn: archiveApi.dossierTypes, enabled: open, staleTime: 300_000 });
  const typeLocked = !!dossier && dossier.status !== 'IN_PROGRESS';

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setSearch('');
    setCustomer(customerId ?? '');
    setTitle(dossier?.title ?? '');
    setNote(dossier?.note ?? '');
    setTypeCode(dossier?.typeCode ?? '');
  }, [open, customerId, dossier]);

  const save = useMutation({
    mutationFn: () => dossier
      ? archiveApi.updateDossier(dossier.id, { title, note, typeCode: typeCode || null })
      : archiveApi.createDossier({ customerId: customer, title, note, typeCode }),
    onSuccess: (saved) => {
      success(dossier ? 'Đã cập nhật hồ sơ' : 'Đã tạo hồ sơ', saved.code);
      void client.invalidateQueries({ queryKey: ['dossiers'] });
      void client.invalidateQueries({ queryKey: ['dossier', saved.id] });
      void client.invalidateQueries({ queryKey: ['customer'] });
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });

  function submit() {
    const next: Record<string, string> = {};
    if (!dossier && !customer) next.customerId = 'Hãy chọn khách hàng.';
    if (!title.trim()) next.title = 'Tên hồ sơ là bắt buộc.';
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  }

  return (
    <Modal open={open} onClose={onClose} title={dossier ? 'Sửa hồ sơ' : 'Tạo hồ sơ mới'} footer={
      <>
        <Button variant="outline" onClick={onClose}>Hủy</Button>
        <Button onClick={submit} isLoading={save.isPending}>{dossier ? 'Lưu' : 'Tạo hồ sơ'}</Button>
      </>
    }>
      <div className="space-y-4">
        {!dossier && !customerId && (
          <div className="space-y-2">
            <Input label="Tìm khách hàng" placeholder="Tên hoặc mã số thuế" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select label="Khách hàng *" value={customer} error={errors.customerId} onChange={(e) => setCustomer(e.target.value)}>
              <option value="">Chọn khách hàng</option>
              {customers.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.taxCode}</option>)}
            </Select>
          </div>
        )}
        <Input label="Tên hồ sơ *" value={title} error={errors.title} maxLength={250}
          placeholder="VD: Hồ sơ mở dịch vụ thu hộ 2026" onChange={(e) => setTitle(e.target.value)} />
        <div>
          <Select label="Loại hồ sơ" value={typeCode} error={errors.typeCode} disabled={typeLocked} onChange={(e) => setTypeCode(e.target.value)}>
            <option value="">Không theo danh mục</option>
            {types.data?.filter((t) => t.active || t.code === typeCode).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
          </Select>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {typeLocked ? 'Hồ sơ đã chốt nên không đổi loại được.' : 'Loại hồ sơ quyết định các giấy tờ bắt buộc phải có trước khi kiểm soát viên xác nhận đủ.'}
          </p>
        </div>
        <Textarea label="Ghi chú" value={note} error={errors.note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}
