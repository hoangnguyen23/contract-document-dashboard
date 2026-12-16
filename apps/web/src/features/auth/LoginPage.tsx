import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useAuth } from '@/context/AuthContext';
import { Archive, Lock, User, AlertCircle, KeyRound, Info, ShieldCheck, FileSearch, ScrollText } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

const loginSchema = z.object({
  username: z.string().min(1, 'Vui lòng nhập tên đăng nhập'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

type LoginFormData = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  // Second step for accounts with two-step sign-in: the 6-digit code from the authenticator app.
  const [needCode, setNeedCode] = useState(false);
  const [code, setCode] = useState('');
  const idle = new URLSearchParams(window.location.search).get('reason') === 'idle';

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      await login(data.username, data.password, needCode ? code : undefined);
    } catch (err: unknown) {
      const error = err as { detail?: string; message?: string; code?: string };
      if (error.code === 'TWO_FACTOR_REQUIRED') { setNeedCode(true); setCode(''); return; }
      if (error.code === 'INVALID_TWO_FACTOR_CODE') setCode('');
      setErrorMessage(error.detail || error.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.');
    } finally {
      setIsLoading(false);
    }
  };

  const setDemoCredentials = async (username: string) => {
    const demoPassword = import.meta.env.VITE_DEMO_PASSWORD;
    setValue('username', username);
    if (!demoPassword) {
      setErrorMessage('Chưa cấu hình VITE_DEMO_PASSWORD cho tài khoản demo.');
      return;
    }
    setValue('password', demoPassword);
    setErrorMessage(null);
    setIsLoading(true);
    try {
      await login(username, demoPassword);
    } catch (err: unknown) {
      const error = err as { detail?: string; message?: string; code?: string };
      if (error.code === 'TWO_FACTOR_REQUIRED') { setNeedCode(true); setCode(''); return; }
      setErrorMessage(error.detail || error.message || 'Đăng nhập tài khoản demo không thành công.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] bg-white dark:bg-slate-950">
      {/* Brand panel: what the archive is, shown beside the form on wide screens. */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#0b1120] px-12 py-10 text-white">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(90%_60%_at_10%_0%,rgb(56_107_243/0.35),transparent_65%),radial-gradient(70%_60%_at_100%_100%,rgb(35_79_230/0.25),transparent_60%)]" />
        <div aria-hidden className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgb(255_255_255)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(80%_70%_at_30%_30%,black,transparent)]" />
        <div className="relative flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-400 to-indigo-700 flex items-center justify-center shadow-lg shadow-indigo-900/50 ring-1 ring-inset ring-white/20">
            <Archive className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <p className="font-display font-semibold text-base tracking-tight">Kho hồ sơ</p>
            <p className="text-xs text-slate-400">Lưu trữ & tra cứu</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <h1 className="font-display text-[40px] leading-[1.1] font-semibold tracking-tight text-balance">
            Kho lưu trữ hồ sơ
          </h1>
          <p className="mt-4 text-lg text-slate-300 text-pretty">
            Lưu trữ và tra cứu hồ sơ khách hàng doanh nghiệp
          </p>
          <ul className="mt-10 space-y-5">
            {[
              [FileSearch, 'Tra cứu trong nội dung tài liệu', 'Tìm theo số hiệu, khách hàng, mã hồ sơ hoặc chữ trong tệp, gõ không dấu cũng được.'],
              [Lock, 'Tệp được quét virus và mã hóa', 'Mỗi tài liệu tải lên đều được kiểm tra trước khi lưu vào kho.'],
              [ScrollText, 'Mọi thao tác đều có nhật ký', 'Ai xem, ai tải, ai sửa đều được ghi lại và kiểm tra được tính toàn vẹn.'],
            ].map(([Icon, title, text]) => {
              const I = Icon as typeof Lock;
              return (
                <li key={title as string} className="flex gap-4">
                  <span className="mt-0.5 grid place-items-center w-9 h-9 shrink-0 rounded-lg bg-white/[0.06] ring-1 ring-inset ring-white/10 text-indigo-300"><I className="w-[18px] h-[18px]" /></span>
                  <span>
                    <span className="block font-medium text-slate-100">{title as string}</span>
                    <span className="block text-sm text-slate-400 mt-0.5">{text as string}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500">Chỉ dành cho cán bộ được cấp tài khoản. Mọi lượt truy cập đều được ghi nhật ký.</p>
      </aside>

      <main className="relative flex flex-col justify-center items-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-[400px] space-y-8">
          <div className="space-y-2">
            <div className="lg:hidden mb-6 inline-flex w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 items-center justify-center text-white shadow-lg shadow-indigo-600/25">
              <Archive className="w-5 h-5" />
            </div>
            <h2 className="text-2xl font-semibold text-slate-900 dark:text-white">Đăng nhập</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Dùng tài khoản được ngân hàng cấp để vào kho hồ sơ.</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {idle && !errorMessage && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/20 dark:text-amber-300 text-[13px] flex items-start gap-2.5">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Bạn đã được đăng xuất vì không thao tác trong một thời gian. Vui lòng đăng nhập lại.</span>
              </div>
            )}
            {errorMessage && (
              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-300 text-[13px] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <Input
              label="Tên đăng nhập"
              placeholder="Nhập tên tài khoản"
              autoComplete="username"
              className="h-11"
              icon={<User className="w-4 h-4" />}
              error={errors.username?.message}
              {...register('username')}
            />

            <Input
              label="Mật khẩu"
              type="password"
              placeholder="Nhập mật khẩu"
              autoComplete="current-password"
              className="h-11"
              icon={<Lock className="w-4 h-4" />}
              error={errors.password?.message}
              {...register('password')}
            />

            {needCode && (
              <Input
                label="Mã xác thực 2 lớp"
                placeholder="6 số trong ứng dụng xác thực"
                icon={<ShieldCheck className="w-4 h-4" />}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                className="h-11 tracking-[0.3em] font-medium"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            )}

            <Button type="submit" size="lg" className="w-full !mt-6" isLoading={isLoading} disabled={needCode && code.length !== 6}>
              Đăng nhập hệ thống
            </Button>
          </form>

          {import.meta.env.DEV && import.meta.env.VITE_DEMO_PASSWORD && (
            <section className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="flex gap-2 items-center text-sm font-medium text-slate-700 dark:text-slate-200">
                <KeyRound size={16} className="text-indigo-500 dark:text-indigo-400" />
                Tài khoản mô phỏng
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  ["staff", "Nhân viên · B01"],
                  ["supervisor", "Kiểm soát viên · B01"],
                  ["staff2", "Nhân viên · B02"],
                  ["supervisor2", "Kiểm soát viên · B02"],
                  ["admin", "Quản trị hệ thống"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void setDemoCredentials("demo." + id)}
                    className="group px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-left hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/5 transition-colors disabled:opacity-50"
                  >
                    <span className="font-medium block text-slate-800 dark:text-slate-100 group-hover:text-indigo-700 dark:group-hover:text-indigo-300">{label}</span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">demo.{id}</span>
                  </button>
                ))}
              </div>
              <p className="flex gap-2 items-center text-xs text-slate-500 dark:text-slate-400">
                <Info size={14} className="shrink-0" />
                Bấm để đăng nhập nhanh (chỉ dùng với dữ liệu mô phỏng).
              </p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};
