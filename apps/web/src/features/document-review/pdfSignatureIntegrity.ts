import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from 'pdf-lib';
import { ContentInfo, CryptoEngine, SignedData } from 'pkijs';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SIGNATURES = 16;
const MAX_FIELDS = 512;
const MAX_CMS_BYTES = 256 * 1024;
const DETACHED_FORMATS = new Set(['adbe.pkcs7.detached', 'ETSI.CAdES.detached']);
const SHA2: Readonly<Record<string, { name: string; signatureOids: string[] }>> = {
  '2.16.840.1.101.3.4.2.1': { name: 'SHA-256', signatureOids: ['1.2.840.113549.1.1.11', '1.2.840.10045.4.3.2'] },
  '2.16.840.1.101.3.4.2.2': { name: 'SHA-384', signatureOids: ['1.2.840.113549.1.1.12', '1.2.840.10045.4.3.3'] },
  '2.16.840.1.101.3.4.2.3': { name: 'SHA-512', signatureOids: ['1.2.840.113549.1.1.13', '1.2.840.10045.4.3.4'] },
};
const RSA_ENCRYPTION = '1.2.840.113549.1.1.1';
const CMS_CONTENT_TYPE = '1.2.840.113549.1.9.3';
const CMS_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';

const key = {
  acroForm: PDFName.of('AcroForm'), fields: PDFName.of('Fields'), fieldType: PDFName.of('FT'),
  signature: PDFName.of('Sig'), kids: PDFName.of('Kids'), value: PDFName.of('V'),
  permissions: PDFName.of('Perms'), documentCertification: PDFName.of('DocMDP'),
  contents: PDFName.of('Contents'), byteRange: PDFName.of('ByteRange'), subFilter: PDFName.of('SubFilter'),
};

type Signature = {
  format: string;
  coverage: 'whole-file' | 'earlier-revision' | 'unknown';
  status: 'match' | 'mismatch' | 'unsupported' | 'undetermined';
  detail: string;
};

export type PdfSignatureResult = { signatures: Signature[] };

function getSignatures(pdf: PDFDocument): PDFDict[] {
  const form = pdf.catalog.lookupMaybe(key.acroForm, PDFDict);
  const fields = form?.lookupMaybe(key.fields, PDFArray);
  const signatureFields = new Set<PDFDict>();
  const visitedFields = new Set<PDFDict>();
  const todo: Array<{ field: PDFDict; inheritedSignatureType: boolean }> = [];

  function enqueue(items: PDFArray | undefined, inheritedSignatureType: boolean) {
    if (!items) return;
    if (items.size() + todo.length > MAX_FIELDS) throw new Error('PDF có quá nhiều trường biểu mẫu để kiểm tra tại chỗ.');
    for (let i = 0; i < items.size(); i++) {
      const field = items.lookupMaybe(i, PDFDict);
      if (field) todo.push({ field, inheritedSignatureType });
    }
  }

  enqueue(fields, false);
  while (todo.length) {
    const { field, inheritedSignatureType } = todo.pop()!;
    if (visitedFields.has(field)) continue;
    visitedFields.add(field);
    if (visitedFields.size > MAX_FIELDS) throw new Error('PDF có quá nhiều trường biểu mẫu để kiểm tra tại chỗ.');
    const fieldType = field.lookupMaybe(key.fieldType, PDFName);
    const isSignature = fieldType ? fieldType === key.signature : inheritedSignatureType;
    if (isSignature) {
      const signature = field.lookupMaybe(key.value, PDFDict);
      if (signature) signatureFields.add(signature);
    }
    enqueue(field.lookupMaybe(key.kids, PDFArray), isSignature);
  }
  const documentCertification = pdf.catalog.lookupMaybe(key.permissions, PDFDict)?.lookupMaybe(key.documentCertification, PDFDict);
  if (documentCertification) signatureFields.add(documentCertification);
  if (signatureFields.size > MAX_SIGNATURES) throw new Error('PDF có quá nhiều chữ ký để kiểm tra tại chỗ.');
  return [...signatureFields];
}

function getByteRange(signature: PDFDict, length: number) {
  const range = signature.get(key.byteRange);
  if (!(range instanceof PDFArray) || range.size() !== 4) return;
  const values = Array.from({ length: 4 }, (_, i) => {
    const number = range.get(i);
    return number instanceof PDFNumber ? number.asNumber() : -1;
  });
  if (!values.every(Number.isSafeInteger)) return;
  const [start, gapStart, gapEnd, tailLength] = values;
  if (start !== 0 || gapStart <= 0 || gapEnd <= gapStart || tailLength <= 0 || gapEnd + tailLength > length) return;
  return { gapStart, gapEnd, revisionEnd: gapEnd + tailLength };
}

