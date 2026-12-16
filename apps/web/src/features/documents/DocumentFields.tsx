import { useQuery } from '@tanstack/react-query';
import { Input } from '@/components/ui/Input';
import { Select, Textarea } from '@/components/ui/Form';
import { archiveApi } from '@/lib/archiveApi';
import type { DocumentMetadata } from '@/types/archive';

export const emptyMetadata: DocumentMetadata = {
  typeCode: '', title: '', documentNumber: '', issuedOn: '', expiresOn: '', tags: [], note: '',
};

export function useDocumentTypes() {
  return useQuery({ queryKey: ['document-types'], queryFn: archiveApi.documentTypes, staleTime: 5 * 60_000 });
}

/** Classification fields shared by the upload and edit dialogs. */
export function DocumentFields({ value, onChange, errors, onFocusField }: {
  value: DocumentMetadata;
  onChange: (next: DocumentMetadata) => void;
  errors: Record<string, string>;
  /** Told which field got the focus, e.g. to show where its value is written in the document. */
  onFocusField?: (key: 'documentNumber' | 'issuedOn' | 'expiresOn') => void;
}) {
  const types = useDocumentTypes();
  const selected = types.data?.find((t) => t.code === value.typeCode);
  const set = (patch: Partial<DocumentMetadata>) => onChange({ ...value, ...patch });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select label="Loại tài liệu *" value={value.typeCode} error={errors.typeCode} onChange={(e) => set({ typeCode: e.target.value })}>
        <option value="">Chọn loại tài liệu</option>
        {types.data?.filter((t) => t.active || t.code === value.typeCode).map((t) => (
          <option key={t.code} value={t.code}>{t.name}</option>
        ))}
      </Select>
      <Input label="Tên tài liệu *" value={value.title} error={errors.title} maxLength={250}
        placeholder="Mặc định lấy theo tên tệp" onChange={(e) => set({ title: e.target.value })} />
      <Input label="Số hiệu văn bản" value={value.documentNumber} error={errors.documentNumber} maxLength={100}
        placeholder="VD: 0101234567 hoặc 15/2026/HĐ" onChange={(e) => set({ documentNumber: e.target.value })}
        onFocus={() => onFocusField?.('documentNumber')} />
      <Input label="Ngày ban hành / ký" type="date" value={value.issuedOn} error={errors.issuedOn}
        onChange={(e) => set({ issuedOn: e.target.value })} onFocus={() => onFocusField?.('issuedOn')} />
      <Input label={'Ngày hết hạn' + (selected?.hasExpiry ? ' (nên nhập)' : '')} type="date" value={value.expiresOn}
        error={errors.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} onFocus={() => onFocusField?.('expiresOn')} />
      <Input label="Thẻ (cách nhau bằng dấu phẩy)" value={value.tags.join(', ')} error={errors.tags}
        placeholder="VD: bản gốc, thu hộ" onChange={(e) => set({ tags: e.target.value.split(',').map((t) => t.trimStart()) })} />
      <div className="sm:col-span-2">
        <Textarea label="Ghi chú" value={value.note} error={errors.note} maxLength={1000} onChange={(e) => set({ note: e.target.value })} />
      </div>
    </div>
  );
}

export function normalizeMetadata(value: DocumentMetadata): DocumentMetadata {
  return { ...value, tags: value.tags.map((t) => t.trim()).filter(Boolean) };
}
