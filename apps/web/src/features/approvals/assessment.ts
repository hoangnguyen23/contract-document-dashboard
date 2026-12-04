import type { MandatoryCheck } from '@/types/business';

export type Code = MandatoryCheck['code'];
export type Assessment = Partial<Record<Code, MandatoryCheck>>;
export interface SourceFile {
  fileId: string;
  purpose: string;
}

export function collectChecks(values: Assessment, required: Code[], sources: SourceFile[]) {
  const checks = Object.values(values).filter((item): item is MandatoryCheck => !!item);
  if (
    !checks.length ||
    required.some((code) => !values[code]) ||
    checks.some(
      (c) =>
        !c.result ||
        !c.basis.trim() ||
        c.evidenceFileIds.length > 20 ||
        c.evidenceFileIds.some((id) => !sources.some((f) => f.fileId === id))
    )
  )
    return null;
  return checks.map((c) => ({ ...c, basis: c.basis.trim() }));
}

export function sourceFiles(source: {
  documents: SourceFile[];
  representation: { sourceFileId: string | null; checkEvidenceFileId: string | null };
}) {
  const files = [...source.documents];
  for (const fileId of [
    source.representation.sourceFileId,
    source.representation.checkEvidenceFileId,
  ]) {
    if (fileId && !files.some((f) => f.fileId === fileId))
      files.push({ fileId, purpose: 'Căn cứ đại diện' });
  }
  return files;
}
