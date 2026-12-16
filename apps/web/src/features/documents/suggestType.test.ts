import { describe, expect, it } from 'vitest';
import type { DocumentType } from '@/types/archive';
import { fileWords, suggestType, titleFromFile } from './suggestType';

const type = (code: string, name: string, active = true): DocumentType =>
  ({ code, name, active, description: null, hasExpiry: false, sortOrder: 0, documentCount: 0, watermark: true, retentionYears: 10 });

const types = [
  type('DE_NGHI_DICH_VU', 'Đề nghị sử dụng dịch vụ'),
  type('DKKD', 'Giấy chứng nhận đăng ký doanh nghiệp'),
  type('DIEU_LE', 'Điều lệ công ty'),
  type('GIAY_TO_NDD', 'Giấy tờ người đại diện'),
  type('UY_QUYEN', 'Giấy ủy quyền'),
  type('HOP_DONG', 'Hợp đồng'),
  type('PHU_LUC', 'Phụ lục hợp đồng'),
  type('BIEN_BAN', 'Biên bản'),
  type('KHAC', 'Tài liệu khác'),
];

describe('suggestType', () => {
  it.each([
    ['DKKD_cong_ty_ABC.pdf', 'DKKD'],
    ['Giấy ủy quyền ông Nam.png', 'UY_QUYEN'],
    ['scan CCCD giam doc.jpg', 'GIAY_TO_NDD'],
    ['Phu luc hop dong 02.pdf', 'PHU_LUC'],
    ['HD-thu-ho-2026.pdf', 'HOP_DONG'],
    ['bien-ban-hop-HDQT.pdf', 'BIEN_BAN'],
    ['Dieu le sua doi.pdf', 'DIEU_LE'],
    ['IMG_20261201.jpg', ''],
  ])('%s -> %s', (file, expected) => {
    expect(suggestType(file, types)).toBe(expected);
  });

  it('never suggests a retired type', () => {
    expect(suggestType('hop dong.pdf', types.map((t) => (t.code === 'HOP_DONG' ? { ...t, active: false } : t)))).toBe('');
  });
});

describe('file names', () => {
  it('turns a file name into words and a title', () => {
    expect(fileWords('HD_tin-dung.2026.pdf')).toBe('hd tin dung 2026');
    expect(titleFromFile('Giấy_ủy_quyền  ông Nam.png')).toBe('Giấy ủy quyền ông Nam');
  });
});
