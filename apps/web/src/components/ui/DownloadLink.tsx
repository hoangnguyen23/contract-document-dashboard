import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { cn } from './Button';
import { buttonBase, buttonSizes, buttonVariants } from './styles';

/**
 * A file download styled as an outline button. A plain link is enough: exports are GET requests,
 * so the session cookie goes along and no CSRF token is needed.
 */
export function DownloadLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} download className={cn(buttonBase, buttonVariants.outline, buttonSizes.md, className)}>
      <Download className="w-4 h-4" /> {children}
    </a>
  );
}
