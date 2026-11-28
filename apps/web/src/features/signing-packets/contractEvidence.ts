import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import type { Contract, DocumentLink, PageResponse, Representation, StoredFile } from '@/types/business';

type ApprovedRevision = { id: string; representation: Representation; documents: DocumentLink[] };

async function cleanFiles(kind: 'CONTRACT' | 'DOSSIER', id: string, signal: AbortSignal) {
  const files: StoredFile[] = [];
  let cursor: string | undefined;
  do {
    const { data } = await apiClient.get<PageResponse<StoredFile>>('/api/v1/files', {
      params: { targetKind: kind, targetId: id, state: 'CLEAN', limit: 50, cursor }, signal,
    });
    files.push(...data.items.filter(file => file.targetKind === kind && file.targetId === id && file.state === 'CLEAN'));
    cursor = data.nextCursor ?? undefined;
  } while (cursor && !signal.aborted);
  return files;
}

export function useCleanContractFiles(contractId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['contract-signing-files', contractId], retry: false, enabled: enabled && !!contractId,
    queryFn: ({ signal }) => cleanFiles('CONTRACT', contractId!, signal),
  });
}

export function useApprovedRevision(contract: Contract | null, enabled = true) {
  return useQuery({
    queryKey: ['signing-source-revision', contract?.dossierId, contract?.approvedRevisionId],
    retry: false, enabled: enabled && !!contract?.approvedRevisionId,
    queryFn: async ({ signal }) => {
      if (!contract?.approvedRevisionId) throw new Error('Hợp đồng chưa có hồ sơ đã duyệt.');
      const { data } = await apiClient.get<{ revision: ApprovedRevision | null }>(`/api/v1/dossiers/${contract.dossierId}`, { signal });
      if (data.revision?.id !== contract.approvedRevisionId || !data.revision.representation.sourceFileId) {
        throw new Error('Không truy được bản hồ sơ bất biến đã dùng để duyệt hợp đồng này.');
      }
      return { ...data.revision, representation: { ...data.revision.representation, sourceFileId: data.revision.representation.sourceFileId } };
    },
  });
}

export function useContractEvidence(contract: Contract | null, enabled = true) {
  const associated = useCleanContractFiles(contract?.id, enabled);
  const source = useApprovedRevision(contract, enabled);
  const revision = source.data;
  const dossierId = contract?.dossierId;
  const approved = useQuery({
    queryKey: ['approved-revision-files', dossierId, revision?.id],
    retry: false, enabled: enabled && !!dossierId && !!revision,
    queryFn: async ({ signal }) => {
      if (!dossierId || !revision) return [];
      const frozenIds = new Set([
        ...revision.documents.map(link => link.fileId),
        revision.representation.sourceFileId,
        revision.representation.checkEvidenceFileId,
      ]);
      return (await cleanFiles('DOSSIER', dossierId, signal)).filter(file => frozenIds.has(file.id));
    },
  });

  return {
    files: [...(associated.data ?? []), ...(approved.data ?? [])].filter(file =>
      file.branchId === contract?.branchId && file.allowedActions.includes('DOWNLOAD_FULL')),
    loading: associated.isFetching || source.isFetching || approved.isFetching,
    error: associated.error ?? source.error ?? approved.error,
    refresh: async () => { await Promise.all([associated.refetch(), ...(revision ? [approved.refetch()] : [source.refetch()])]); },
  };
}
