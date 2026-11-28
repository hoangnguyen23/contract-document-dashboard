import { z } from 'zod';

const root = '/api/signing-portal/v1';
const sha256Pattern = /^[a-f0-9]{64}$/;
const csrf = z.string().regex(sha256Pattern);
const expiresAt = z.iso.datetime({ offset: true });
const inviteStatus = z.enum(['ISSUED', 'REDEEMED', 'SUBMITTED', 'LOCKED', 'EXPIRED', 'REVOKED']);
const inviteId = z.uuid();
const requestSchema = z.object({
  inviteId,
  contractId: z.uuid(),
  recipientName: z.string().min(1),
  artifactId: z.uuid(),
  artifactHash: z.string().regex(sha256Pattern),
  expiresAt,
  csrfToken: csrf,
});
const statusSchema = z.object({
  inviteId,
  status: inviteStatus,
  evidenceFileId: z.uuid().nullish(),
  scanState: z.enum(['SCANNING', 'CLEAN', 'INFECTED', 'SCAN_FAILED', 'DISPOSED']).nullish(),
});
const digitalSchema = z.object({
  status: z.enum(['UNAVAILABLE', 'NOT_STARTED', 'PREPARING', 'STARTING', 'WAITING', 'UNKNOWN', 'REJECTED', 'BLOCKED', 'SUBMITTED', 'EXPIRED']),
  documentId: z.uuid().nullable(),
});
export type DigitalStatus = z.infer<typeof digitalSchema>;

export type PortalRequest = z.infer<typeof requestSchema>;
export type PortalStatus = z.infer<typeof statusSchema>;
export type PortalSubmission = { key: string; artifactHash: string; pngBase64: string };

export class PortalProblem extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(status: number, code?: string) {
    super(`Portal request rejected (${status})`);
    this.status = status;
    this.code = code;
  }
}

async function portalFetch(path: string, signal: AbortSignal, init?: RequestInit) {
  const response = await fetch(`${root}/${path}`, {
    ...init, signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => undefined) as { code?: string } | undefined;
    throw new PortalProblem(response.status, problem?.code);
  }
  return response;
}

export const portalApi = {
  exchange: async (token: string, code: string, signal: AbortSignal) => {
    const response = await portalFetch('exchange', signal, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, code }),
    });
    return z.object({ csrfToken: csrf, expiresAt }).parse(await response.json());
  },
  request: async (signal: AbortSignal): Promise<PortalRequest> => requestSchema.parse(await (await portalFetch('request', signal)).json()),
  status: async (signal: AbortSignal): Promise<PortalStatus> => statusSchema.parse(await (await portalFetch('status', signal)).json()),
  digitalStatus: async (signal: AbortSignal): Promise<DigitalStatus> => digitalSchema.parse(await (await portalFetch('digital-signing', signal)).json()),
  digitalCommand: async (request: PortalRequest, command: { startKey: string } | null, signal: AbortSignal): Promise<DigitalStatus> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-CSRF-Token': request.csrfToken };
    if (command) headers['Idempotency-Key'] = command.startKey;
    const body = command ? { action: 'START', artifactHash: request.artifactHash, confirmed: true } : { action: 'REFRESH' };
    return digitalSchema.parse(await (await portalFetch('digital-signing', signal, { method: 'POST', headers, body: JSON.stringify(body) })).json());
  },
  artifact: async (request: PortalRequest, signal: AbortSignal) => {
    const response = await portalFetch('artifact', signal, { headers: { Accept: 'application/pdf' } });
    if (response.headers.get('content-type')?.split(';')[0].trim() !== 'application/pdf' || response.headers.get('x-content-sha256') !== request.artifactHash) {
      throw new Error('PDF binding mismatch');
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 5 || bytes.byteLength > 10 * 1024 * 1024 || new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') {
      throw new Error('Invalid approved PDF');
    }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const digest = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    if (digest !== request.artifactHash) throw new Error('PDF digest mismatch');
    return new Blob([bytes], { type: 'application/pdf' });
  },
  submit: async (request: PortalRequest, draft: PortalSubmission, signal: AbortSignal): Promise<PortalStatus> => {
    const response = await portalFetch('handwritten-evidence', signal, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': request.csrfToken, 'Idempotency-Key': draft.key },
      body: JSON.stringify({ artifactHash: draft.artifactHash, pngBase64: draft.pngBase64, confirmed: true }),
    });
    const status = statusSchema.parse(await response.json());
    if (status.inviteId !== request.inviteId || status.status !== 'SUBMITTED' || !status.evidenceFileId) throw new Error('Submission receipt mismatch');
    return status;
  },
};

export function portalError(failure: unknown, fallback: string) {
  if (!(failure instanceof PortalProblem)) return fallback;
  if (failure.status === 401 || failure.status === 403) return 'Thông tin xác nhận sai, phiên hết hạn hoặc yêu cầu ký đã bị thu hồi.';
  if (failure.status === 404) return 'Không tìm thấy yêu cầu ký hoặc cổng ký chưa được bật.';
  if (failure.status === 409) return 'Yêu cầu ký đã đổi trạng thái. Tải lại trạng thái trước khi tiếp tục.';
  if (failure.status === 429) return 'Bạn đã vượt quá số lần thử. Hãy liên hệ nhân viên phụ trách hợp đồng.';
  return fallback;
}
