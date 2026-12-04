import { apiClient } from '@/lib/api';
import type { PageResponse } from '@/types/business';

export type Collection = 'obligations' | 'incidents';
export type BlockedAction = { action: string; code: string; reason: string };
export interface WorkRecord {
  id: string;
  version: number;
  branchId: string;
  contractId: string;
  state: string;
  allowedActions: string[];
  blockedActions: BlockedAction[];
}
export interface ReceiptEvidence {
  basis: string;
  observedAt: string;
  fileIds: string[];
  sourceLabel: 'EXTERNAL_RECORDED' | 'SIMULATED';
}
interface DutyRequest {
  id: string;
  state: string;
  reason: string;
  requestedDueAt: string | null;
  requesterId: string;
  evidenceFileIds: string[];
  decisionBy: string | null;
  decidedAt: string | null;
}
interface DeadlineRevision {
  number: number;
  dueAt: string;
  effectiveAt: string;
  decisionBy: string | null;
  basis: string;
  breachedAt: string | null;
}
export interface Duty extends WorkRecord {
  type: keyof typeof dutyTypes;
  sourceId: string;
  basisType: 'INTERNAL' | 'CONTRACTUAL' | 'STATUTORY_EXTERNAL';
  basisText: string;
  assignedMakerId: string;
  originalDueAt: string;
  currentDueAt: string;
  breachedAt: string | null;
  deadlineHistory: DeadlineRevision[];
  evidenceFileIds: string[];
  evidenceSummary: string | null;
  closureOutcome: string | null;
  extensionRequest: DutyRequest | null;
  waiverRequest: DutyRequest | null;
  supersededById: string | null;
  unresolvedIncidentIds: string[];
  externalConfirmations: ReceiptEvidence[];
}
export interface Incident extends WorkRecord {
  kind: keyof typeof incidentKinds;
  summary: string;
  receivedAt: string;
  receiptEvidenceFileIds: string[];
  externalReference: string | null;
  externalDueAt: string | null;
  externalRuleBasis: string | null;
  remediationTrigger: 'VERIFICATION_CONFIRMED' | 'NOTICE_RECEIVED' | null;
  durationHours: number | null;
  obligationId: string | null;
  blockingResume: boolean;
  resolutionEvidenceFileIds: string[];
  externalComplaintConfirmation: ReceiptEvidence | null;
}
export type IncidentCreate = Pick<
  Incident,
  | 'contractId'
  | 'kind'
  | 'summary'
  | 'receivedAt'
  | 'receiptEvidenceFileIds'
  | 'externalReference'
  | 'externalDueAt'
  | 'externalRuleBasis'
  | 'remediationTrigger'
  | 'durationHours'
  | 'blockingResume'
>;

export const dutyTypes = {
  NOTICE_ACK: 'Xác nhận thông báo',
  REMEDIATION: 'Khắc phục',
  TERM_REVIEW: 'Rà soát kỳ hạn',
  CLOSEOUT: 'Thanh lý',
};
export const incidentKinds = {
  CONTRACT_PERFORMANCE: 'Thực hiện hợp đồng',
  PAYMENT_COMPLAINT_REFERENCE: 'Tham chiếu khiếu nại thanh toán',
};
export const stateNames: Record<string, string> = {
  OPEN: 'Đang mở',
  EVIDENCE_SUBMITTED: 'Chờ kiểm tra chứng cứ',
  RETURNED: 'Chờ bổ sung',
  CLOSED: 'Đã đóng',
  CANCELLED: 'Đã hủy',
  VERIFIED: 'Đã xác minh',
  REMEDIATION: 'Đang khắc phục',
  RESOLVED: 'Đã giải quyết',
  PENDING: 'Chờ quyết định',
  APPROVED: 'Đã chấp nhận',
  REJECTED: 'Đã từ chối',
};
export const outcomes: Record<string, string> = {
  FULFILLED: 'Đã hoàn thành',
  RENEW: 'Đề xuất gia hạn',
  DECLINE: 'Không gia hạn',
  NEW_AGREEMENT: 'Lập hợp đồng mới',
  WAIVED: 'Được miễn',
};
export const dateLabel = (value?: string | null) =>
  value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';

const offsetPattern = /(Z|[+-]\d{2}:\d{2})$/i;
export function dateInput(value: string) {
  if (!value) throw new Error('Vui lòng nhập thời điểm.');
  const date = new Date(offsetPattern.test(value) ? value : value + '+07:00');
  if (Number.isNaN(date.getTime())) throw new Error('Thời điểm không hợp lệ.');
  return date.toISOString();
}
export function localFilterDate(value?: string) {
  if (!value) return '';
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time + 7 * 3600000).toISOString().slice(0, 16) : '';
}
export const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const uuid = new RegExp('^' + uuidPattern + '$');
export const isId = (value: string) => uuid.test(value);

export async function listWork<T extends WorkRecord>(
  collection: Collection,
  params: Record<string, string>,
  signal: AbortSignal
) {
  return (await apiClient.get<PageResponse<T>>('/api/v1/' + collection, { params, signal })).data;
}
export async function getWork<T extends WorkRecord>(
  collection: Collection,
  id: string,
  signal?: AbortSignal
) {
  return (await apiClient.get<T>('/api/v1/' + collection + '/' + id, { signal })).data;
}
export async function commandWork<T extends WorkRecord>(
  collection: Collection,
  record: T,
  body: Record<string, unknown>,
  key: string
) {
  return (
    await apiClient.post<T>('/api/v1/' + collection + '/' + record.id + '/commands', body, {
      headers: { 'Idempotency-Key': key, 'If-Match': `"r-${record.version}"` },
    })
  ).data;
}
export async function createIncident(body: IncidentCreate, key: string) {
  return (
    await apiClient.post<Incident>('/api/v1/incidents', body, {
      headers: { 'Idempotency-Key': key },
    })
  ).data;
}
