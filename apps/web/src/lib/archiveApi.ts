import { apiClient } from './api';
import type {
  AccessAlert, AccessAlertRule, AccessRequest, AppUser, AuditEntry, ConsistencyReport, DocumentUsage, LinkedDocument, AuditVerification, HistoryEvent, PdfSignature, Branch, Customer, CustomerInput, Dashboard, DocumentDetail, DocumentMetadata, DocumentQuery,
  DocumentSummary, DocumentType, Dossier, DossierChecklist, DossierStatus, DossierType, Page, SavedSearch, UploadCheck, VersionText,
  SealInfo, SealVerification, StorageLocation, DossierLoan, DossierPaper,
  RetentionInfo, RetentionRow, RetentionView, AiResult, Evaluation, ExtractionFields, ExtractionStatus,
} from '@/types/archive';
import type { Role } from '@/types/auth';

/** Drops empty values so they are not sent as blank query parameters. */
function clean(params: object): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ) as Record<string, string | number>;
}

const get = async <T>(url: string, params: object = {}) => (await apiClient.get<T>(url, { params: clean(params) })).data;
const post = async <T>(url: string, body?: unknown) => (await apiClient.post<T>(url, body,
  // The instance defaults to JSON, which would make axios serialise FormData; let the browser set the boundary.
  body instanceof FormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined)).data;
const put = async <T>(url: string, body: unknown) => (await apiClient.put<T>(url, body)).data;

/** A same-origin URL with the non-empty filters as query parameters, for plain download links. */
export function downloadUrl(path: string, params: object = {}): string {
  const query = new URLSearchParams(Object.entries(clean(params)).map(([k, v]) => [k, String(v)])).toString();
  return path + (query ? '?' + query : '');
}

