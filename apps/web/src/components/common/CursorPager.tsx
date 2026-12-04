import { Button } from '@/components/ui/Button';
import { formatApiError } from '@/lib/apiUtils';

import type { usePages } from '@/hooks/usePages';

export function CursorPager({
  pages,
  next,
  busy,
  local = true,
}: {
  pages: ReturnType<typeof usePages>;
  next?: string | null;
  busy: boolean;
  local?: boolean;
}) {
  return (
    <nav
      aria-label="Phân trang"
      className="flex flex-wrap items-center gap-2 p-3 text-xs text-slate-600 dark:text-slate-300"
    >
      <span className="mr-auto">
        Trang {pages.page}
        {local ? ' · Tìm nhanh trong trang hiện tại' : ''}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || pages.page === 1}
        onClick={pages.first}
      >
        Đầu
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || pages.page === 1}
        onClick={pages.back}
      >
        Trước
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || !next}
        onClick={() => next && pages.next(next)}
      >
        Tiếp
      </Button>
    </nav>
  );
}

export function ListError({ error }: { error: unknown }) {
  return (
    <tr>
      <td colSpan={20} role="alert" className="p-4 text-sm text-red-600 dark:text-red-300">
        {formatApiError(error).message} Hãy làm mới hoặc quay về trang đầu.
      </td>
    </tr>
  );
}
