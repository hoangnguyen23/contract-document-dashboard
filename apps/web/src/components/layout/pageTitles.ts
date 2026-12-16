export const pageTitles: Record<string, string> = {
  '/dashboard': 'Tổng quan',
  '/search': 'Tra cứu tài liệu',
  '/customers': 'Khách hàng',
  '/dossiers': 'Hồ sơ',
  '/paper-storage': 'Kho hồ sơ giấy',
  '/access-requests': 'Quyền xem liên chi nhánh',
  '/audit-logs': 'Nhật ký thao tác',
  '/retention': 'Thời hạn lưu trữ',
  '/access-alerts': 'Cảnh báo truy cập',
  '/users': 'Người dùng',
  '/branches': 'Chi nhánh',
  '/document-types': 'Loại tài liệu',
  '/dossier-types': 'Loại hồ sơ',
  '/ai-accuracy': 'Độ chính xác AI',
  '/settings': 'Tài khoản của tôi',
};

/** Title for the header, including detail pages such as /dossiers/:id. */
export function titleFor(pathname: string): string {
  const path = pathname.replace(/\/$/, '');
  if (pageTitles[path]) return pageTitles[path];
  const section = '/' + path.split('/')[1];
  if (section === '/dossiers') return 'Chi tiết hồ sơ';
  if (section === '/customers') return 'Chi tiết khách hàng';
  return pageTitles[section] ?? 'Trang chủ';
}
