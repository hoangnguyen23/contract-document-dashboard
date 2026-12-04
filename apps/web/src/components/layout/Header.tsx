import React from 'react';
import { useAuth } from '@/context/AuthContext';
import { LogOut, Shield, ChevronRight, Menu } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import { WorkAlerts } from '@/features/work-inbox/WorkAlerts';

interface HeaderProps {
  breadcrumbs?: { label: string; href?: string }[];
  onMenuClick?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ breadcrumbs = [{ label: 'Trang chủ' }], onMenuClick }) => {
  const { user, logout } = useAuth();
  const { showApiError } = useToast();

  return (
    <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-4 md:px-8 z-10 shrink-0">
      {/* Left: hamburger (mobile) + breadcrumb */}
      <div className="flex items-center gap-3">
        {/* Hamburger — mobile only */}
        <button
          className="md:hidden p-2 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 transition-colors"
          onClick={onMenuClick}
          aria-label="Mở menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-slate-500">
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <ChevronRight className="w-4 h-4 text-slate-400" />}
              <span className={idx === breadcrumbs.length - 1 ? 'font-semibold text-slate-900 dark:text-white' : 'hover:text-slate-700'}>
                {crumb.label}
              </span>
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-4">
        <WorkAlerts />

        <div className="h-6 w-px bg-slate-200 dark:bg-slate-800"></div>

        {/* Profile Pill & Logout */}
        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <p className="text-xs font-bold text-slate-900 dark:text-white">{user?.displayName || user?.username}</p>
            <div className="flex items-center justify-end gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
              <Shield className="w-3 h-3" />
              <span>{user?.roles?.[0] || 'User'}</span>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => void logout().catch(error => showApiError(error))}
            className="text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
            title="Đăng xuất khỏi hệ thống"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Đăng xuất</span>
          </Button>
        </div>
      </div>
    </header>
  );
};
