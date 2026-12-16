import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, ShieldOff, UserPlus } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Checkbox, Select, fieldErrors } from '@/components/ui/Form';
import { EmptyState, LoadingRows, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { roleLabels } from '@/lib/format';
import type { AppUser } from '@/types/archive';
import type { Role } from '@/types/auth';

interface Form { username: string; displayName: string; email: string; role: Role; branchId: string; active: boolean; password: string }
const empty: Form = { username: '', displayName: '', email: '', role: 'STAFF', branchId: '', active: true, password: '' };

export default function UsersPage() {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const users = useQuery({ queryKey: ['users'], queryFn: archiveApi.users });
  const branches = useQuery({ queryKey: ['branches'], queryFn: archiveApi.branches });
  const [editing, setEditing] = useState<AppUser | 'new' | null>(null);
  const [resetting, setResetting] = useState<AppUser | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const openForm = (user: AppUser | 'new') => {
    setErrors({});
    setEditing(user);
    setForm(user === 'new' ? empty : { username: user.username, displayName: user.displayName, email: user.email ?? '', role: user.role,
      branchId: user.branchId ?? '', active: user.active, password: '' });
  };
  const onError = (error: unknown) => { setErrors(fieldErrors(error)); showApiError(error); };
  const save = useMutation({
    mutationFn: () => {
      const branchId = form.role === 'ADMIN' ? (form.branchId || null) : form.branchId;
      return editing === 'new'
        ? archiveApi.createUser({ username: form.username, displayName: form.displayName, email: form.email, role: form.role, branchId, password: form.password })
        : archiveApi.updateUser((editing as AppUser).id, { displayName: form.displayName, email: form.email, role: form.role, branchId, active: form.active });
    },
    onSuccess: (u) => { success('Đã lưu người dùng', u.username); setEditing(null); void client.invalidateQueries({ queryKey: ['users'] }); },
    onError,
  });
  const reset = useMutation({
    mutationFn: () => archiveApi.resetPassword(resetting!.id, password),
    onSuccess: () => { success('Đã đặt lại mật khẩu', 'Các phiên đăng nhập cũ của người dùng đã bị đóng.'); setResetting(null); setPassword(''); },
    onError,
  });
  const [resetting2fa, setResetting2fa] = useState<AppUser | null>(null);
  const reset2fa = useMutation({
    mutationFn: () => archiveApi.resetTwoFactor(resetting2fa!.id),
    onSuccess: () => { success('Đã tắt xác thực 2 lớp', 'Người dùng đăng nhập lại bằng mật khẩu và có thể bật lại.'); setResetting2fa(null); void client.invalidateQueries({ queryKey: ['users'] }); },
    onError,
  });
  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader title="Người dùng" description="Ba vai trò: Nhân viên và Kiểm soát viên làm việc trong một chi nhánh, Quản trị xem toàn hệ thống."
        actions={<Button onClick={() => openForm('new')}><UserPlus className="w-4 h-4" /> Thêm người dùng</Button>} />
      <Card>
        {users.isLoading ? <LoadingRows /> : users.data?.length ? (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead><tr><th className={thClass}>Người dùng</th><th className={thClass}>Vai trò</th><th className={thClass}>Chi nhánh</th><th className={thClass}>Trạng thái</th><th className={thClass}></th></tr></thead>
              <tbody>
                {users.data.map((u) => (
                  <tr key={u.id} className={rowClass}>
                    <td className={tdClass} data-label="Người dùng"><span className="font-semibold text-slate-900 dark:text-white">{u.displayName}</span><p className="text-xs text-slate-500 font-mono">{u.username}{u.email ? ` · ${u.email}` : ''}</p></td>
                    <td className={tdClass} data-label="Vai trò"><Badge variant={u.role === 'ADMIN' ? 'indigo' : u.role === 'SUPERVISOR' ? 'sky' : 'slate'}>{roleLabels[u.role]}</Badge></td>
                    <td className={tdClass} data-label="Chi nhánh">{u.branchCode ? `${u.branchCode} · ${u.branchName}` : 'Toàn hệ thống'}</td>
                    <td className={tdClass} data-label="Trạng thái">{u.active ? <Badge variant="emerald">Hoạt động</Badge> : <Badge variant="rose">Đã khóa</Badge>}
                      {u.twoFactorEnabled && <Badge variant="indigo" className="ml-1.5">2 lớp</Badge>}</td>
                    <td className={`${tdClass} text-right whitespace-nowrap !py-1.5 align-middle`} data-label="">
                      <Button size="sm" variant="ghost" onClick={() => openForm(u)}><Pencil className="w-3.5 h-3.5" /> Sửa</Button>
                      <Button size="sm" variant="ghost" onClick={() => { setErrors({}); setPassword(''); setResetting(u); }}><KeyRound className="w-3.5 h-3.5" /> Mật khẩu</Button>
                      {u.twoFactorEnabled && <Button size="sm" variant="ghost" onClick={() => setResetting2fa(u)}><ShieldOff className="w-3.5 h-3.5" /> Tắt 2 lớp</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="Chưa có người dùng" />}
      </Card>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Thêm người dùng' : 'Sửa người dùng'} footer={
        <><Button variant="outline" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button></>
      }>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Tên đăng nhập" value={form.username} error={errors.username} disabled={editing !== 'new'} onChange={set('username')} />
          <Input label="Họ tên" value={form.displayName} error={errors.displayName} onChange={set('displayName')} />
          <div className="sm:col-span-2"><Input label="Email" type="email" value={form.email} error={errors.email} onChange={set('email')} /></div>
          <Select label="Vai trò" value={form.role} error={errors.role} onChange={set('role')}>
            {(Object.keys(roleLabels) as Role[]).map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}
          </Select>
          <Select label={form.role === 'ADMIN' ? 'Chi nhánh (không bắt buộc)' : 'Chi nhánh'} value={form.branchId} error={errors.branchId} onChange={set('branchId')}>
            <option value="">{form.role === 'ADMIN' ? 'Toàn hệ thống' : 'Chọn chi nhánh'}</option>
            {branches.data?.filter((b) => b.active || b.id === form.branchId).map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
          </Select>
          {editing === 'new'
            ? <div className="sm:col-span-2"><Input label="Mật khẩu ban đầu (tối thiểu 8 ký tự)" type="password" autoComplete="new-password" value={form.password} error={errors.password} onChange={set('password')} /></div>
            : <div className="sm:col-span-2"><Checkbox label="Tài khoản đang hoạt động" hint="Bỏ chọn để khóa tài khoản và đăng xuất ngay." checked={form.active} onChange={(v) => setForm((f) => ({ ...f, active: v }))} /></div>}
        </div>
      </Modal>

      <Modal open={resetting2fa !== null} onClose={() => setResetting2fa(null)} title={`Tắt xác thực 2 lớp cho ${resetting2fa?.username ?? ''}`} footer={
        <>
          <Button variant="outline" onClick={() => setResetting2fa(null)}>Không</Button>
          <Button variant="danger" isLoading={reset2fa.isPending} onClick={() => reset2fa.mutate()}>Tắt và đăng xuất người dùng</Button>
        </>
      }>
        <p className="text-sm text-slate-600 dark:text-slate-300">Dùng khi người dùng mất hoặc đổi điện thoại. Các phiên đăng nhập hiện tại của họ sẽ bị đóng; lần đăng nhập sau chỉ cần mật khẩu, rồi họ tự bật lại trong Tài khoản của tôi.</p>
      </Modal>
      <Modal open={resetting !== null} onClose={() => setResetting(null)} title={`Đặt lại mật khẩu cho ${resetting?.username ?? ''}`} footer={
        <><Button variant="outline" onClick={() => setResetting(null)}>Hủy</Button><Button onClick={() => reset.mutate()} isLoading={reset.isPending}>Đặt lại</Button></>
      }>
        <Input label="Mật khẩu mới (tối thiểu 8 ký tự)" type="password" autoComplete="new-password" value={password} error={errors.password} onChange={(e) => setPassword(e.target.value)} />
      </Modal>
    </div>
  );
}
