import { apiClient } from './api';
import type { DocumentDetail } from '@/types/archive';
import type {
  Abbreviation, AbbreviationUse, Annotation, AnnotationColor, Chain, CustomerTimeline, ExpiryCalendar, Flow, Graph, MyWork, Presence,
  QuickSearch, Replay, ScanAnalysis, SplitPart, StorageMap,
} from '@/types/insights';

const get = async <T>(url: string, params: Record<string, unknown> = {}) =>
  (await apiClient.get<T>(url, { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')) })).data;
const post = async <T>(url: string, body?: unknown) => (await apiClient.post<T>(url, body,
  body instanceof FormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined)).data;

export const insightApi = {
  presence: (connectionId: string | null, dossierId: string | null, documentId: string | null = null) =>
    post<Presence>('/api/v1/live/presence', { connectionId, dossierId, documentId }),
  viewers: (dossierId: string) => get<Presence>('/api/v1/live/presence', { dossierId }),

  annotations: (documentId: string, versionNo?: number) => get<Annotation[]>(`/api/v1/documents/${documentId}/annotations`, { versionNo }),
  addAnnotation: (documentId: string, body: { versionNo: number; page: number; x: number; y: number; w: number; h: number; color: AnnotationColor; body: string }) =>
    post<Annotation>(`/api/v1/documents/${documentId}/annotations`, body),
  resolveAnnotation: (id: string, resolved: boolean) => post<Annotation>(`/api/v1/annotations/${id}/resolve`, { resolved }),
  deleteAnnotation: async (id: string) => { await apiClient.delete(`/api/v1/annotations/${id}`); },

  graph: (customerId?: string) => get<Graph>('/api/v1/graph', { customerId }),
  customerTimeline: (id: string) => get<CustomerTimeline>(`/api/v1/customers/${id}/timeline`),
  replay: (dossierId: string) => get<Replay>(`/api/v1/dossiers/${dossierId}/replay`),
  flow: () => get<Flow>('/api/v1/reports/flow'),
  expiryCalendar: () => get<ExpiryCalendar>('/api/v1/reports/expiry-calendar'),
  storageMap: () => get<StorageMap>('/api/v1/storage-map'),
  myWork: () => get<MyWork>('/api/v1/my-work'),
  chain: (before?: number, limit = 24) => get<Chain>('/api/v1/audit-logs/chain', { before, limit }),

  abbreviations: () => get<Abbreviation[]>('/api/v1/abbreviations'),
  saveAbbreviation: (body: { abbreviation: string; expansion: string; note: string }, existing?: string) =>
    existing ? apiClient.put<Abbreviation>(`/api/v1/abbreviations/${existing}`, body).then((r) => r.data) : post<Abbreviation>('/api/v1/abbreviations', body),
  deleteAbbreviation: async (key: string) => { await apiClient.delete(`/api/v1/abbreviations/${key}`); },
  explainSearch: (q: string) => get<AbbreviationUse[]>('/api/v1/abbreviations/expand', { q }),
  quickSearch: (q: string) => get<QuickSearch>('/api/v1/quick-search', { q }),

  analyzeScan: (dossierId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return post<ScanAnalysis>(`/api/v1/dossiers/${dossierId}/documents/analyze-scan`, form);
  },
  splitUpload: (dossierId: string, file: Blob, name: string, parts: SplitPart[]) => {
    const form = new FormData();
    form.append('file', file, name);
    form.append('parts', JSON.stringify(parts.map((p) => ({
      ...p, documentNumber: p.documentNumber || null, issuedOn: p.issuedOn || null, expiresOn: p.expiresOn || null,
    }))));
    return post<DocumentDetail[]>(`/api/v1/dossiers/${dossierId}/documents/split`, form);
  },
};
