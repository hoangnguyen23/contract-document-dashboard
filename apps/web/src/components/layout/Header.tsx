import React from 'react';
import { useLocation } from 'react-router-dom';
import { LogOut, Menu, Shield } from 'lucide-react';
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
  return (
    <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-4 md:px-8 z-10 shrink-0">
      <div className="flex items-center gap-3">
        <button className="md:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onMenuClick} aria-label="Mở menu">
          <Menu className="w-5 h-5" />
        </button>
        <span aria-current="page" className="font-semibold text-sm text-slate-800 dark:text-slate-100">{titleFor(pathname)}</span>
      </div>
      <div className="flex items-center gap-3">
        <ThemeToggle />
        <div className="text-right hidden sm:block">
          <p className="text-xs font-bold text-slate-900 dark:text-white">{user?.displayName}</p>
          <div className="flex items-center justify-end gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
            <Shield className="w-3 h-3" />
            <span>{user ? roleLabels[user.role] : ''}{user?.branchName ? ` · ${user.branchName}` : ''}</span>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void logout().catch((error) => showApiError(error))} title="Đăng xuất">
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">Đăng xuất</span>
        </Button>
      </div>
    </header>
  );
};
