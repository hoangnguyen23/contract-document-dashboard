import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { authApi } from '@/features/auth/api';

const KEY = 'archive.lastActivity';
const EVENTS = ['mousedown', 'mousemove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const WARN_SECONDS = 60;
const PING_MS = 5 * 60 * 1000;

/** Last activity across every open tab of the app, so working in one tab keeps the others signed in. */
function lastActivity(local: number): number {
  try {
    return Math.max(local, Number(localStorage.getItem(KEY) ?? 0));
  } catch {
    return local;
  }
}

/**
 * Signs the user out after the idle period the server enforces (default 30 minutes), with a one-minute warning.
 * While the user is active, the server session is pinged every few minutes so reading a long file does not end it.
 */
export function IdleGuard() {
  const { session, logout } = useAuth();
  const idleMs = (session?.idleMinutes ?? 30) * 60 * 1000;
  const last = useRef(0);
  const lastPing = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const logoutRef = useRef(logout);
  useEffect(() => { logoutRef.current = logout; }, [logout]);

  useEffect(() => {
    let lastWrite = 0;
    const touch = () => {
      const now = Date.now();
      last.current = now;
      if (now - lastWrite > 5000) {
        lastWrite = now;
        try { localStorage.setItem(KEY, String(now)); } catch { /* private mode: this tab only */ }
      }
    };
    touch();
    lastPing.current = Date.now();
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));

    const timer = window.setInterval(() => {
      const now = Date.now();
      const idle = now - lastActivity(last.current);
      if (idle >= idleMs) {
        window.clearInterval(timer);
        void logoutRef.current().finally(() => window.location.replace('/login?reason=idle'));
        return;
      }
      setSecondsLeft(idle >= idleMs - WARN_SECONDS * 1000 ? Math.ceil((idleMs - idle) / 1000) : null);
      if (idle < PING_MS && now - lastPing.current > PING_MS) {
        lastPing.current = now;
        void authApi.ping().catch(() => undefined);
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
    };
  }, [idleMs]);

  function stay() {
    last.current = Date.now();
    lastPing.current = Date.now();
    try { localStorage.setItem(KEY, String(last.current)); } catch { /* ignore */ }
    setSecondsLeft(null);
    void authApi.ping().catch(() => undefined);
  }

  return (
    <Modal open={secondsLeft !== null} onClose={stay} title="Bạn vẫn đang làm việc chứ?" footer={
      <>
        <Button variant="outline" onClick={() => void logout().finally(() => window.location.replace('/login'))}>Đăng xuất</Button>
        <Button onClick={stay}>Tiếp tục làm việc</Button>
      </>
    }>
      <p className="flex items-start gap-3 text-sm text-slate-600 dark:text-slate-300">
        <Clock className="w-5 h-5 shrink-0 text-amber-500" />
        <span>Để bảo vệ hồ sơ, hệ thống sẽ tự đăng xuất sau <b className="tabular-nums">{secondsLeft} giây</b> nữa vì bạn không thao tác trong {session?.idleMinutes ?? 30} phút.</span>
      </p>
    </Modal>
  );
}
