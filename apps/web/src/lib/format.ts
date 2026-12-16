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
  DISPOSED: 'Đã tiêu hủy',
};

export const dossierStatusVariant: Record<DossierStatus, 'amber' | 'emerald' | 'slate' | 'rose'> = {
  IN_PROGRESS: 'amber',
  COMPLETE: 'emerald',
  ARCHIVED: 'slate',
  DISPOSED: 'rose',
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
  DOSSIER_TYPE_CREATED: 'Tạo loại hồ sơ',
  DOSSIER_TYPE_UPDATED: 'Sửa loại hồ sơ',
  DOCUMENT_REVIEWED: 'Rà soát tài liệu',
  DOCUMENT_LINKED: 'Liên kết giấy tờ pháp lý',
  DOCUMENT_UNLINKED: 'Bỏ liên kết giấy tờ pháp lý',
  ACCESS_ALERT_RESOLVED: 'Xử lý cảnh báo truy cập',
  ACCESS_ALERT_RULES_UPDATED: 'Sửa ngưỡng cảnh báo truy cập',
  ACCESS_REQUESTED: 'Xin quyền xem hồ sơ',
  ACCESS_APPROVED: 'Duyệt quyền xem hồ sơ',
  ACCESS_REJECTED: 'Từ chối quyền xem hồ sơ',
  ACCESS_REVOKED: 'Thu hồi quyền xem hồ sơ',
  DOSSIER_SEALED: 'Niêm phong số hồ sơ',
  DOSSIER_SEAL_VERIFIED: 'Kiểm tra niêm phong',
  STORAGE_LOCATION_CREATED: 'Tạo vị trí kho',
  STORAGE_LOCATION_UPDATED: 'Sửa vị trí kho',
  DOSSIER_LOCATION_SET: 'Xếp hồ sơ giấy vào kho',
  DOSSIER_LENT: 'Cho mượn hồ sơ giấy',
  DOSSIER_RETURNED: 'Nhận trả hồ sơ giấy',
  DOSSIER_LEGAL_HOLD: 'Phong tỏa pháp lý',
  DOSSIER_DISPOSAL_PROPOSED: 'Đề xuất tiêu hủy',
  DOSSIER_DISPOSAL_REJECTED: 'Từ chối tiêu hủy',
  DOSSIER_DISPOSED: 'Tiêu hủy hồ sơ',
  DOCUMENTS_SPLIT: 'Tách tệp scan thành nhiều giấy tờ',
  ANNOTATION_ADDED: 'Ghi chú trên trang',
  ANNOTATION_RESOLVED: 'Đánh dấu ghi chú đã xử lý',
  ANNOTATION_REOPENED: 'Mở lại ghi chú',
  ANNOTATION_DELETED: 'Xóa ghi chú',
  ABBREVIATION_SAVED: 'Lưu từ viết tắt',
  ABBREVIATION_DELETED: 'Xóa từ viết tắt',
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
  const one = (n: number) => n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) return `${one(bytes / 1024)} KB`;
  return `${one(bytes / 1024 / 1024)} MB`;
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

/** "Trần Minh Quân" → "TQ": first and last word, as on a name card. */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'U';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
}
