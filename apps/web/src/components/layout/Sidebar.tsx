import React from 'react';
import { NavLink } from 'react-router-dom';
import { Archive, Boxes, Hourglass, Building, Building2, ClipboardList, KeyRound, ShieldAlert, FolderOpen, History, LayoutDashboard, Search, Settings, Tags, Users, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePermission } from '@/hooks/usePermission';
import { cn } from '@/components/ui/Button';
import { roleLabels } from '@/lib/format';
import { pageTitles } from './pageTitles';

interface NavItem { path: string; icon: React.ReactNode; show: boolean }

export const Sidebar: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
  const { user } = useAuth();
  const { canViewAudit, canManageSystem } = usePermission();
  const groups: { group: string; items: NavItem[] }[] = [
    {
      group: 'Lưu trữ hồ sơ',
      items: [
        { path: '/dashboard', icon: <LayoutDashboard className="w-5 h-5" />, show: true },
        { path: '/search', icon: <Search className="w-5 h-5" />, show: true },
        { path: '/customers', icon: <Building2 className="w-5 h-5" />, show: true },
        { path: '/dossiers', icon: <FolderOpen className="w-5 h-5" />, show: true },
        { path: '/paper-storage', icon: <Boxes className="w-5 h-5" />, show: true },
        { path: '/access-requests', icon: <KeyRound className="w-5 h-5" />, show: true },
      ],
    },
    {
      group: 'Kiểm soát',
      items: [
        { path: '/audit-logs', icon: <History className="w-5 h-5" />, show: canViewAudit },
        { path: '/retention', icon: <Hourglass className="w-5 h-5" />, show: canViewAudit },
        { path: '/access-alerts', icon: <ShieldAlert className="w-5 h-5" />, show: canViewAudit },
      ],
    },
    {
      group: 'Quản trị hệ thống',
      items: [
        { path: '/users', icon: <Users className="w-5 h-5" />, show: canManageSystem },
        { path: '/branches', icon: <Building className="w-5 h-5" />, show: canManageSystem },
        { path: '/document-types', icon: <Tags className="w-5 h-5" />, show: canManageSystem },
        { path: '/dossier-types', icon: <ClipboardList className="w-5 h-5" />, show: canManageSystem },
        { path: '/settings', icon: <Settings className="w-5 h-5" />, show: true },
      ],
    },
  ];

  return (
    <aside className="w-72 bg-slate-900 border-r border-slate-800 flex flex-col h-screen select-none shrink-0">
      <div className="h-16 flex items-center justify-between px-6 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
            <Archive className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-bold text-sm tracking-wide text-white leading-tight">KHO HỒ SƠ</h1>
            <p className="text-[10px] text-slate-400 font-medium tracking-wider uppercase">Lưu trữ & tra cứu</p>
          </div>
        </div>
        {onClose && (
          <button onClick={onClose} className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800" aria-label="Đóng thanh điều hướng">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <nav className="branch-navigation flex flex-col flex-1 overflow-y-auto px-4 py-6 gap-6 [&>div]:shrink-0">
        {groups.map((group) => {
          const visible = group.items.filter((item) => item.show);
          if (visible.length === 0) return null;
          return (
            <div key={group.group} className="space-y-1.5">
              <h3 className="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">{group.group}</h3>
              <div className="space-y-0.5">
                {visible.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onClose}
                    className={({ isActive }) => cn(
                      'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all',
                      isActive ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30' : 'text-slate-300 hover:text-white hover:bg-slate-800/60',
                    )}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span>{pageTitles[item.path]}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800 bg-slate-950/40">
        <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-800/40 border border-slate-800">
          <div className="w-9 h-9 rounded-lg bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 flex items-center justify-center font-bold text-xs uppercase">
            {(user?.displayName || user?.username || 'U').slice(0, 2)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-white truncate">{user?.displayName}</p>
            <p className="text-[11px] text-slate-400 truncate">
              {user ? roleLabels[user.role] : ''}{user?.branchCode ? ` · ${user.branchCode}` : ' · Toàn hệ thống'}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};
