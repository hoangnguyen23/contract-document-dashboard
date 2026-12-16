import type { Replay, ReplayDocument } from '@/types/insights';

export type ReviewState = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface DocAt {
  doc: ReplayDocument;
  versionNo: number;
  review: ReviewState;
  notes: number;
  /** Changed by the event the slider stands on. */
  touched: boolean;
}

export interface DossierAt {
  at: string;
  status: string;
  sealed: boolean;
  paper: string | null;
  documents: DocAt[];
  deleted: DocAt[];
}

const time = (iso: string) => new Date(iso).getTime();

/**
 * The dossier as it stood right after event number `step` (0 = when it was opened).
 * A new version or an edit of a document drops its review back to "not reviewed", as the server does.
 */
export function dossierAt(replay: Replay, step: number): DossierAt {
  const events = replay.events.slice(0, Math.max(0, Math.min(step, replay.events.length - 1)) + 1);
  const last = events[events.length - 1];
  const until = last ? time(last.at) : time(replay.createdAt);
  let status = 'IN_PROGRESS';
  let sealed = false;
  let paper: string | null = null;
  const added = new Set<string>();
  const removed = new Set<string>();
  const review = new Map<string, ReviewState>();
  const notes = new Map<string, number>();
  for (const e of events) {
    if (e.kind === 'STATUS' && e.to) status = e.to;
    if (e.kind === 'STATUS' && e.to === 'IN_PROGRESS') sealed = false;
    if (e.kind === 'SEALED') sealed = true;
    if (e.kind === 'PAPER') paper = e.title;
    if (!e.documentId) continue;
    if (e.kind === 'DOC_ADDED') added.add(e.documentId);
    if (e.kind === 'DOC_DELETED') removed.add(e.documentId);
    if (e.kind === 'REVIEW' && e.to) review.set(e.documentId, e.to as ReviewState);
    if (e.kind === 'VERSION_ADDED' || e.kind === 'DOC_UPDATED') review.set(e.documentId, 'PENDING');
    if (e.kind === 'NOTE') notes.set(e.documentId, (notes.get(e.documentId) ?? 0) + 1);
  }
  const documents: DocAt[] = [];
  const deleted: DocAt[] = [];
  for (const doc of replay.documents) {
    // A shared paper appears when it was linked; others when they were stored (older data may have no upload entry).
    const since = doc.linked ? (doc.linkedAt ?? doc.createdAt) : doc.createdAt;
    if (!added.has(doc.id) && time(since) > until) continue;
    const versionNo = Math.max(1, doc.versions.filter((v) => time(v.uploadedAt) <= until).length);
    const state: DocAt = {
      doc, versionNo, review: review.get(doc.id) ?? 'PENDING', notes: notes.get(doc.id) ?? 0,
      touched: !!last && last.documentId === doc.id,
    };
    (removed.has(doc.id) ? deleted : documents).push(state);
  }
  return { at: last?.at ?? replay.createdAt, status, sealed, paper, documents, deleted };
}
