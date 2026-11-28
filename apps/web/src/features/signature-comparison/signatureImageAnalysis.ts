import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { apiClient } from '@/lib/api';
import type { Contract, PageResponse, StoredFile } from '@/types/business';
import { readContractPdf } from '@/features/document-review/contractPdfAccess';

type Signer = { personName: string };
export type SignatureSide = 'bank' | 'beneficiary';
type Packet = {
  id: string;
  targetId: string;
  targetKind: string;
  branchId: string;
  authority: Record<SignatureSide, Signer>;
  verificationStatus: string;
  verifiedAt: string | null;
  artifactId: string;
  artifactHash: string;
  signedCopyIds: string[];
  allowedActions: string[];
};
export type CurrentSignaturePacket = Pick<Packet, 'id' | 'signedCopyIds' | 'authority'>;
export type PdfSample = { file: StoredFile; bytes: Uint8Array };
export type Crop = { left: number; top: number; width: number; height: number };

const SCORE_WIDTH = 128;
const SCORE_HEIGHT = 64;
const MAX_PAGES = 120;
const MAX_RENDER_SIDE = 1500;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

function referenceSignerMatches(current: Signer, historical: Signer) {
  const name = (signer: Signer) => signer.personName?.trim().normalize('NFC').replace(/\s+/gu, ' ').toLocaleLowerCase('vi');
  const left = current && name(current);
  const right = historical && name(historical);
  return !!left && left === right && !left.includes('[redacted]');
}

export async function listReferenceContracts(contract: Contract, cursor: string | null, signal: AbortSignal) {
  const { data } = await apiClient.get<PageResponse<Contract>>('/api/v1/contracts', {
    params: { branchId: contract.branchId, relationshipId: contract.relationshipId, limit: 20, ...(cursor ? { cursor } : {}) },
    signal,
  });
  return {
    items: data.items.filter(other => other.id !== contract.id && other.branchId === contract.branchId
      && other.relationshipId === contract.relationshipId && !!other.signingPacketId && !!other.approvedArtifactId),
    nextCursor: data.nextCursor,
  };
}

async function readPacket(contract: Contract, packetId: string, signal: AbortSignal) {
  const { data } = await apiClient.get<Packet>(`/api/v1/signing-packets/${encodeURIComponent(packetId)}`, { signal });
  if (data.id !== packetId || data.targetKind !== 'CONTRACT' || data.targetId !== contract.id
    || data.branchId !== contract.branchId || data.artifactId !== contract.approvedArtifactId
    || data.artifactHash !== contract.approvedArtifactHash) {
    throw new Error('Hồ sơ ký trả về không khớp hợp đồng và PDF đã duyệt.');
  }
  return data;
}

export async function loadCurrentSample(contract: Contract, packetId: string, fileId: string, signal: AbortSignal) {
  const packet = await readPacket(contract, packetId, signal);
  if (packet.verificationStatus !== 'PENDING' || !packet.allowedActions.includes('VERIFY_SIGNING')
    || !packet.signedCopyIds.includes(fileId)) {
    throw new Error('Bản ký hiện tại không còn trong hồ sơ được phép xác minh.');
  }
  return readContractPdf(contract, fileId, 'signed', signal);
}

export async function readReferencePacket(contract: Contract, reference: Contract, current: CurrentSignaturePacket, side: SignatureSide, signal: AbortSignal) {
  const { data } = await apiClient.get<Contract>(`/api/v1/contracts/${encodeURIComponent(reference.id)}`, { signal });
  if (data.id !== reference.id || data.id === contract.id || data.branchId !== contract.branchId
    || data.relationshipId !== contract.relationshipId || !data.signingPacketId || !data.approvedArtifactId || !data.approvedArtifactHash) {
    throw new Error('Hợp đồng tham chiếu không còn trong cùng quan hệ và phạm vi được phép.');
  }
  const packet = await readPacket(data, data.signingPacketId, signal);
  if (packet.verificationStatus !== 'VERIFIED' || !packet.verifiedAt || !packet.signedCopyIds.length
    || !referenceSignerMatches(current.authority[side], packet.authority[side])) {
    throw new Error('Cần hồ sơ ký cũ đã xác minh và cùng tên người đại diện ở bên đã chọn.');
  }
  return { contract: data, packet };
}

export async function listReferenceFiles(reference: Awaited<ReturnType<typeof readReferencePacket>>, signal: AbortSignal) {
  const candidates = await Promise.all(reference.packet.signedCopyIds.map(async id => {
    const { data: file } = await apiClient.get<StoredFile>(`/api/v1/files/${encodeURIComponent(id)}`, { signal });
    return file.id === id && isComparableSignatureFile(file, reference.contract) ? file : null;
  }));
  return candidates.filter(file => file !== null);
}

export function isComparableSignatureFile(file: StoredFile, contract: Contract) {
  return file.targetKind === 'CONTRACT' && file.targetId === contract.id && file.branchId === contract.branchId
    && file.purpose === 'SIGNING_COPY' && file.origin === 'UPLOADED' && file.state === 'CLEAN'
    && file.mediaType === 'application/pdf' && Number.isSafeInteger(file.sizeBytes)
    && file.sizeBytes >= 5 && file.sizeBytes <= MAX_SOURCE_BYTES && file.allowedActions.includes('DOWNLOAD_FULL');
}

