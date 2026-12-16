import React from 'react';
import { useLocation } from 'react-router-dom';
import { LogOut, Menu, Search, Shield } from 'lucide-react';
import { useLive } from '@/context/LiveContext';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/ui/Button';
import { roleLabels } from '@/lib/format';
import { titleFor } from './pageTitles';
import { ThemeToggle } from './ThemeToggle';

export const Header: React.FC<{ onMenuClick?: () => void }> = ({ onMenuClick }) => {
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const { showApiError } = useToast();
  const live = useLive();
  return (
    <header className="h-14 bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 px-4 md:px-8 z-10 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <button className="md:hidden -ml-1 p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onMenuClick} aria-label="Mở menu">
          <Menu className="w-5 h-5" />
        </button>
        <span className="hidden sm:inline text-sm text-slate-400 dark:text-slate-500">Kho hồ sơ</span>
        <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden>/</span>
        <span aria-current="page" className="font-medium text-sm text-slate-800 dark:text-slate-100 truncate">{titleFor(pathname)}</span>
      </div>
      <div className="flex items-center gap-1.5 sm:gap-3">
        <button type="button" onClick={() => window.dispatchEvent(new Event('open-palette'))} aria-label="Tìm nhanh (Ctrl+K)"
          className="hidden md:flex items-center gap-2 h-8 w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-2.5 text-[13px] text-slate-400 hover:border-slate-300 dark:hover:border-slate-600">
          <Search className="w-3.5 h-3.5" /> Tìm nhanh…
          <kbd className="ml-auto rounded border border-slate-300 dark:border-slate-600 px-1 font-mono text-[10.5px]">Ctrl K</kbd>
        </button>
        <span title={live.state === 'live' ? 'Đang nhận cập nhật tức thời' : live.state === 'connecting' ? 'Đang kết nối…' : 'Mất kết nối cập nhật tức thời, đang thử lại'}
          className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500" data-testid="live-state" data-state={live.state}>
          <span className={`relative w-2 h-2 rounded-full ${live.state === 'live' ? 'bg-emerald-500' : live.state === 'connecting' ? 'bg-amber-400' : 'bg-slate-400'}`}>
            {live.state === 'live' && <span className="absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-60" />}
          </span>
          {live.state === 'live' ? 'Trực tiếp' : live.state === 'connecting' ? 'Đang nối' : 'Ngoại tuyến'}
        </span>
        {/* The sidebar already shows the name on wide screens; here the role and branch, as a quiet chip. */}
        <div className="text-right hidden sm:block md:hidden leading-tight">
          <p className="text-[13px] font-medium text-slate-900 dark:text-white">{user?.displayName}</p>
        </div>
        <div className="hidden sm:flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 pl-2 pr-2.5 py-1 text-xs text-slate-600 dark:text-slate-300">
          <Shield className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
          <span>{user ? roleLabels[user.role] : ''}{user?.branchName ? ` · ${user.branchName}` : ''}</span>
        </div>
        <span className="hidden sm:block h-6 w-px bg-slate-200 dark:bg-slate-800" aria-hidden />
        <ThemeToggle />
        <Button variant="ghost" size="sm" onClick={() => void logout().catch((error) => showApiError(error))} title="Đăng xuất">
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">Đăng xuất</span>
        </Button>
      </div>
    </header>
  );
};