function equals(first: Uint8Array, second: Uint8Array) {
  return first.length === second.length && first.every((byte, index) => byte === second[index]);
}

function extractContents(pdfBytes: Uint8Array, signature: PDFDict, gapStart: number, gapEnd: number) {
  const contents = signature.get(key.contents);
  if (!(contents instanceof PDFHexString) || gapEnd - gapStart > MAX_CMS_BYTES * 3 || pdfBytes[gapStart] !== 0x3c || pdfBytes[gapEnd - 1] !== 0x3e) return;
  const raw = new TextDecoder('ascii').decode(pdfBytes.subarray(gapStart + 1, gapEnd - 1));
  if (!/^[\x00\t\n\f\r 0-9a-f]+$/i.test(raw)) return;
  const normalize = (value: string) => value.replace(/[\x00\t\n\f\r ]/g, '').toLowerCase();
  const hex = normalize(raw);
  if (hex.length < 4 || hex.length % 2 !== 0 || hex.length > MAX_CMS_BYTES * 2) return;
  if (hex !== normalize(contents.asString())) return;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

// PDF writers may reserve extra zero bytes. Pass exactly one definite-length DER SEQUENCE to CMS.
function cmsDer(contents: Uint8Array) {
  if (contents.length < 2 || contents[0] !== 0x30) return;
  const sizeByte = contents[1];
  const lengthBytes = sizeByte & 0x80 ? sizeByte & 0x7f : 0;
  if (sizeByte === 0x80 || lengthBytes > 3 || contents.length < lengthBytes + 2) return;
  if (lengthBytes > 0 && contents[2] === 0) return;
  let length = lengthBytes ? 0 : sizeByte;
  for (let i = 0; i < lengthBytes; i++) length = length * 256 + contents[i + 2];
  if (lengthBytes > 0 && length < 0x80) return;
  const end = 2 + lengthBytes + length;
  if (!length || end > contents.length || contents.subarray(end).some(byte => byte !== 0)) return;
  return contents.slice(0, end);
}

function loadPdf(bytes: Uint8Array) {
  return PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
}

async function checkSignature(pdfBytes: Uint8Array, signature: PDFDict, signal: AbortSignal): Promise<Signature> {
  const format = signature.lookupMaybe(key.subFilter, PDFName)?.decodeText() ?? '';
  const range = getByteRange(signature, pdfBytes.length);
  if (!range) return { format, coverage: 'unknown', status: 'undetermined', detail: 'ByteRange không mô tả hai khoảng byte hợp lệ.' };
  const { gapStart, gapEnd, revisionEnd } = range;
  const coverage = revisionEnd === pdfBytes.length ? 'whole-file' : 'earlier-revision';
  if (!DETACHED_FORMATS.has(format)) return { format, coverage, status: 'unsupported', detail: 'Bộ kiểm tra hỗ trợ CMS tách rời của PDF.' };
  const contents = extractContents(pdfBytes, signature, gapStart, gapEnd);
  const der = contents && cmsDer(contents);
  if (!der) return { format, coverage, status: 'undetermined', detail: 'Khoảng byte bị bỏ qua hoặc vùng CMS không khớp với trường chữ ký.' };

  if (coverage === 'earlier-revision') {
    // Confirm the current field's signature was reachable in the revision it claims to sign.
    try {
      const previousBytes = pdfBytes.subarray(0, revisionEnd);
      const previous = getSignatures(await loadPdf(previousBytes));
      signal.throwIfAborted();
      if (!previous.some(field => {
        const earlier = getByteRange(field, previousBytes.length);
        if (!earlier || earlier.revisionEnd !== revisionEnd || earlier.gapStart !== gapStart || earlier.gapEnd !== gapEnd || field.lookupMaybe(key.subFilter, PDFName)?.decodeText() !== format) return false;
        const earlierContents = extractContents(previousBytes, field, gapStart, gapEnd);
        return !!earlierContents && equals(earlierContents, contents);
      })) throw new Error('Missing historical signature field');
    } catch {
      signal.throwIfAborted();
      return { format, coverage, status: 'undetermined', detail: 'Không xác nhận được trường chữ ký trong phiên bản PDF trước.' };
    }
  }

  let signedData: SignedData;
  try {
    const cms = ContentInfo.fromBER(der);
    if (cms.contentType !== ContentInfo.SIGNED_DATA) throw new Error('CMS type');
    signedData = new SignedData({ schema: cms.content });
  } catch {
    return { format, coverage, status: 'undetermined', detail: 'Không đọc được CMS SignedData từ vùng chữ ký.' };
  }
  if (signedData.encapContentInfo.eContent !== undefined || signedData.encapContentInfo.eContentType !== ContentInfo.DATA) {
    return { format, coverage, status: 'unsupported', detail: 'Kiểu nội dung CMS nằm ngoài phạm vi kiểm tra bản PDF tách rời.' };
  }
  if (!signedData.signerInfos.length || signedData.signerInfos.length > 8) {
    return { format, coverage, status: 'unsupported', detail: 'CMS phải có từ một đến tám người ký.' };
  }
  const signedBytes = new Uint8Array(gapStart + revisionEnd - gapEnd);
  signedBytes.set(pdfBytes.subarray(0, gapStart));
  signedBytes.set(pdfBytes.subarray(gapEnd, revisionEnd), gapStart);
  const webCrypto = new CryptoEngine({ name: 'contract-review', crypto: globalThis.crypto });
  const digests = new Map<string, Uint8Array>();
  for (const [signer, info] of signedData.signerInfos.entries()) {
    signal.throwIfAborted();
    const hash = SHA2[info.digestAlgorithm.algorithmId];
    const signatureOid = info.signatureAlgorithm.algorithmId;
    if (!hash || (signatureOid !== RSA_ENCRYPTION && !hash.signatureOids.includes(signatureOid))) {
      return { format, coverage, status: 'unsupported', detail: 'Hỗ trợ RSA PKCS#1 v1.5 hoặc ECDSA dùng SHA-256, SHA-384 hoặc SHA-512.' };
    }
    try {
      const attrs = info.signedAttrs?.attributes;
      if (attrs || format === 'ETSI.CAdES.detached') {
        const types = attrs?.filter(attr => attr.type === CMS_CONTENT_TYPE) ?? [];
        const hashes = attrs?.filter(attr => attr.type === CMS_MESSAGE_DIGEST) ?? [];
        const type = types[0]?.values[0];
        const signedDigest = hashes[0]?.values[0];
        if (types.length !== 1 || hashes.length !== 1 || types[0].values.length !== 1 || hashes[0].values.length !== 1 ||
            type?.idBlock?.tagClass !== 1 || type.idBlock.tagNumber !== 6 || type.valueBlock.toString() !== ContentInfo.DATA ||
            signedDigest?.idBlock?.tagClass !== 1 || signedDigest.idBlock.tagNumber !== 4 || signedDigest.idBlock.isConstructed ||
            !(signedDigest.valueBlock?.valueHexView instanceof Uint8Array)) {
          return { format, coverage, status: 'undetermined', detail: 'Thuộc tính loại nội dung hoặc dấu băm CMS thiếu hoặc không hợp lệ.' };
        }
        let digest = digests.get(hash.name);
        if (!digest) {
          digest = new Uint8Array(await globalThis.crypto.subtle.digest(hash.name, signedBytes));
          digests.set(hash.name, digest);
        }
        if (!equals(digest, signedDigest.valueBlock.valueHexView)) {
          return { format, coverage, status: 'mismatch', detail: 'Dấu băm đã ký không khớp dãy byte trong PDF.' };
        }
      }
      const ok = await signedData.verify({ signer, data: signedBytes.buffer, checkChain: false }, webCrypto);
      signal.throwIfAborted();
      if (!ok) return { format, coverage, status: 'mismatch', detail: 'Chữ ký mật mã không khớp dãy byte được ký.' };
    } catch {
      signal.throwIfAborted();
      return { format, coverage, status: 'undetermined', detail: 'Không thể kiểm tra chữ ký CMS hoặc chứng thư đính kèm trên thiết bị này.' };
    }
  }
  return { format, coverage, status: 'match', detail: 'Chữ ký mật mã khớp các byte được ký.' };
}

export async function verifyPdfSignatureIntegrity(bytes: Uint8Array, signal: AbortSignal): Promise<PdfSignatureResult> {
  if (!globalThis.crypto?.subtle) throw new Error('Mở ứng dụng qua HTTPS hoặc localhost để kiểm tra chữ ký số.');
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('Kích thước PDF nằm ngoài giới hạn kiểm tra chữ ký số.');
  signal.throwIfAborted();
  const fields = getSignatures(await loadPdf(bytes));
  const signatures: Signature[] = [];
  for (const field of fields) {
    signal.throwIfAborted();
    signatures.push(await checkSignature(bytes, field, signal));
  }
  return { signatures };
}
