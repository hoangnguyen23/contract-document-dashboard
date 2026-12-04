import { apiClient } from '@/lib/api';
import type {
  Round,
  RoundPage,
  RoundSnapshot,
  RoundCommand,
  Notice,
  NoticePage,
  NoticeCapture,
  UserPage,
  BranchPage,
  AuditEventPage,
} from '@/types/governance';

export const approvalApi = {
  listRounds: async (params?: Record<string, string>): Promise<RoundPage> => {
    const res = await apiClient.get<RoundPage>('/api/v1/rounds', { params });
    return res.data;
  },

  getRound: async (id: string): Promise<Round> => {
    const res = await apiClient.get<Round>(`/api/v1/rounds/${id}`);
    return res.data;
  },

  getRoundSnapshot: async (id: string): Promise<RoundSnapshot> => {
    const res = await apiClient.get<RoundSnapshot>(`/api/v1/rounds/${id}/snapshot`);
    return res.data;
  },

  command: async (round: Round, cmd: RoundCommand, key: string): Promise<Round> => {
    const res = await apiClient.post<Round>(`/api/v1/rounds/${round.id}/commands`, cmd, {
      headers: { 'If-Match': `"r-${round.version}"`, 'Idempotency-Key': key },
    });
    return res.data;
  },
};

export const noticeApi = {
  list: async (params?: Record<string, string>): Promise<NoticePage> => {
    const res = await apiClient.get<NoticePage>('/api/v1/notices', { params });
    return res.data;
  },

  getById: async (id: string): Promise<Notice> => {
    const res = await apiClient.get<Notice>(`/api/v1/notices/${id}`);
    return res.data;
  },

  getCapture: async (id: string): Promise<NoticeCapture> => {
    const res = await apiClient.get<NoticeCapture>(`/api/v1/notices/${id}/capture`);
    return res.data;
  },

  command: async (notice: Notice, cmd: NoticeCommand, key: string): Promise<Notice> => {
    const res = await apiClient.post<Notice>(`/api/v1/notices/${notice.id}/commands`, cmd, {
      headers: { 'If-Match': `"r-${notice.version}"`, 'Idempotency-Key':key },
    });
    return res.data;
  },
};

export type NoticeCommand =
  | { action:'DISPATCH'|'CANCEL'; reason:string }
  | { action:'RECORD_ACK'; artifactHash:string; recipientSnapshotHash:string; acknowledgedAt:string; evidenceFileIds:string[]; basis:string }
  | { action:'VERIFY_ACK'; candidateId:string; decision:'ACCEPT'|'RETURN'; reason:string };

export const identityApi = {
  listUsers: async (params?: Record<string, string>): Promise<UserPage> => {
    const res = await apiClient.get<UserPage>('/api/v1/users', { params });
    return res.data;
  },

  listBranches: async (params?: Record<string, string>): Promise<BranchPage> => {
    const res = await apiClient.get<BranchPage>('/api/v1/branches', { params });
    return res.data;
  },
};

export const auditApi = {
  listEvents: async (params?: Record<string, string>): Promise<AuditEventPage> => {
    const res = await apiClient.get<AuditEventPage>('/api/v1/audit-events', { params });
    return res.data;
  },

  exportCsv: async (params?: Record<string, string>): Promise<void> => {
    const res = await apiClient.get('/api/v1/exports/audit', {
      params,
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `audit-export-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
};
