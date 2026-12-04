import { apiClient } from '@/lib/api';
import type { BlockedAction, PageResponse } from '@/types/business';

export interface Versioned {
  id: string;
  version: number;
  branchId: string | null;
  allowedActions: string[];
  blockedActions: BlockedAction[];
}

export async function getResource<T>(path: string, signal?: AbortSignal) {
  return (await apiClient.get<T>('/api/v1' + path, { signal })).data;
}

export async function listResources<T>(
  path: string,
  params: Record<string, unknown>,
  signal?: AbortSignal
) {
  return (await apiClient.get<PageResponse<T>>('/api/v1' + path, { params, signal })).data;
}

export async function writeResource<T>(
  method: 'post' | 'put' | 'delete',
  path: string,
  body: unknown,
  key: string,
  version?: number
) {
  const headers: Record<string, string> = { 'Idempotency-Key': key };
  if (version !== undefined) headers['If-Match'] = `"r-${version}"`;
  return (await apiClient.request<T>({ method, url: '/api/v1' + path, data: body, headers })).data;
}

export const isUuid = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

export function vietnamTime(value: string) {
  if (!value) return null;
  return new Date(value + (value.length === 16 ? ':00' : '') + '+07:00').toISOString();
}

export function displayTime(value: string | null) {
  return value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
}
