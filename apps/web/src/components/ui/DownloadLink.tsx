import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { cn } from './Button';

/**
 * A file download styled as an outline button. A plain link is enough: exports are GET requests,
 * so the session cookie goes along and no CSRF token is needed.
 */
export function DownloadLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} download className={cn('inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500', className)}>
      <Download className="w-4 h-4" /> {children}
    </a>
  );
}
