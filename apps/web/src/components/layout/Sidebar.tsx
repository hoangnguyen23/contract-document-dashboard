import React from 'react';
import { NavLink } from 'react-router-dom';
import { Archive, BarChart3, Boxes, Columns3, Link2, ListChecks, Network, SpellCheck, Gauge, Hourglass, Building, Building2, ClipboardList, KeyRound, ShieldAlert, FolderOpen, History, LayoutDashboard, Search, Settings, Tags, Users, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePermission } from '@/hooks/usePermission';
import { cn } from '@/components/ui/Button';
import { initials, roleLabels } from '@/lib/format';
import { pageTitles } from './pageTitles';

interface NavItem { path: string; icon: React.ReactNode; show: boolean }

export const Sidebar: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
  const { user } = useAuth();
  const { canViewAudit, canManageSystem } = usePermission();
  const groups: { group: string; items: NavItem[] }[] = [
    {
      group: 'Lưu trữ hồ sơ',
      items: [
        { path: '/my-work', icon: <ListChecks className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/dashboard', icon: <LayoutDashboard className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/search', icon: <Search className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/customers', icon: <Building2 className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/dossiers', icon: <FolderOpen className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/board', icon: <Columns3 className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/network', icon: <Network className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/paper-storage', icon: <Boxes className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/access-requests', icon: <KeyRound className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
      ],
    },
    {
      group: 'Kiểm soát',
      items: [
        { path: '/audit-logs', icon: <History className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canViewAudit },
        { path: '/insights', icon: <BarChart3 className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
        { path: '/audit-chain', icon: <Link2 className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/retention', icon: <Hourglass className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canViewAudit },
        { path: '/access-alerts', icon: <ShieldAlert className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canViewAudit },
      ],
    },
    {
      group: 'Quản trị hệ thống',
      items: [
        { path: '/users', icon: <Users className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/branches', icon: <Building className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/document-types', icon: <Tags className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/dossier-types', icon: <ClipboardList className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/abbreviations', icon: <SpellCheck className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/ai-accuracy', icon: <Gauge className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: canManageSystem },
        { path: '/settings', icon: <Settings className="w-[18px] h-[18px]" strokeWidth={1.9} />, show: true },
      ],
    },
  ];

  return (
    <aside className="relative w-64 bg-[#0b1120] text-slate-300 flex flex-col h-screen select-none shrink-0 border-r border-white/[0.06]">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-[radial-gradient(120%_80%_at_0%_0%,rgb(56_107_243/0.22),transparent_70%)]" />
      <div className="relative h-16 flex items-center justify-between px-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-indigo-400 to-indigo-700 flex items-center justify-center text-white shadow-lg shadow-indigo-900/40 ring-1 ring-inset ring-white/20">
            <Archive className="w-[18px] h-[18px]" strokeWidth={2} />
          </div>
          <div className="leading-tight">
            <p className="font-display font-semibold text-[15px] text-white tracking-tight">Kho hồ sơ</p>
            <p className="text-[11px] text-slate-400">Lưu trữ & tra cứu</p>
          </div>
        </div>
        {onClose && (
          <button onClick={onClose} className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10" aria-label="Đóng thanh điều hướng">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <nav className="branch-navigation relative flex flex-col flex-1 overflow-y-auto px-3 pt-3 pb-6 gap-6 [&>div]:shrink-0 [scrollbar-color:rgb(255_255_255/0.12)_transparent]">
        {groups.map((group) => {
          const visible = group.items.filter((item) => item.show);
          if (visible.length === 0) return null;
          return (
            <div key={group.group} className="space-y-1">
              <h3 className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500">{group.group}</h3>
              <div className="space-y-px">
                {visible.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onClose}
                    className={({ isActive }) => cn(
                      'group relative flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors',
                      isActive
                        ? 'bg-white/[0.08] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] before:absolute before:-left-3 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:bg-indigo-400'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]',
                    )}
                  >
                    {({ isActive }) => (
                      <>
                        <span className={cn('shrink-0 transition-colors', isActive ? 'text-indigo-300' : 'text-slate-500 group-hover:text-slate-300')}>{item.icon}</span>
                        <span className="truncate">{pageTitles[item.path]}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="relative p-3 border-t border-white/[0.06]">
        <div className="flex items-center gap-3 px-2 py-2 rounded-lg">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-slate-600 to-slate-800 ring-1 ring-white/10 text-slate-100 flex items-center justify-center font-semibold text-[11px] uppercase">
            {initials(user?.displayName || user?.username || 'U')}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-medium text-slate-100 truncate">{user?.displayName}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {user ? roleLabels[user.role] : ''}{user?.branchCode ? ` · ${user.branchCode}` : ' · Toàn hệ thống'}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};
