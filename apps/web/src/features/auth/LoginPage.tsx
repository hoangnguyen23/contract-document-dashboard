import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useAuth } from '@/context/AuthContext';
import { Archive, Lock, User, AlertCircle, KeyRound, Info, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent } from '@/components/ui/Card';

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
    <div className="min-h-screen bg-slate-950 flex flex-col justify-center items-center p-6 relative overflow-hidden">
      {/* Background Glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-md w-full relative z-10 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex p-3 rounded-2xl bg-indigo-600/10 border border-indigo-500/20 text-indigo-400 mb-2">
            <Archive className="w-10 h-10" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Kho lưu trữ hồ sơ
          </h1>
          <p className="text-sm text-slate-400">
            Lưu trữ và tra cứu hồ sơ khách hàng doanh nghiệp
          </p>
        </div>

        {/* Login Card */}
        <Card className="bg-slate-900/90 border-slate-800 shadow-2xl backdrop-blur">
          <CardContent className="p-8 space-y-6">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {idle && !errorMessage && (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-start gap-2.5">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Bạn đã được đăng xuất vì không thao tác trong một thời gian. Vui lòng đăng nhập lại.</span>
                </div>
              )}
              {errorMessage && (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <Input
                label="Tên đăng nhập"
                placeholder="Nhập tên tài khoản..."
                icon={<User className="w-4 h-4" />}
                error={errors.username?.message}
                {...register('username')}
              />

              <Input
                label="Mật khẩu"
                type="password"
                placeholder="Nhập mật khẩu..."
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
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              )}

              <Button type="submit" className="w-full py-2.5 mt-2" isLoading={isLoading} disabled={needCode && code.length !== 6}>
                Đăng nhập hệ thống
              </Button>
            </form>

            {import.meta.env.DEV && import.meta.env.VITE_DEMO_PASSWORD && (
              <section className="pt-4 border-t border-slate-800 space-y-3">
                <h2 className="flex gap-2 items-center text-sm font-semibold text-slate-200">
                  <KeyRound size={16} className="text-indigo-400" />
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
                      className="p-2.5 rounded-lg bg-slate-800/80 border border-slate-700/60 text-left text-slate-300 hover:bg-slate-700/80 transition-colors disabled:opacity-50"
                    >
                      <span className="font-semibold block text-indigo-300">{label}</span>
                      <span className="text-slate-400">demo.{id}</span>
                    </button>
                  ))}
                </div>
                <p className="flex gap-2 items-center text-xs text-slate-400">
                  <Info size={16} className="shrink-0" />
                  Bấm để đăng nhập nhanh (chỉ dùng với dữ liệu mô phỏng).
                </p>
              </section>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
