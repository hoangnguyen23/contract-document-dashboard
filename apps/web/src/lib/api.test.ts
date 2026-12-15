import { describe, expect, it } from 'vitest';
import { fallbackDetail } from './api';

describe('fallbackDetail', () => {
  it('explains a lost connection and a server that does not answer in Vietnamese', () => {
    expect(fallbackDetail(0)).toContain('Không kết nối được máy chủ');
    expect(fallbackDetail(undefined)).toContain('Không kết nối được máy chủ');
    for (const status of [502, 503, 504]) expect(fallbackDetail(status)).toContain('tạm thời không phản hồi');
    expect(fallbackDetail(413)).toContain('10 MB');
    expect(fallbackDetail(500)).toContain('Máy chủ gặp lỗi');
    expect(fallbackDetail(418)).toBe('Thao tác không thành công.');
  });
});
