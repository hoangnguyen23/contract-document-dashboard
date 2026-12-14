import type { DocumentType } from '@/types/archive';

/** Lowercases and strips Vietnamese diacritics so "Giấy Ủy quyền" and "giay_uy_quyen" compare equal. */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Turns a file name into plain words: "HD_tin-dung.2026.pdf" -> "hd tin dung 2026". */
export function fileWords(fileName: string): string {
  return fold(fileName.replace(/\.[^.]+$/, '')).replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Keywords commonly used by branch staff when naming scanned files, per default document type. */
const KEYWORDS: Record<string, string[]> = {
  DKKD: ['dkkd', 'gpkd', 'dang ky kinh doanh', 'giay phep kinh doanh', 'dang ky doanh nghiep'],
  DIEU_LE: ['dieu le'],
  GIAY_TO_NDD: ['cccd', 'cmnd', 'can cuoc', 'ho chieu', 'passport', 'nguoi dai dien', 'ndd'],
  UY_QUYEN: ['uy quyen', 'giay uq', 'uq'],
  PHU_LUC: ['phu luc', 'pl'],
  HOP_DONG: ['hop dong', 'hd', 'hdtd', 'contract'],
  BIEN_BAN: ['bien ban', 'bb'],
  DE_NGHI_DICH_VU: ['de nghi', 'dang ky dich vu', 'don dang ky', 'giay de nghi'],
};

function contains(words: string, phrase: string): boolean {
  return (' ' + words + ' ').includes(' ' + phrase + ' ');
}

/**
 * Guesses the document type from a file name. Only active types are suggested; an
 * empty string means no confident guess, so the user has to choose.
 */
export function suggestType(fileName: string, types: DocumentType[]): string {
  const words = fileWords(fileName);
  const active = types.filter((t) => t.active);
  // A type's own name (e.g. "Biên bản họp") beats the generic keyword list.
  const byName = active
    .filter((t) => t.code !== 'KHAC' && contains(words, fileWords(t.name)))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (byName) return byName.code;
  for (const [code, phrases] of Object.entries(KEYWORDS)) {
    if (active.some((t) => t.code === code) && phrases.some((p) => contains(words, p))) return code;
  }
  return '';
}

/** A readable default title from the file name, keeping the original diacritics. */
export function titleFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 250);
}
