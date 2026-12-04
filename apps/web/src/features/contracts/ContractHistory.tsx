import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CursorPager } from '@/components/common/CursorPager';
import { usePages } from '@/hooks/usePages';
import type { Contract, ContractVersion } from '@/types/business';
import { listResources } from '../branch-operations/operations';
import { QueryState, SourceLink } from '../branch-operations/OperationFields';

export function ContractHistory({ contract, baseId, appliedId }: { contract: Contract; baseId?: string; appliedId?: string | null }) {
  const [open, setOpen] = useState(false);
  const pages = usePages();
  const versions = useQuery({
    queryKey: ['contract-versions', contract.id, pages.cursor],
    enabled: open,
    retry: false,
    queryFn: ({ signal }) =>
      listResources<ContractVersion>(
        '/contracts/' + contract.id + '/versions',
        { cursor: pages.cursor },
        signal
      ),
  });
  return (
    <details
      className="space-y-2 rounded-xl border border-slate-300 p-3 text-sm text-slate-900 dark:border-slate-700 dark:text-slate-200"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">Lịch sử hiệu lực hợp đồng</summary>
      {open && (
        <QueryState query={versions}>
          {versions.data && (
            <>
              {!versions.data.items.length && <p>Chưa có phiên bản hiệu lực.</p>}
              <ol className="space-y-2">
                {versions.data.items.map((v) => (
                  <li key={v.id} className="rounded border border-slate-300 p-2 break-words dark:border-slate-700">
                    <strong>
                      Phiên bản {v.number}
                      {v.id === contract.currentVersion?.id ? ' · Đang áp dụng' : ''}
                      {v.id === baseId ? ' · Nguồn của thay đổi' : ''}
                      {v.id === appliedId ? ' · Kết quả của thay đổi' : ''}
                    </strong>
                    <p>
                      Từ {v.effectiveFrom} · Đến trước {v.effectiveTo ?? 'chưa kết thúc'} ·{' '}
                      {v.terms.feeVnd} VND · {v.terms.clauseVersion}
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <SourceLink
                        kind={v.sourceKind === 'ORIGINAL' ? 'DOSSIER' : 'CHANGE'}
                        id={v.sourceId}
                      >
                        Nguồn phiên bản
                      </SourceLink>
                      <SourceLink kind="FILE" id={v.artifactId}>
                        PDF của phiên bản
                      </SourceLink>
                    </div>
                  </li>
                ))}
              </ol>
              <CursorPager
                pages={pages}
                next={versions.data.nextCursor}
                busy={versions.isFetching}
                local={false}
              />
            </>
          )}
        </QueryState>
      )}
    </details>
  );
}
