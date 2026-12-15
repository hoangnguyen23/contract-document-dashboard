import axios from 'axios';
import type { AxiosInstance } from 'axios';
import type { ApiProblem } from '@/lib/apiUtils';

// CSRF token lives in memory only, never in localStorage.
let currentCsrfToken: string | null = null;
export const setCsrfToken = (token: string | null) => { currentCsrfToken = token; };
export const getCsrfToken = (): string | null => currentCsrfToken;

// Set by AuthProvider so a 401 can send the user back to the login page.
let onUnauthenticated: (() => void) | null = null;
export const setUnauthenticatedHandler = (handler: (() => void) | null) => { onUnauthenticated = handler; };

export const apiClient: AxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const method = config.method?.toUpperCase();
  if (method && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method) && currentCsrfToken) {
    config.headers.set('X-CSRF-Token', currentCsrfToken);
  }
  return config;
});

export function fallbackDetail(status: number | undefined): string {
  if (!status) return 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.';
  if (status === 502 || status === 503 || status === 504) return 'Máy chủ tạm thời không phản hồi. Hãy thử lại sau ít phút.';
  if (status === 413) return 'Tệp vượt giới hạn 10 MB.';
  if (status >= 500) return 'Máy chủ gặp lỗi khi xử lý. Hãy thử lại sau.';
  return 'Thao tác không thành công.';
}

apiClient.interceptors.response.use(
  (response) => {
    if (response.data && typeof response.data.csrfToken === 'string') setCsrfToken(response.data.csrfToken);
    return response;
  },
  async (error) => {
    const status: number = error.response?.status;
    let data = error.response?.data;
    if (data instanceof Blob && data.size <= 65536 && data.type.includes('json')) {
      try { data = JSON.parse(await data.text()); } catch { data = undefined; }
    }
    const problem: ApiProblem = {
      type: data?.type,
      title: data?.title,
      status: status || 0,
      // Without a problem body (network down, the proxy or server not answering) show a plain Vietnamese message
      // instead of the library's English text such as "Network Error".
      detail: data?.detail || fallbackDetail(status),
      instance: data?.instance,
      code: data?.code ?? (status == null || status === 0 ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR'),
      traceId: data?.traceId,
      violations: data?.violations || [],
      currentVersion: data?.currentVersion,
      retryAfterSeconds: undefined,
    };
    if (status === 401 && error.config?.url !== '/api/v1/session/login') onUnauthenticated?.();
    return Promise.reject(problem);
  },
);