export async function renderSignaturePage(bytes: Uint8Array, pageNumber: number | null, signal: AbortSignal) {
  signal.throwIfAborted();
  const workerUrl = new URL(pdfWorkerUrl, window.location.href);
  if (workerUrl.origin !== window.location.origin) throw new Error('Bộ đọc PDF cần được phục vụ từ ứng dụng.');
  GlobalWorkerOptions.workerSrc = workerUrl.href;
  const task = getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    enableXfa: false,
    stopAtErrors: true,
    maxImageSize: 25_000_000,
  });
  const cancel = () => { void task.destroy().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages < 1 || pdf.numPages > MAX_PAGES) throw new Error(`Chỉ hỗ trợ PDF tối đa ${MAX_PAGES} trang.`);
    const index = pageNumber ?? pdf.numPages;
    if (!Number.isInteger(index) || index < 1 || index > pdf.numPages) throw new Error('Số trang PDF không hợp lệ.');
    const page = await pdf.getPage(index);
    try {
      const original = page.getViewport({ scale: 1 });
      const longest = Math.max(original.width, original.height);
      if (!Number.isFinite(longest) || longest <= 0) throw new Error('Kích thước trang PDF không hợp lệ.');
      const viewport = page.getViewport({ scale: Math.min(3, MAX_RENDER_SIDE / longest) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      try {
        await page.render({ canvas, viewport, background: '#ffffff' }).promise;
        signal.throwIfAborted();
        return { canvas, pageNumber: index, pages: pdf.numPages };
      } catch (error) {
        canvas.width = 0;
        canvas.height = 0;
        throw error;
      }
    } finally { page.cleanup(); }
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted) await task.destroy().catch(() => undefined);
  }
}

export function cropSignature(canvas: HTMLCanvasElement, crop: Crop) {
  const left = Math.floor(canvas.width * crop.left);
  const top = Math.floor(canvas.height * crop.top);
  const width = Math.min(canvas.width - left, Math.ceil(canvas.width * crop.width));
  const height = Math.min(canvas.height - top, Math.ceil(canvas.height * crop.height));
  if (width < 12 || height < 8) throw new Error('Khoanh vùng rộng hơn để bao đủ chữ ký.');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Trình duyệt không đọc được vùng ảnh đã chọn.');
  const { data } = context.getImageData(left, top, width, height);
  const ink = new Uint8Array(width * height);
  let count = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x;
      const pos = 4 * pixel;
      const brightness = 0.2126 * data[pos] + 0.7152 * data[pos + 1] + 0.0722 * data[pos + 2];
      if (data[pos + 3] < 200 || brightness >= 164) continue;
      ink[pixel] = 1;
      count += 1;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  const inkWidth = maxX - minX + 1;
  const inkHeight = maxY - minY + 1;
  if (count < 40 || inkWidth < 12 || inkHeight < 6 || count > width * height * 0.45) {
    throw new Error('Vùng chọn chưa có đủ nét rõ. Hãy khoanh riêng chữ ký và tránh nền tối, văn bản hoặc con dấu.');
  }
  const mask = new Uint8Array(SCORE_WIDTH * SCORE_HEIGHT);
  const scale = Math.min((SCORE_WIDTH - 6) / inkWidth, (SCORE_HEIGHT - 6) / inkHeight);
  const offsetX = (SCORE_WIDTH - scale * inkWidth) / 2;
  const offsetY = (SCORE_HEIGHT - scale * inkHeight) / 2;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!ink[y * width + x]) continue;
      const startX = Math.floor(offsetX + (x - minX) * scale);
      const endX = Math.ceil(offsetX + (x - minX + 1) * scale);
      const startY = Math.floor(offsetY + (y - minY) * scale);
      const endY = Math.ceil(offsetY + (y - minY + 1) * scale);
      for (let sy = startY; sy < endY; sy++) {
        mask.fill(1, sy * SCORE_WIDTH + startX, sy * SCORE_WIDTH + endX);
      }
    }
  }
  return mask;
}

function meanCoverage(source: Uint8Array, reference: Uint8Array) {
  let inkCount = 0;
  let matched = 0;
  for (let index = 0; index < source.length; index++) {
    if (!source[index]) continue;
    inkCount += 1;
    const y = Math.floor(index / SCORE_WIDTH);
    const x = index % SCORE_WIDTH;
    let best = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ny = y + dy;
        const nx = x + dx;
        if (ny < 0 || ny >= SCORE_HEIGHT || nx < 0 || nx >= SCORE_WIDTH || !reference[ny * SCORE_WIDTH + nx]) continue;
        best = Math.max(best, 1 - 0.28 * Math.hypot(dx, dy));
      }
    }
    matched += best;
  }
  return matched / inkCount;
}

export function compareSignatureInk(current: Uint8Array, reference: Uint8Array) {
  return Math.round(50 * (meanCoverage(current, reference) + meanCoverage(reference, current)));
}
