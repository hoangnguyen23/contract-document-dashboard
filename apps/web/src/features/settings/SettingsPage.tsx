import { useAuth } from '@/context/AuthContext';
import { Card, CardContent } from '@/components/ui/Card';

export function SettingsPage() {
  const { session, user } = useAuth();
  const rows = [
    ['Người dùng', user?.displayName],
    ['Tên đăng nhập', user?.username],
    ['Vai trò được cấp', user?.roles.join(', ')],
    ['Thời hạn phiên (giờ Việt Nam)', session?.expiresAt &&
      new Date(session.expiresAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })],
  ];
  return (
    <section className="mx-auto max-w-3xl space-y-4 text-slate-900 dark:text-slate-100">
      <h1 className="text-2xl font-bold">Phiên làm việc</h1>
      <Card>
        <CardContent className="p-4 sm:p-6">
          <dl className="divide-y divide-slate-200 dark:divide-slate-700">
            {rows.map(([label, value]) => (
              <div key={label} className="grid gap-1 py-3 sm:grid-cols-2">
                <dt className="text-sm text-slate-600 dark:text-slate-300">{label}</dt>
                <dd className="break-words text-sm font-semibold">{value || 'Chưa có thông tin'}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </section>
  );
}
