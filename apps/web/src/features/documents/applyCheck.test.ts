import { describe, expect, it } from 'vitest';
import { applyCheck } from './UploadDialog';
import { emptyMetadata } from './DocumentFields';
import type { DocumentType, UploadCheck } from '@/types/archive';

const types = [
  { code: 'HOP_DONG', name: 'Hợp đồng', active: true },
  { code: 'DKKD', name: 'Giấy chứng nhận đăng ký doanh nghiệp', active: true },
] as DocumentType[];

const check = (fields: Partial<UploadCheck['fields']>, textStart = 'HỢP ĐỒNG TÍN DỤNG số 12'): UploadCheck => ({
  source: 'PDF', textStart,
  fields: { documentNumber: null, issuedOn: null, expiresOn: null, taxCode: null, companyName: null, ...fields },
});

describe('applyCheck', () => {
  it('fills empty fields and says which', () => {
    const { meta, filled } = applyCheck({ ...emptyMetadata, title: 'x' },
      check({ documentNumber: '12/2026/HĐ', issuedOn: '2026-03-15', expiresOn: '2027-03-15' }), types);
    expect(meta).toMatchObject({ typeCode: 'HOP_DONG', documentNumber: '12/2026/HĐ', issuedOn: '2026-03-15', expiresOn: '2027-03-15' });
    expect(filled).toEqual(['loại', 'số hiệu', 'ngày ban hành', 'ngày hết hạn']);
  });

  it('never overwrites what the user chose', () => {
    const { meta, filled } = applyCheck({ ...emptyMetadata, typeCode: 'DKKD', documentNumber: 'A1', issuedOn: '2026-05-01' },
      check({ documentNumber: 'B2', issuedOn: '2026-01-01', expiresOn: '2026-02-01' }), types);
    expect(meta).toMatchObject({ typeCode: 'DKKD', documentNumber: 'A1', issuedOn: '2026-05-01', expiresOn: '' });
    expect(filled).toEqual([]);
  });
});
