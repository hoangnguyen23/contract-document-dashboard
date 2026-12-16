import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, CornerDownLeft, FileText, FolderOpen, Search, Sparkles } from 'lucide-react';
import { insightApi } from '@/lib/insightApi';
import { useDebounced } from '@/hooks/useDebounced';
import { usePermission } from '@/hooks/usePermission';
import { fold } from '@/lib/text';
import type { QuickResult } from '@/types/insights';
import { pageTitles } from './pageTitles';

interface Item { key: string; group: string; title: string; subtitle?: string; to: string; icon: ReactNode }

const RECENT = 'palette.recent';
const adminOnly = new Set(['/users', '/branches', '/document-types', '/dossier-types', '/ai-accuracy', '/audit-chain', '/abbreviations']);
const supervisorOnly = new Set(['/audit-logs', '/retention', '/access-alerts']);

function readRecent(): Item[] {
  try { return (JSON.parse(localStorage.getItem(RECENT) ?? '[]') as Item[]).slice(0, 5); } catch { return []; }
}

const icons: Record<QuickResult['kind'], ReactNode> = {
  CUSTOMER: <Building2 className="w-4 h-4" />,
  DOSSIER: <FolderOpen className="w-4 h-4" />,
  DOCUMENT: <FileText className="w-4 h-4" />,
};

/** Ctrl+K: one box to jump to any page, customer, dossier or document; Enter on the last line runs a full-text search. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { canViewAudit, canManageSystem } = usePermission();
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const term = useDebounced(q.trim(), 180);
  const found = useQuery({
    queryKey: ['quick-search', term],
    queryFn: () => insightApi.quickSearch(term),
    enabled: open && term.length >= 2,
    placeholderData: (previous) => previous,
  });

  useEffect(() => { if (open) { setQ(''); setIndex(0); window.setTimeout(() => input.current?.focus(), 20); } }, [open]);

  const items = useMemo<Item[]>(() => {
    const words = fold(q.trim());
    const pages = Object.entries(pageTitles)
      .filter(([path]) => (!adminOnly.has(path) || canManageSystem) && (!supervisorOnly.has(path) || canViewAudit))
      .filter(([, title]) => !words || fold(title).includes(words))
      .slice(0, words ? 4 : 6)
      .map(([path, title]) => ({ key: path, group: 'Đi tới trang', title, to: path, icon: <ArrowRight className="w-4 h-4" /> }));
    if (!q.trim()) return [...readRecent().map((r) => ({ ...r, group: 'Mở gần đây', icon: <FolderOpen className="w-4 h-4" /> })), ...pages];
    const data = term.length >= 2 ? found.data : undefined;
    const results = (group: string, rows: QuickResult[] = []) =>
      rows.map((r) => ({ key: r.kind + r.id, group, title: r.title, subtitle: r.subtitle, to: r.to, icon: icons[r.kind] }));
    return [
      ...results('Hồ sơ', data?.dossiers),
      ...results('Khách hàng', data?.customers),
      ...results('Tài liệu', data?.documents),
      ...pages,
      { key: 'search', group: 'Tìm toàn văn', title: `Tìm “${q.trim()}” trong nội dung mọi tài liệu`, to: `/search?q=${encodeURIComponent(q.trim())}`, icon: <Search className="w-4 h-4" /> },
    ];
  }, [q, term, found.data, canManageSystem, canViewAudit]);

  useEffect(() => { setIndex(0); }, [items.length, term]);
  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }); }, [index]);

  if (!open) return null;
  const go = (item: Item) => {
    if (item.group !== 'Đi tới trang' && item.key !== 'search') {
      const recent = [{ ...item, icon: undefined }, ...readRecent().filter((r) => r.key !== item.key)].slice(0, 5);
      localStorage.setItem(RECENT, JSON.stringify(recent));
    }
    onClose();
    navigate(item.to);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
    if (e.key === 'Enter' && items[index]) { e.preventDefault(); go(items[index]); }
    if (e.key === 'Escape') onClose();
  };
  const expanded = term.length >= 2 ? found.data?.expanded ?? [] : [];
  let lastGroup = '';

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-slate-950/50 backdrop-blur-[2px] p-4 pt-[12vh] animate-fade-in" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Tìm nhanh" onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-overlay animate-pop-in">
        <div className="flex items-center gap-3 px-4 border-b border-slate-100 dark:border-slate-800">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} aria-label="Tìm nhanh"
            placeholder="Tìm khách hàng, hồ sơ, tài liệu, trang… (gõ tắt được: hdtd, dkkd)"
            className="flex-1 h-14 bg-transparent text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none" />
          {found.isFetching && <span className="w-4 h-4 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" aria-hidden />}
          <kbd className="hidden sm:inline rounded border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">Esc</kbd>
        </div>
        {expanded.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 text-xs bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200">
            <Sparkles className="w-3.5 h-3.5" />
            {expanded.map((x) => <span key={x.typed}><b>{x.typed}</b> = {x.alsoFinds}</span>)}
          </div>
        )}
        <ul ref={list} className="max-h-[55vh] overflow-y-auto py-2" role="listbox">
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <li key={item.key} role="option" aria-selected={i === index}>
                {header && <p className="px-4 pt-2 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-slate-400">{header}</p>}
                <button type="button" data-active={i === index} onMouseMove={() => setIndex(i)} onClick={() => go(item)}
                  className={`w-full flex items-center gap-3 px-4 py-2 text-left ${i === index ? 'bg-indigo-50 dark:bg-indigo-500/15' : ''}`}>
                  <span className={`grid place-items-center w-8 h-8 rounded-lg shrink-0 ${i === index ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>{item.icon ?? <FolderOpen className="w-4 h-4" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900 dark:text-white truncate">{item.title}</span>
                    {item.subtitle && <span className="block text-xs text-slate-500 truncate">{item.subtitle}</span>}
                  </span>
                  {i === index && <CornerDownLeft className="w-4 h-4 text-indigo-500 shrink-0" />}
                </button>
              </li>
            );
          })}
          {q.trim().length >= 2 && found.data && !items.some((x) => ['Hồ sơ', 'Khách hàng', 'Tài liệu'].includes(x.group)) && <li className="px-4 py-6 text-sm text-center text-slate-500">Không thấy kết quả khớp tên. Nhấn Enter để tìm trong nội dung.</li>}
        </ul>
        <div className="flex items-center gap-4 px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
          <span>↑↓ chọn</span><span>Enter mở</span><span>Esc đóng</span>
        </div>
      </div>
    </div>
  );
}
