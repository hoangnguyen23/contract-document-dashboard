import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { fileApi } from '@/lib/businessApi';
import { formatApiError } from '@/lib/apiUtils';
import { useIntentKey } from '@/features/approvals/useIntentKey';
import type { Contract, BlockedAction, StoredFile, PageResponse } from '@/types/business';

export const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-400 bg-white p-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
export const panelClass =
  'space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950';
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const formText = (data: FormData, field: string) => String(data.get(field) ?? '').trim();
export const formIds = (data: FormData, field: string) => data.getAll(field).map(String);

export interface OperationRecord {
  id: string;
  version: number;
  branchId: string;
  contractId: string;
  state: string;
  effectOn?: string;
  effectiveOn?: string;
  reason: string;
  roundId: string | null;
  allowedActions: string[];
  blockedActions: BlockedAction[];
}

export type UploadPurpose = Parameters<typeof fileApi.upload>[2];
export const purposeLabels: Record<UploadPurpose, string> = {
  SERVICE_APPLICATION: 'Yêu cầu dịch vụ',
  CORPORATE_ID: 'Hồ sơ doanh nghiệp',
  REPRESENTATION_BASIS: 'Căn cứ thẩm quyền',
  SERVICE_TERMS: 'Điều khoản dịch vụ',
  IDENTITY_IMAGE: 'Giấy tờ định danh',
  SIGNING_COPY: 'Bản đã ký',
  NOTICE_EVIDENCE: 'Chứng từ thông báo',
  DUTY_EVIDENCE: 'Chứng từ nghĩa vụ',
  CONTROL_EVIDENCE: 'Chứng từ kiểm soát',
  DATA_BASIS: 'Căn cứ xử lý dữ liệu',
};
export function toVietnamInstant(value: string) {
  const matched = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.exec(value);
  if (!matched) throw new Error('Nhập ngày và giờ quan sát theo giờ Việt Nam.');
  const instant = new Date(value + '+07:00');
  if (Number.isNaN(instant.valueOf())) throw new Error('Mốc thời gian không hợp lệ.');
  return instant.toISOString();
}

export const stateText: Record<string, string> = {
  DRAFT: 'Bản nháp',
  IN_REVIEW: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  RETURNED: 'Cần bổ sung',
  REJECTED: 'Từ chối',
  CANCELLED: 'Đã hủy',
  READY: 'Đủ điều kiện lên lịch',
  SCHEDULED: 'Đã lên lịch',
  APPLIED: 'Đã áp dụng',
  CONFLICTED: 'Xung đột',
  REQUESTED: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  ACTIVE: 'Có hiệu lực',
  EXPIRED: 'Hết hạn',
  TERMINATED: 'Chấm dứt',
  PREPARED: 'Đã chuẩn bị',
  RUNNING: 'Đang cung cấp',
  STOPPED: 'Đã dừng',
  SUSPENDED: 'Đang tạm dừng',
  NOT_STARTED: 'Chưa cung cấp',
};

export function useContractSource(id: string) {
  return useQuery({
    queryKey: ['contract-source', id],
    enabled: uuidPattern.test(id),
    retry: false,
    queryFn: async ({ signal }) =>
      (await apiClient.get<Contract>('/api/v1/contracts/' + id, { signal })).data,
  });
}

export function useOperationList<T>(resource: string, params: Record<string, string>, enabled = true) {
  return useQuery({
    queryKey: ['branch-operations', resource, params],
    enabled,
    retry: false,
    queryFn: async ({ signal }) =>
      (
        await apiClient.get<PageResponse<T>>('/api/v1/' + resource, {
          params: Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '')),
          signal,
        })
      ).data,
  });
}

export function useOperationDetail<T>(resource: string, id: string) {
  return useQuery({
    queryKey: ['branch-operations', resource, id],
    enabled: uuidPattern.test(id),
    retry: false,
    queryFn: async ({ signal }) =>
      (await apiClient.get<T>('/api/v1/' + resource + '/' + id, { signal })).data,
  });
}

