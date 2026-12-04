import { apiClient } from '@/lib/api';
import type {
  DashboardMetrics,
  Contract,
  ContractPage,
  ContractCommand,
  ContractVersion, PageResponse,
  Dossier,
  DossierPage,
  DossierCreate,
  DossierUpdate,
  DossierCommand,
  StoredFile,
  FilePage,
  Relationship,
  RelationshipPage,
  BranchRef,
  ReviewerOptions,
} from '@/types/business';

export const dashboardApi = {
  getMetrics: async (signal?: AbortSignal): Promise<DashboardMetrics> => {
    const res = await apiClient.get<DashboardMetrics>('/api/v1/dashboard', { signal });
    return res.data;
  },
};

export const reviewerApi = {
  getOptions: async (
    targetKind: 'DOSSIER' | 'CHANGE' | 'CONTROL_REQUEST',
    targetId: string
  ): Promise<ReviewerOptions> => {
    const res = await apiClient.get<ReviewerOptions>('/api/v1/reviewer-options', {
      params: { targetKind, targetId },
    });
    return res.data;
  },
};

export const dossierApi = {
  list: async (params?: Record<string, string>): Promise<DossierPage> => {
    const res = await apiClient.get<DossierPage>('/api/v1/dossiers', { params });
    return res.data;
  },

  getById: async (id: string): Promise<Dossier> => {
    const res = await apiClient.get<Dossier>(`/api/v1/dossiers/${id}`);
    return res.data;
  },

  create: async (data: DossierCreate, key: string): Promise<Dossier> => {
    const res = await apiClient.post<Dossier>('/api/v1/dossiers', data, {
      headers: { 'Idempotency-Key': key },
    });
    return res.data;
  },

  update: async (draft: Dossier, data: DossierUpdate, key: string): Promise<Dossier> => {
    const res = await apiClient.put<Dossier>(`/api/v1/dossiers/${draft.id}`, data, {
      headers: { 'If-Match': `"r-${draft.version}"`, 'Idempotency-Key': key },
    });
    return res.data;
  },

  command: async (draft: Dossier, cmd: DossierCommand, key: string): Promise<Dossier> => {
    const res = await apiClient.post<Dossier>(`/api/v1/dossiers/${draft.id}/commands`, cmd, {
      headers: { 'If-Match': `"r-${draft.version}"`, 'Idempotency-Key': key },
    });
    return res.data;
  },
};

export const contractApi = {
  list: async (params?: Record<string, string>): Promise<ContractPage> => {
    const res = await apiClient.get<ContractPage>('/api/v1/contracts', { params });
    return res.data;
  },

  getById: async (id: string): Promise<Contract> => {
    const res = await apiClient.get<Contract>(`/api/v1/contracts/${id}`);
    return res.data;
  },

  getVersions: async (id: string): Promise<PageResponse<ContractVersion>> => {
    const res = await apiClient.get<PageResponse<ContractVersion>>(`/api/v1/contracts/${id}/versions`);
    return res.data;
  },

  command: async (contract: Contract, cmd: ContractCommand, key: string): Promise<Contract> => {
    const res = await apiClient.post<Contract>(`/api/v1/contracts/${contract.id}/commands`, cmd, {
      headers: { 'If-Match': `"r-${contract.version}"`, 'Idempotency-Key': key },
    });
    return res.data;
  },
};

export const fileApi = {
  list: async (params?: Record<string, string>): Promise<FilePage> => {
    const res = await apiClient.get<FilePage>('/api/v1/files', { params });
    return res.data;
  },

  getById: async (id: string): Promise<StoredFile> => {
    const res = await apiClient.get<StoredFile>(`/api/v1/files/${id}`);
    return res.data;
  },

  upload: async (
    file: File,
    branchId: string,
    purpose:
      | 'SERVICE_APPLICATION'
      | 'CORPORATE_ID'
      | 'REPRESENTATION_BASIS'
      | 'SERVICE_TERMS'
      | 'IDENTITY_IMAGE'
      | 'SIGNING_COPY'
      | 'NOTICE_EVIDENCE'
      | 'DUTY_EVIDENCE'
      | 'CONTROL_EVIDENCE'
      | 'DATA_BASIS',
    targetKind: string,
    targetId: string,
    key?: string
  ): Promise<StoredFile> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('branchId', branchId);
    formData.append('purpose', purpose);
    formData.append('targetKind', targetKind);
    formData.append('targetId', targetId);

    const res = await apiClient.post<StoredFile>('/api/v1/files', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
        ...(key && { 'Idempotency-Key': key }),
      },
    });
    return res.data;
  },

  download: async (id: string, filename: string, representation: 'FULL' | 'REDACTED' = 'FULL'): Promise<void> => {
    const res = await apiClient.get(`/api/v1/files/${id}/content`, {
      params: { representation },
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
};

export const relationshipApi = {
  list: async (params?: Record<string, string>): Promise<RelationshipPage> => {
    const res = await apiClient.get<RelationshipPage>('/api/v1/relationships', { params });
    return res.data;
  },

  getById: async (id: string): Promise<Relationship> => {
    const res = await apiClient.get<Relationship>(`/api/v1/relationships/${id}`);
    return res.data;
  },
};

export const branchRefApi = {
  list: async (): Promise<BranchRef[]> => {
    const res = await apiClient.get<{ items: BranchRef[] }>('/api/v1/branches', {
      params: { limit: '100' },
    });
    return res.data.items || [];
  },
};
