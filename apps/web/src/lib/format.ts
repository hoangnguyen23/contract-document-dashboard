import type { DossierStatus, OcrStatus, ScanStatus } from '@/types/archive';
import type { Role } from '@/types/auth';

export const roleLabels: Record<Role, string> = {
  STAFF: 'Nhân viên',
  SUPERVISOR: 'Kiểm soát viên',
  ADMIN: 'Quản trị',
};

export const dossierStatusLabels: Record<DossierStatus, string> = {
  IN_PROGRESS: 'Đang bổ sung',
  COMPLETE: 'Đã đủ',
  ARCHIVED: 'Lưu trữ',
};

export const dossierStatusVariant: Record<DossierStatus, 'amber' | 'emerald' | 'slate'> = {
  IN_PROGRESS: 'amber',
  COMPLETE: 'emerald',
  ARCHIVED: 'slate',
};

export const scanLabels: Record<ScanStatus, string> = {
  PENDING: 'Đang quét virus',
  CLEAN: 'Sạch',
  INFECTED: 'Có mã độc',
  SKIPPED: 'Không quét',
};

/** Only the states worth showing; NONE means the file already had text or OCR is not used. */
export const ocrLabels: Partial<Record<OcrStatus, string>> = {
  PENDING: 'Đang đọc chữ',
  FAILED: 'Không đọc được chữ',
};

export const scanVariant: Record<ScanStatus, 'amber' | 'emerald' | 'rose' | 'slate'> = {
  PENDING: 'amber',
  CLEAN: 'emerald',
  INFECTED: 'rose',
  SKIPPED: 'slate',
};

export const auditActionLabels: Record<string, string> = {
  LOGIN: 'Đăng nhập',
  LOGIN_FAILED: 'Đăng nhập thất bại',
  LOGOUT: 'Đăng xuất',
  PASSWORD_CHANGED: 'Đổi mật khẩu',
  PASSWORD_RESET: 'Đặt lại mật khẩu',
  USER_CREATED: 'Tạo người dùng',
  USER_UPDATED: 'Sửa người dùng',
  BRANCH_CREATED: 'Tạo chi nhánh',
  BRANCH_UPDATED: 'Sửa chi nhánh',
  DOCUMENT_TYPE_CREATED: 'Tạo loại tài liệu',
  DOCUMENT_TYPE_UPDATED: 'Sửa loại tài liệu',
  CUSTOMER_CREATED: 'Tạo khách hàng',
  CUSTOMER_UPDATED: 'Sửa khách hàng',
  DOSSIER_CREATED: 'Tạo hồ sơ',
  DOSSIER_UPDATED: 'Sửa hồ sơ',
  DOSSIER_STATUS: 'Đổi trạng thái hồ sơ',
  DOCUMENT_UPLOADED: 'Tải lên tài liệu',
  DOCUMENT_VERSION_ADDED: 'Thêm phiên bản',
  DOCUMENT_UPDATED: 'Sửa thông tin tài liệu',
  DOCUMENT_DELETED: 'Xóa tài liệu',
  DOCUMENT_VIEWED: 'Xem tài liệu',
  DOCUMENT_DOWNLOADED: 'Tải xuống tài liệu',
  DOSSIER_EXPORTED: 'Tải cả hồ sơ (ZIP)',
  DOCUMENTS_EXPORTED: 'Xuất Excel danh sách tài liệu',
  AUDIT_EXPORTED: 'Xuất Excel nhật ký',
  AUDIT_VERIFIED: 'Kiểm tra toàn vẹn nhật ký',
  TWO_FACTOR_ENABLED: 'Bật xác thực 2 lớp',
  TWO_FACTOR_DISABLED: 'Tắt xác thực 2 lớp',
  TWO_FACTOR_RESET: 'Quản trị tắt xác thực 2 lớp',
};

const dateFormat = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
});

/** Formats an ISO date (YYYY-MM-DD) without shifting it across time zones. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return dateFormat.format(new Date(y, m - 1, d));
}

export function formatDateTime(value: string | null | undefined): string {
  return value ? dateTimeFormat.format(new Date(value)) : '—';
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Days from today until the date; negative when already past. */
export function daysUntil(value: string | null): number | null {
  if (!value) return null;
  const [y, m, d] = value.split('-').map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86_400_000);
}
