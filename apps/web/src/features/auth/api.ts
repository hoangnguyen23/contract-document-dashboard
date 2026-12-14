import { apiClient } from '@/lib/api';
import type { SessionData } from '@/types/auth';

export const authApi = {
  getSession: async (): Promise<SessionData> => {
    const response = await apiClient.get<SessionData>('/api/v1/session');
    return response.data;
  },

  login: async (username: string, password: string, code?: string): Promise<SessionData> => {
    const response = await apiClient.post<SessionData>('/api/v1/session/login', {
      username,
      password,
      code,
    });
    return response.data;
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
