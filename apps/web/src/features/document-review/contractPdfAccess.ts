import { apiClient } from '@/lib/api';
import type { Contract, FilePage, StoredFile } from '@/types/business';

const MAX_PDF_BYTES = 10 * 1024 * 1024;

export async function listSignedContractPdfs(contract: Contract, cursor: string | null, signal: AbortSignal) {
  const { data } = await apiClient.get<FilePage>('/api/v1/files', {
    signal,
    params: {
      branchId: contract.branchId,
      targetKind: 'CONTRACT',
      targetId: contract.id,
      purpose: 'SIGNING_COPY',
      state: 'CLEAN',
      limit: 20,
      ...(cursor ? { cursor } : {}),
    },
  });
  return {
    items: data.items.filter(file => file.id !== contract.approvedArtifactId &&
      isContractPdf(file, contract) && file.purpose === 'SIGNING_COPY' && file.origin === 'UPLOADED'),
    nextCursor: data.nextCursor,
  };
}

function isContractPdf(file: StoredFile, contract: Contract) {
  return file.targetKind === 'CONTRACT' && file.targetId === contract.id && file.branchId === contract.branchId &&
    file.state === 'CLEAN' && file.mediaType === 'application/pdf' && file.allowedActions.includes('DOWNLOAD_FULL');
}

export async function readCurrentContract(contract: Contract, signal: AbortSignal) {
  const { data } = await apiClient.get<Contract>(`/api/v1/contracts/${encodeURIComponent(contract.id)}`, { signal });
  if (data.id !== contract.id || data.branchId !== contract.branchId ||
      !data.approvedArtifactId || !data.approvedArtifactHash ||
      data.approvedArtifactId !== contract.approvedArtifactId || data.approvedArtifactHash !== contract.approvedArtifactHash) {
    throw new Error('PDF đã duyệt đã thay đổi. Mở lại hợp đồng để đối chiếu với đúng phiên bản.');
  }
  return data;
}

export async function readContractPdf(contract: Contract, fileId: string, kind: 'approved' | 'signed', signal: AbortSignal) {
  const route = `/api/v1/files/${encodeURIComponent(fileId)}`;
  const { data: file } = await apiClient.get<StoredFile>(route, { signal });
  if (file.id !== fileId || !isContractPdf(file, contract)) {
    throw new Error('Tài liệu phải là PDF đã quét sạch của đúng hợp đồng và tài khoản cần có quyền đọc bản đầy đủ.');
  }
  if (kind === 'approved') {
    if (file.id !== contract.approvedArtifactId || file.sha256 !== contract.approvedArtifactHash || file.origin !== 'GENERATED') {
      throw new Error('Tệp gốc không khớp PDF đã duyệt.');
    }
  } else if (file.id === contract.approvedArtifactId || file.purpose !== 'SIGNING_COPY' || file.origin !== 'UPLOADED') {
    throw new Error('Chọn bản ký đã tải lên của hợp đồng này.');
  }
  if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 5 || file.sizeBytes > MAX_PDF_BYTES) {
    throw new Error('Kích thước PDF nằm ngoài giới hạn đọc.');
  }
  if (!globalThis.crypto?.subtle) throw new Error('Cần mở ứng dụng qua kết nối an toàn để kiểm tra SHA-256.');
  const response = await apiClient.get<ArrayBuffer>(`${route}/content`, {
    params: { representation: 'FULL' },
    responseType: 'arraybuffer',
    signal,
  });
  const bytes = new Uint8Array(response.data);
  if (String(response.headers['content-type']).split(';')[0] !== 'application/pdf' ||
      bytes.byteLength !== file.sizeBytes || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('Nội dung nhận được không đúng định dạng hoặc kích thước PDF.');
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  signal.throwIfAborted();
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== file.sha256 || hash !== response.headers['x-content-sha256']) {
    throw new Error('SHA-256 của PDF không khớp tài liệu đã lưu.');
  }
  return { file, bytes };
}
