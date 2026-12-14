import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, Textarea, fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import type { Customer, CustomerInput } from '@/types/archive';

const empty: CustomerInput = { name: '', taxCode: '', address: '', contactName: '', contactPhone: '', contactEmail: '', note: '', branchId: '' };

export function CustomerForm({ open, customer, onClose, onSaved }: {
  open: boolean;
  customer?: Customer | null;
  onClose: () => void;
  onSaved?: (customer: Customer) => void;
}) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const { isAdmin } = usePermission();
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches, enabled: isAdmin && open });
  const [form, setForm] = useState<CustomerInput>(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(customer ? {
      name: customer.name, taxCode: customer.taxCode, address: customer.address ?? '', contactName: customer.contactName ?? '',
      contactPhone: customer.contactPhone ?? '', contactEmail: customer.contactEmail ?? '', note: customer.note ?? '', branchId: customer.branchId,
    } : empty);
  }, [open, customer]);

  const save = useMutation({
    mutationFn: () => (customer ? archiveApi.updateCustomer(customer.id, form) : archiveApi.createCustomer(form)),
    onSuccess: (saved) => {
      success(customer ? 'Đã cập nhật khách hàng' : 'Đã thêm khách hàng', saved.name);
      void client.invalidateQueries({ queryKey: ['customers'] });
      void client.invalidateQueries({ queryKey: ['customer', saved.id] });
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });

  function submit() {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Tên doanh nghiệp là bắt buộc.';
    if (!/^\d{10}(-\d{3})?$/.test(form.taxCode.trim())) next.taxCode = 'Mã số thuế gồm 10 chữ số, hoặc thêm -XXX cho đơn vị phụ thuộc.';
    if (isAdmin && !customer && !form.branchId) next.branchId = 'Hãy chọn chi nhánh quản lý.';
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  }

  const set = (key: keyof CustomerInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return (
    <Modal open={open} onClose={onClose} title={customer ? 'Sửa thông tin khách hàng' : 'Thêm khách hàng'} size="lg" footer={
      <>
        <Button variant="outline" onClick={onClose}>Hủy</Button>
        <Button onClick={submit} isLoading={save.isPending}>Lưu</Button>
      </>
    }>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="Tên doanh nghiệp *" value={form.name} error={errors.name} maxLength={250} onChange={set('name')} /></div>
        <Input label="Mã số thuế *" value={form.taxCode} error={errors.taxCode} maxLength={14} placeholder="0101234567" onChange={set('taxCode')} />
        {isAdmin && (
          <Select label="Chi nhánh quản lý *" value={form.branchId ?? ''} error={errors.branchId} onChange={set('branchId')}>
            <option value="">Chọn chi nhánh</option>
            {branches.data?.filter((b) => b.active || b.id === form.branchId).map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
          </Select>
        )}
        <div className="sm:col-span-2"><Input label="Địa chỉ" value={form.address ?? ''} error={errors.address} maxLength={300} onChange={set('address')} /></div>
        <Input label="Người liên hệ" value={form.contactName ?? ''} error={errors.contactName} maxLength={120} onChange={set('contactName')} />
        <Input label="Số điện thoại" value={form.contactPhone ?? ''} error={errors.contactPhone} maxLength={30} onChange={set('contactPhone')} />
        <div className="sm:col-span-2"><Input label="Email" type="email" value={form.contactEmail ?? ''} error={errors.contactEmail} maxLength={200} onChange={set('contactEmail')} /></div>
        <div className="sm:col-span-2"><Textarea label="Ghi chú" value={form.note ?? ''} error={errors.note} maxLength={1000} onChange={set('note')} /></div>
      </div>
    </Modal>
  );
}
