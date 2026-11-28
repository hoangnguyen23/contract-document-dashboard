import { apiClient } from '@/lib/api';
import { contractApi } from '@/lib/businessApi';
import type { Contract, StoredFile } from '@/types/business';

export interface SigningSource {
  contractId: string;
  artifactId: string;
  artifactHash: string;
  branchId: string;
  bytes: ArrayBuffer;
}

function signableContract(contract: Contract) {
  if (contract.state !== 'PREPARED' || !contract.allowedActions.includes('SIGN')) {
    throw new Error('Hợp đồng hiện không cho phép lập bằng chứng ký.');
  }
  const artifactId = contract.approvedArtifactId;
  const artifactHash = contract.approvedArtifactHash;
  if (!artifactId || !artifactHash || !/^[0-9a-f]{64}$/.test(artifactHash)) {
    throw new Error('Chưa có bản PDF đã duyệt hoặc không thể xác định nguồn PDF.');
  }
  return { contractId: contract.id, artifactId, artifactHash, branchId: contract.branchId };
}

async function sha256(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Mở ứng dụng qua HTTPS hoặc localhost để kiểm tra PDF và ký tay.');
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
}

export async function loadSigningSource(contractId: string, signal: AbortSignal): Promise<SigningSource> {
  const { data } = await apiClient.get<Contract>(`/api/v1/contracts/${encodeURIComponent(contractId)}`, { signal });
  const source = signableContract(data);
  const response = await apiClient.get<ArrayBuffer>(`/api/v1/files/${encodeURIComponent(source.artifactId)}/content`, {
    params: { representation: 'FULL' },
    responseType: 'arraybuffer',
    signal,
  });
  const contentType = String(response.headers['content-type'] ?? '').split(';')[0].trim();
  if (contentType !== 'application/pdf' || response.headers['x-content-sha256'] !== source.artifactHash || await sha256(response.data) !== source.artifactHash) {
    throw new Error('PDF tải về không khớp dấu kiểm tra của bản đã duyệt. Tải lại từ chi tiết hợp đồng.');
  }
  return { ...source, bytes: response.data };
}

export async function uploadHandwrittenCopy(source: SigningSource, file: File, idempotencyKey: string): Promise<StoredFile> {
  const current = signableContract(await contractApi.getById(source.contractId));
  if (current.artifactId !== source.artifactId || current.artifactHash !== source.artifactHash || current.branchId !== source.branchId) {
    throw new Error('Nguồn hợp đồng đã thay đổi. Mở lại PDF đã duyệt trước khi tạo bản ký mới.');
  }
  const data = new FormData();
  data.append('file', file);
  data.append('branchId', source.branchId);
  data.append('targetKind', 'CONTRACT');
  data.append('targetId', source.contractId);
  data.append('purpose', 'SIGNING_COPY');
  const response = await apiClient.post<StoredFile>('/api/v1/files', data, {
    headers: { 'Content-Type': 'multipart/form-data', 'Idempotency-Key': idempotencyKey },
  });
  const receipt = response.data;
  if (receipt.targetId !== source.contractId || receipt.targetKind !== 'CONTRACT' || receipt.purpose !== 'SIGNING_COPY') {
    throw new Error('Biên nhận tải lên không khớp bản ký của hợp đồng này.');
  }
  return receipt;
}

export async function createHandwrittenPdf(source: SigningSource, png: ArrayBuffer) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.load(source.bytes);
  const ink = await pdf.embedPng(png);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);
  const color = rgb(0.12, 0.20, 0.33);
  page.drawText('Handwritten signature evidence', { x: 46, y: 758, size: 19, font: bold, color });
  page.drawText('This page records ink supplied in the contract workspace.', { x: 46, y: 726, size: 11, font: regular, color });
  page.drawText('Review the sender identity and signing authority in the dossier.', { x: 46, y: 708, size: 11, font: regular, color });
  page.drawText(`Contract ID: ${source.contractId}`, { x: 46, y: 650, size: 10, font: regular, color });
  page.drawText(`Approved PDF ID: ${source.artifactId}`, { x: 46, y: 630, size: 10, font: regular, color });
  page.drawText('Approved PDF SHA-256', { x: 46, y: 601, size: 11, font: bold, color });
  page.drawText(source.artifactHash, { x: 46, y: 580, size: 9, font: regular, color });
  const image = ink.scaleToFit(480, 155);
  page.drawRectangle({ x: 46, y: 340, width: 503, height: 190, borderColor: color, borderWidth: 0.7 });
  page.drawImage(ink, { x: 46 + (503 - image.width) / 2, y: 340 + (190 - image.height) / 2, width: image.width, height: image.height });
  const bytes = await pdf.save();
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  if (buffer.byteLength > 10 * 1024 * 1024) throw new Error('Bản PDF có chữ ký vượt quá giới hạn tải lên 10 MiB.');
  return new File([buffer], 'hop-dong-co-chu-ky-tay.pdf', { type: 'application/pdf' });
}