export const archiveApi = {
  dashboard: (branchId?: string) => get<Dashboard>('/api/v1/dashboard', { branchId }),

  branches: () => get<Branch[]>('/api/v1/branches'),
  createBranch: (body: { code: string; name: string; address: string }) => post<Branch>('/api/v1/branches', body),
  updateBranch: (id: string, body: { name: string; address: string; active: boolean }) => put<Branch>(`/api/v1/branches/${id}`, body),

  users: () => get<AppUser[]>('/api/v1/users'),
  createUser: (body: { username: string; displayName: string; email: string; role: Role; branchId: string | null; password: string }) =>
    post<AppUser>('/api/v1/users', body),
  updateUser: (id: string, body: { displayName: string; email: string; role: Role; branchId: string | null; active: boolean }) =>
    put<AppUser>(`/api/v1/users/${id}`, body),
  savedSearches: () => get<SavedSearch[]>('/api/v1/saved-searches'),
  saveSearch: (name: string, query: string) => post<SavedSearch>('/api/v1/saved-searches', { name, query }),
  deleteSavedSearch: async (id: string) => { await apiClient.delete(`/api/v1/saved-searches/${id}`); },
  recentDocuments: () => get<DocumentSummary[]>('/api/v1/documents/recent'),
  resetTwoFactor: (id: string) => post<void>(`/api/v1/users/${id}/two-factor/reset`),
  resetPassword: (id: string, password: string) => post<void>(`/api/v1/users/${id}/password`, { password }),
  changeOwnPassword: (currentPassword: string, newPassword: string) =>
    post<void>('/api/v1/session/password', { currentPassword, newPassword }),

  documentTypes: () => get<DocumentType[]>('/api/v1/document-types'),
  createDocumentType: (body: Omit<DocumentType, 'documentCount' | 'active'>) => post<DocumentType>('/api/v1/document-types', body),
  updateDocumentType: (code: string, body: Omit<DocumentType, 'code' | 'documentCount'>) =>
    put<DocumentType>(`/api/v1/document-types/${code}`, body),

  customers: (params: { q?: string; branchId?: string; page?: number; size?: number }) =>
    get<Page<Customer>>('/api/v1/customers', params),
  customer: (id: string) => get<Customer>(`/api/v1/customers/${id}`),
  createCustomer: (body: CustomerInput) => post<Customer>('/api/v1/customers', body),
  updateCustomer: (id: string, body: CustomerInput) => put<Customer>(`/api/v1/customers/${id}`, body),

  dossiers: (params: { q?: string; status?: string; customerId?: string; branchId?: string; typeCode?: string; page?: number; size?: number }) =>
    get<Page<Dossier>>('/api/v1/dossiers', params),
  dossier: (id: string) => get<Dossier>(`/api/v1/dossiers/${id}`),
  createDossier: (body: { customerId: string; title: string; note: string; typeCode: string }) => post<Dossier>('/api/v1/dossiers', body),
  updateDossier: (id: string, body: { title: string; note: string; typeCode: string | null }) => put<Dossier>(`/api/v1/dossiers/${id}`, body),
  customerLegal: (customerId: string) => get<Dossier>(`/api/v1/customers/${customerId}/legal`),
  dossierLinks: (id: string) => get<LinkedDocument[]>(`/api/v1/dossiers/${id}/links`),
  linkDocument: (id: string, documentId: string) => post<LinkedDocument[]>(`/api/v1/dossiers/${id}/links`, { documentId }),
  unlinkDocument: async (id: string, documentId: string) => { await apiClient.delete(`/api/v1/dossiers/${id}/links/${documentId}`); },
  documentUsages: (id: string) => get<DocumentUsage[]>(`/api/v1/documents/${id}/usages`),
  storageLocations: () => get<StorageLocation[]>('/api/v1/storage-locations'),
  createStorageLocation: (body: { code: string; name: string; capacity: number | null }) => post<StorageLocation>('/api/v1/storage-locations', body),
  updateStorageLocation: (id: string, body: { name: string; capacity: number | null; active: boolean }) => put<StorageLocation>(`/api/v1/storage-locations/${id}`, body),
  dossierPaper: (id: string) => get<DossierPaper>(`/api/v1/dossiers/${id}/paper`),
  setDossierLocation: (id: string, locationId: string | null) => put<DossierPaper>(`/api/v1/dossiers/${id}/location`, { locationId }),
  lendDossier: (id: string, body: { borrowerName: string; borrowerUnit: string; purpose: string; dueOn: string }) => post<DossierPaper>(`/api/v1/dossiers/${id}/loans`, body),
  returnDossier: (loanId: string, note: string) => post<DossierPaper>(`/api/v1/loans/${loanId}/return`, { note }),
  loans: (status: 'open' | 'overdue') => get<DossierLoan[]>('/api/v1/loans', { status }),
  retention: (view: RetentionView) => get<RetentionRow[]>('/api/v1/retention', { view }),
  dossierRetention: (id: string) => get<RetentionInfo>(`/api/v1/dossiers/${id}/retention`),
  setLegalHold: (id: string, hold: boolean, reason: string) => put<RetentionInfo>(`/api/v1/dossiers/${id}/legal-hold`, { hold, reason }),
  proposeDisposal: (id: string, reason: string) => post<RetentionInfo>(`/api/v1/dossiers/${id}/disposal`, { reason }),
  decideDisposal: (disposalId: string, approve: boolean, note: string) => post<RetentionInfo>(`/api/v1/disposals/${disposalId}/decide`, { approve, note }),
  dossierSeal: (id: string) => get<SealInfo>(`/api/v1/dossiers/${id}/seal`),
  verifySeal: (id: string) => post<SealVerification>(`/api/v1/dossiers/${id}/seal/verify`, {}),
  sealDossier: (id: string) => post<SealInfo>(`/api/v1/dossiers/${id}/seal`, {}),
  dossierConsistency: (id: string) => get<ConsistencyReport>(`/api/v1/dossiers/${id}/consistency`),
  dossierChecklist: (id: string) => get<DossierChecklist>(`/api/v1/dossiers/${id}/checklist`),
  dossierTypes: () => get<DossierType[]>('/api/v1/dossier-types'),
  createDossierType: (body: Omit<DossierType, 'dossierCount' | 'active'>) => post<DossierType>('/api/v1/dossier-types', body),
  updateDossierType: (code: string, body: Omit<DossierType, 'code' | 'dossierCount'>) => put<DossierType>(`/api/v1/dossier-types/${code}`, body),
  changeDossierStatus: (id: string, status: DossierStatus) => post<Dossier>(`/api/v1/dossiers/${id}/status`, { status }),

  documents: (query: DocumentQuery) => get<Page<DocumentSummary>>('/api/v1/documents', query),
  document: (id: string) => get<DocumentDetail>(`/api/v1/documents/${id}`),
  checkUpload: (dossierId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return post<UploadCheck>(`/api/v1/dossiers/${dossierId}/documents/check`, form);
  },
  uploadDocument: (dossierId: string, file: File, meta: DocumentMetadata) => {
    const form = new FormData();
    form.append('file', file);
    form.append('typeCode', meta.typeCode);
    form.append('title', meta.title);
    form.append('documentNumber', meta.documentNumber);
    form.append('issuedOn', meta.issuedOn);
    form.append('expiresOn', meta.expiresOn);
    form.append('tags', meta.tags.join(','));
    form.append('note', meta.note);
    if (meta.details && Object.keys(meta.details).length) form.append('details', JSON.stringify(meta.details));
    return post<DocumentDetail>(`/api/v1/dossiers/${dossierId}/documents`, form);
  },
  uploadVersion: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return post<DocumentDetail>(`/api/v1/documents/${id}/versions`, form);
  },
  updateDocument: (id: string, meta: DocumentMetadata) => put<DocumentDetail>(`/api/v1/documents/${id}`, meta),
  extractionStatus: () => get<ExtractionStatus>('/api/v1/extraction/status'),
  extractionFields: () => get<ExtractionFields>('/api/v1/extraction/fields'),
  aiExtract: (dossierId: string, text: string, typeCode: string) =>
    post<AiResult>(`/api/v1/dossiers/${dossierId}/documents/ai-extract`, { text, typeCode }),
  aiExtractDocument: (id: string) => post<{ text: string; result: AiResult }>(`/api/v1/documents/${id}/ai-extract`, {}),
  latestEvaluation: () => get<{ evaluation: Evaluation | null }>('/api/v1/extraction/evaluations/latest'),
  startEvaluation: () => post<Evaluation>('/api/v1/extraction/evaluations', {}),
  cancelEvaluation: (id: string) => post<{ evaluation: Evaluation | null }>(`/api/v1/extraction/evaluations/${id}/cancel`, {}),
  reviewDocument: (id: string, status: string, note: string) => post<DocumentDetail>(`/api/v1/documents/${id}/review`, { status, note }),
  deleteDocument: async (id: string) => { await apiClient.delete(`/api/v1/documents/${id}`); },
  documentHistory: (id: string) => get<HistoryEvent[]>(`/api/v1/documents/${id}/history`),
  signatures: (id: string, versionNo: number) => get<PdfSignature[]>(`/api/v1/documents/${id}/versions/${versionNo}/signatures`),
  versionText: (id: string, versionNo: number) => get<VersionText>(`/api/v1/documents/${id}/versions/${versionNo}/text`),
  contentUrl: (id: string, versionNo: number, download = false, original = false) =>
    `/api/v1/documents/${id}/versions/${versionNo}/content${download ? '?download=true' : ''}${original ? `${download ? '&' : '?'}original=true` : ''}`,

  accessAlerts: (params: { status?: string; page?: number; size?: number }) => get<Page<AccessAlert>>('/api/v1/access-alerts', params),
  resolveAlert: (id: string, status: 'RESOLVED' | 'DISMISSED', note: string) => post<AccessAlert>(`/api/v1/access-alerts/${id}/resolve`, { status, note }),
  scanAlerts: () => post<{ changed: number; open: number }>('/api/v1/access-alerts/scan', {}),
  alertRules: () => get<AccessAlertRule[]>('/api/v1/access-alert-rules'),
  updateAlertRule: (code: string, body: { enabled: boolean; threshold: number; windowMinutes: number }) => put<AccessAlertRule>(`/api/v1/access-alert-rules/${code}`, body),
  accessRequests: (scope: 'mine' | 'incoming') => get<AccessRequest[]>('/api/v1/access-requests', { scope }),
  requestAccess: (body: { dossierCode: string; reason: string; hours: number }) => post<AccessRequest>('/api/v1/access-requests', body),
  decideAccess: (id: string, approve: boolean, note: string) => post<AccessRequest>(`/api/v1/access-requests/${id}/decide`, { approve, note }),
  revokeAccess: (id: string) => post<AccessRequest>(`/api/v1/access-requests/${id}/revoke`, {}),
  auditLogs: (params: { action?: string; username?: string; targetType?: string; targetId?: string; from?: string; to?: string; branchId?: string; page?: number; size?: number }) =>
    get<Page<AuditEntry>>('/api/v1/audit-logs', params),
  verifyAudit: (anchor?: { anchorNo: number; anchorHash: string }) => get<AuditVerification>('/api/v1/audit-logs/verify', anchor),
};
