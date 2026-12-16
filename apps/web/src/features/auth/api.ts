import { apiClient } from '@/lib/api';
import type { ApiProblem } from '@/lib/apiUtils';
import type { SessionData } from '@/types/auth';

// Without a cookie, each call to /session gets a new pre-login session and CSRF token, and the browser keeps only the
// last cookie. Two calls at once (React runs effects twice in development) could leave a token that no longer matches
// the cookie, and signing in then failed with 403. Calls made while one is under way share its answer.
let pendingSession: Promise<SessionData> | null = null;

export const authApi = {
  getSession: (): Promise<SessionData> => {
    pendingSession ??= apiClient.get<SessionData>('/api/v1/session').then((r) => r.data).finally(() => { pendingSession = null; });
    return pendingSession;
  },

  login: async (username: string, password: string, code?: string): Promise<SessionData> => {
    const send = async () => (await apiClient.post<SessionData>('/api/v1/session/login', { username, password, code })).data;
    try {
      return await send();
    } catch (error) {
      // Another tab opened since this page loaded replaces the pre-login cookie: take a fresh token and try once more.
      if ((error as ApiProblem).code !== 'CSRF_INVALID') throw error;
      await authApi.getSession();
      return send();
    }
  },

  /** Keeps the server session alive while the user is active without making requests (e.g. reading a long file). */
  ping: async (): Promise<void> => {
    await apiClient.get('/api/v1/session');
  },

  setupTwoFactor: async (): Promise<{ secret: string; uri: string }> =>
    (await apiClient.post<{ secret: string; uri: string }>('/api/v1/session/two-factor/setup')).data,

  enableTwoFactor: async (code: string): Promise<void> => {
    await apiClient.post('/api/v1/session/two-factor/enable', { code });
  },

  disableTwoFactor: async (password: string): Promise<void> => {
    await apiClient.post('/api/v1/session/two-factor/disable', { password });
  },

  logout: async (): Promise<void> => {
    await apiClient.post('/api/v1/session/logout');
  },
};
