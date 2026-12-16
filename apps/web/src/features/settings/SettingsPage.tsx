import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { fieldErrors } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/Page';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime, roleLabels } from '@/lib/format';
import { TwoFactorCard } from './TwoFactorCard';

export default function SettingsPage() {
  const { user, session } = useAuth();
  const { success, showApiError } = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = useMutation({
    mutationFn: () => archiveApi.changeOwnPassword(current, next),
    onSuccess: () => { success('Đã đổi mật khẩu'); setCurrent(''); setNext(''); setConfirm(''); setErrors({}); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const e: Record<string, string> = {};
    if (next.length < 8) e.newPassword = 'Mật khẩu mới tối thiểu 8 ký tự.';
    if (next !== confirm) e.confirm = 'Mật khẩu nhập lại không khớp.';
    setErrors(e);
    if (Object.keys(e).length === 0) change.mutate();
  }
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader title="Tài khoản của tôi" />
      <Card>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 text-sm">
            <div><dt className="text-xs text-slate-500">Họ tên</dt><dd className="font-semibold">{user?.displayName}</dd></div>
            <div><dt className="text-xs text-slate-500">Tên đăng nhập</dt><dd className="font-mono">{user?.username}</dd></div>
            <div><dt className="text-xs text-slate-500">Vai trò</dt><dd>{user ? roleLabels[user.role] : ''}</dd></div>
            <div><dt className="text-xs text-slate-500">Chi nhánh</dt><dd>{user?.branchName ?? 'Toàn hệ thống'}</dd></div>
            <div><dt className="text-xs text-slate-500">Phiên hết hạn lúc</dt><dd>{formatDateTime(session?.expiresAt)}</dd></div>
            <div><dt className="text-xs text-slate-500">Tự đăng xuất khi không thao tác</dt><dd>{session?.idleMinutes ?? 30} phút</dd></div>
          </dl>
        </CardContent>
      </Card>
      <TwoFactorCard />
      <Card>
        <CardHeader><h2 className="font-semibold text-slate-900 dark:text-white">Đổi mật khẩu</h2></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-3">
            <Input label="Mật khẩu hiện tại" type="password" autoComplete="current-password" value={current} error={errors.currentPassword} onChange={(e) => setCurrent(e.target.value)} />
            <Input label="Mật khẩu mới" type="password" autoComplete="new-password" value={next} error={errors.newPassword} onChange={(e) => setNext(e.target.value)} />
            <Input label="Nhập lại" type="password" autoComplete="new-password" value={confirm} error={errors.confirm} onChange={(e) => setConfirm(e.target.value)} />
            <div className="sm:col-span-3"><Button type="submit" isLoading={change.isPending}>Đổi mật khẩu</Button></div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