export function useWriteOperation(resource: string, onUpdated: (id: string) => void | Promise<void>) {
  const client = useQueryClient();
  const intent = useIntentKey();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const inFlight = useRef(false);
  const pending = useRef<{ url: string; method: 'post' | 'put'; body: object; version?: number }>(null);

  async function write(url: string, body: object, method: 'post' | 'put' = 'post', version?: number) {
    if (inFlight.current || stale) return;
    inFlight.current = true;
    pending.current = { url, body, method, version };
    setBusy(true);
    setError('');
    try {
      const { data } = await apiClient[method]<{ id: string }>('/api/v1/' + url, body, {
        headers: {
          'Idempotency-Key': intent.keyFor(method, url, version, body),
          ...(version === undefined ? {} : { 'If-Match': '"r-' + version + '"' }),
        },
      });
      intent.clear();
      pending.current = null;
      setUncertain(false);
      const refresh = await Promise.allSettled([
        client.invalidateQueries({ queryKey: ['branch-operations', resource] }),
        client.invalidateQueries({ queryKey: ['contract-source'] }),
        client.invalidateQueries({ queryKey: ['contracts-list'] }),
        client.invalidateQueries({ queryKey: ['contract-detail'] }),
        Promise.resolve().then(() => onUpdated(data.id)),
      ]);
      if (refresh.some((result) => result.status === 'rejected')) {
        setError('Máy chủ đã ghi yêu cầu. Tải lại trang để cập nhật trạng thái.');
      }
    } catch (failure) {
      const problem = formatApiError(failure);
      setStale(problem.status === 412);
      setUncertain(
        problem.status === 0 || problem.status >= 500 || problem.code === 'IDEMPOTENCY_IN_PROGRESS'
      );
      setError(
        [
          problem.message,
          ...(problem.violations?.map((item) => item.path + ' · ' + item.message) ?? []),
          problem.traceId ? 'Mã tra soát ' + problem.traceId : '',
        ]
          .filter(Boolean)
          .join(' · ')
      );
      if (problem.code === 'BASE_CONFLICT' || problem.code === 'SCHEDULE_CONFLICT') {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['branch-operations', resource] }),
          client.invalidateQueries({ queryKey: ['contract-source'] }),
        ]);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function reset() {
    intent.clear();
    pending.current = null;
    setError('');
    setStale(false);
    setUncertain(false);
  }

  function retry() {
    const request = pending.current;
    if (!uncertain || !request) return;
    return write(request.url, request.body, request.method, request.version);
  }

  return { write, busy, error, stale, uncertain, reset, retry };
}

export type FileSource = {
  kind: 'CONTRACT' | 'CHANGE' | 'CONTROL_REQUEST';
  id: string;
  branchId: string;
};
export function useSourceFiles(source: FileSource | undefined) {
  return useQuery<StoredFile[]>({
    queryKey: ['operation-files', source?.kind, source?.id],
    enabled: !!source,
    retry: false,
    refetchInterval: (result) =>
      result.state.data?.some((file) => file.state === 'SCANNING') ? 3500 : false,
    queryFn: async ({ signal }) => {
      if (!source) return [];
      const files = new Map<string, StoredFile>();
      let cursor: string | null = null;
      do {
        const response: { data: PageResponse<StoredFile> } = await apiClient.get<
          PageResponse<StoredFile>
        >('/api/v1/files', {
          signal,
          params: {
            targetKind: source.kind,
            targetId: source.id,
            limit: 100,
            cursor: cursor ?? undefined,
          },
        });
        for (const file of response.data.items) files.set(file.id, file);
        cursor = response.data.nextCursor;
      } while (cursor);
      return [...files.values()];
    },
  });
}

export const canUseFile = (file: StoredFile) =>
  file.state === 'CLEAN' && file.allowedActions.includes('DOWNLOAD_FULL');
