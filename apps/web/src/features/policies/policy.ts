import { apiClient } from '@/lib/api';
import type { PageResponse } from '@/types/business';

export const states = {
  DRAFT: 'Bản nháp',
  IN_REVIEW: 'Chờ duyệt',
  SCHEDULED: 'Đã lên lịch',
  ACTIVE: 'Đang áp dụng',
  RETIRED: 'Đã thay thế',
  REJECTED: 'Đã từ chối',
};
export const actions = {
  RUN_REGRESSION: 'Kiểm tra quy tắc',
  REQUEST_PUBLICATION: 'Gửi duyệt',
  APPROVE_PUBLICATION: 'Phê duyệt và lên lịch',
  REJECT_PUBLICATION: 'Từ chối',
  CLONE: 'Sao chép thành bản nháp',
};
export type Action = keyof typeof actions;
export type Config = {
  minFeeVnd: string;
  referenceFeeVnd: string;
  maxFeeVnd: string;
  minFixedTermDays: number;
  maxFixedTermDays: number;
  reviewDueWorkingDays: number;
  allowedTermKinds: string[];
  requiredDocumentPurposes: string[];
};
export type Policy = {
  id: string;
  version: number;
  scheduleVersion: number;
  state: keyof typeof states;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  config: Config;
  configHash: string;
  contributorIds: string[];
  allowedActions: string[];
  blockedActions: { action: string; reason: string }[];
  regressionReport: null | {
    configHash: string;
    generatedAt: string;
    passed: boolean;
    corpusVersion: string;
    results: { scenarioId: string; passed: boolean; actualRoute: string; expectedRoute: string }[];
  };
};

const base = '/api/v1/policies';
export const listPolicies = async (cursor: string | null, state: string, signal: AbortSignal) =>
  (
    await apiClient.get<PageResponse<Policy>>(base, {
      params: { cursor: cursor || undefined, state: state || undefined },
      signal,
    })
  ).data;
export const getPolicy = async (id: string, signal: AbortSignal) =>
  (await apiClient.get<Policy>(base + '/' + id, { signal })).data;

type Decision =
  | { action: 'RUN_REGRESSION'; corpusVersion: 'POLICY-CORPUS-1' }
  | {
      action: 'REQUEST_PUBLICATION';
      effectiveFrom: string;
      expectedScheduleVersion: number;
      regressionConfigHash: string;
    }
  | { action: 'APPROVE_PUBLICATION'; reason: string; expectedScheduleVersion: number }
  | { action: 'REJECT_PUBLICATION' | 'CLONE'; reason: string };
export type Intent = { policy: Policy | null; body: { config: Config } | Decision; key: string };

export async function sendPolicy({ policy, body, key }: Intent) {
  const headers = {
    'Idempotency-Key': key,
    ...(policy && { 'If-Match': '"r-' + policy.version + '"' }),
  };
  if (!policy) {
    if (!('config' in body)) throw new Error('Chưa chọn chính sách.');
    return (await apiClient.post<Policy>(base, { ...body, cloneFromId: null }, { headers })).data;
  }
  const path = base + '/' + policy.id;
  return 'config' in body
    ? (await apiClient.put<Policy>(path, body, { headers })).data
    : (await apiClient.post<Policy>(path + '/commands', body, { headers })).data;
}
