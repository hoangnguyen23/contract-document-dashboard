import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { fieldErrors } from '@/components/ui/Form';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { authApi } from '@/features/auth/api';

/** Turns two-step sign-in on (scan a QR code, confirm one code) or off (confirm with the password). */
export function TwoFactorCard() {
  const { user, refreshSession } = useAuth();
  const { success, showApiError } = useToast();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const enabled = !!user?.twoFactorEnabled;

  useEffect(() => {
    if (!setup) return;
    let live = true;
    void QRCode.toDataURL(setup.uri, { margin: 1, width: 200 }).then((url) => { if (live) setQr(url); });
    return () => { live = false; };
  }, [setup]);

  const onError = (error: unknown) => { setErrors(fieldErrors(error)); showApiError(error); };
  const start = useMutation({ mutationFn: authApi.setupTwoFactor, onSuccess: (s) => { setSetup(s); setCode(''); setErrors({}); }, onError });
  const enable = useMutation({
    mutationFn: () => authApi.enableTwoFactor(code),
    onSuccess: async () => {
      setSetup(null); setQr(''); setCode('');
      await refreshSession();
      success('Đã bật xác thực 2 lớp', 'Từ lần đăng nhập sau, hệ thống sẽ hỏi thêm mã trong ứng dụng.');
    },
    onError,
  });
  const disable = useMutation({
    mutationFn: () => authApi.disableTwoFactor(password),
    onSuccess: async () => { setPassword(''); setErrors({}); await refreshSession(); success('Đã tắt xác thực 2 lớp'); },
    onError,
  });

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-slate-900 dark:text-white">Xác thực 2 lớp</h2>
        {enabled ? <Badge variant="emerald">Đang bật</Badge> : <Badge variant="slate">Chưa bật</Badge>}
      </CardHeader>
      <CardContent className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
        {enabled ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); disable.mutate(); }}>
            <p className="basis-full">Khi đăng nhập, ngoài mật khẩu bạn cần nhập mã 6 số trong ứng dụng xác thực trên điện thoại. Nếu mất điện thoại, hãy nhờ quản trị tắt giúp.</p>
            <div className="flex-1 min-w-[14rem]">
              <Input label="Mật khẩu để tắt" type="password" autoComplete="current-password" value={password} error={errors.password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <Button type="submit" variant="outline" isLoading={disable.isPending} disabled={!password}><ShieldOff className="w-4 h-4" /> Tắt xác thực 2 lớp</Button>
          </form>
        ) : !setup ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 min-w-[16rem]">Bảo vệ tài khoản kể cả khi lộ mật khẩu: mỗi lần đăng nhập cần thêm mã 6 số từ Google Authenticator, Microsoft Authenticator hoặc ứng dụng tương tự.</p>
            <Button onClick={() => start.mutate()} isLoading={start.isPending}><ShieldCheck className="w-4 h-4" /> Bật xác thực 2 lớp</Button>
          </div>
        ) : (
          <form className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]" onSubmit={(e) => { e.preventDefault(); enable.mutate(); }}>
            <div className="rounded-xl bg-white p-2 border border-slate-200 w-[200px] h-[200px] flex items-center justify-center">
              {qr ? <img src={qr} alt="Mã QR để thêm tài khoản vào ứng dụng xác thực" width={184} height={184} /> : '…'}
            </div>
            <div className="space-y-3">
              <ol className="list-decimal pl-5 space-y-1">
                <li>Mở ứng dụng xác thực trên điện thoại và quét mã QR.</li>
                <li>Không quét được? Nhập khóa: <code className="font-mono text-xs break-all bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code></li>
                <li>Nhập mã 6 số ứng dụng đang hiển thị để xác nhận.</li>
              </ol>
              <Input label="Mã 6 số" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} error={errors.code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              <div className="flex gap-2">
                <Button type="submit" isLoading={enable.isPending} disabled={code.length !== 6}>Xác nhận và bật</Button>
                <Button type="button" variant="ghost" onClick={() => { setSetup(null); setQr(''); }}>Hủy</Button>
              </div>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
