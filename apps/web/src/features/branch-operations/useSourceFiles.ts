import { useQuery } from '@tanstack/react-query';
import type { PageResponse, StoredFile } from '@/types/business';
import { listResources } from './operations';

export function useSourceFiles(kind: string, id: string) {
  return useQuery({
    queryKey: ['source-files', kind, id],
    enabled: !!id,
    queryFn: async ({ signal }) => {
      const files: StoredFile[] = [];
      let cursor: string | null = null;
      do {
        const page: PageResponse<StoredFile> = await listResources<StoredFile>(
          '/files',
          { targetKind: kind, targetId: id, cursor: cursor ?? undefined, limit: 100 },
          signal
        );
        files.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      return files;
    },
    refetchInterval: (query) => (query.state.data?.some((f) => f.state === 'SCANNING') ? 3500 : false),
  });
}
