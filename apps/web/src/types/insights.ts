/** Types of the collaboration and insight features: live events, page notes, graph, timelines, reports, scans. */
import type { DossierStatus } from './archive';

export interface LiveChange {
  action: string;
  targetType: string | null;
  targetId: string | null;
  dossierId: string | null;
  documentId: string | null;
  branchId: string | null;
  username: string | null;
  displayName: string | null;
  detail: string | null;
  at: string;
}

export interface Viewer {
  userId: string;
  username: string;
  displayName: string;
  role: 'STAFF' | 'SUPERVISOR' | 'ADMIN';
  onDocument: boolean;
}

export interface Presence { dossierId: string | null; viewers: Viewer[] }

export type AnnotationColor = 'amber' | 'rose' | 'sky' | 'emerald';

export interface Annotation {
  id: string;
  documentId: string;
  versionNo: number;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  color: AnnotationColor;
  body: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
  resolvedByName: string | null;
  resolvedAt: string | null;
  mine: boolean;
}

export type GraphKind = 'CUSTOMER' | 'PERSON' | 'DOSSIER' | 'DOCUMENT';

export interface GraphNode {
  id: string;
  kind: GraphKind;
  label: string;
  sub: string | null;
  refId: string | null;
  dossierId: string | null;
  status: string | null;
  typeCode: string | null;
  conflict: boolean;
  findings: string[];
  branchCode: string | null;
  focus: boolean;
}

export interface GraphEdge { source: string; target: string; kind: string; label: string | null; conflict: boolean }

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  summary: { customers: number; persons: number; sharedPersons: number; dossiers: number; documents: number; conflicts: number };
  builtAt: string;
  documentsOmitted: boolean;
}

export type Tone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate' | 'sky';

export interface TimelineEvent {
  id: string;
  at: string | null;
  day: string | null;
  lane: string;
  kind: string;
  title: string;
  detail: string | null;
  tone: Tone;
  dossierId: string | null;
  dossierCode: string | null;
  documentId: string | null;
  by: string | null;
}

export interface CustomerTimeline { customerId: string; customerName: string; today: string; lanes: string[]; events: TimelineEvent[] }

export interface ReplayVersion { versionNo: number; uploadedAt: string; uploadedByName: string | null; originalName: string }
export interface ReplayDocument {
  id: string; title: string; typeCode: string; typeName: string; createdAt: string; createdByName: string | null;
  deletedAt: string | null; linked: boolean; linkedAt: string | null; expiresOn: string | null; versions: ReplayVersion[];
}
export interface ReplayEvent {
  seq: number; at: string; kind: string; title: string; detail: string | null; by: string | null; documentId: string | null;
  from: DossierStatus | 'PENDING' | 'ACCEPTED' | 'REJECTED' | null; to: string | null; versionNo: number | null;
}
export interface Replay {
  dossierId: string; code: string; title: string; kind: string; createdAt: string; now: string; currentStatus: DossierStatus;
  documents: ReplayDocument[]; events: ReplayEvent[];
}

export interface FlowNode { id: string; label: string; layer: number; value: number; avgDays: number | null }
export interface Flow { nodes: FlowNode[]; links: { source: string; target: string; value: number }[]; dossiers: number; reopened: number }

export interface ExpiringDoc { id: string; title: string; typeName: string; customerName: string; dossierId: string; dossierCode: string; dossierStatus: DossierStatus }
export interface ExpiryCalendar { from: string; to: string; today: string; total: number; max: number; days: { date: string; count: number; documents: ExpiringDoc[] }[] }

export interface MapDossier { id: string; code: string; title: string; customerName: string; status: DossierStatus; borrowerName: string | null; dueOn: string | null; overdue: boolean }
export interface MapLocation { id: string; code: string; name: string; capacity: number | null; active: boolean; branchCode: string; dossiers: MapDossier[] }
export interface StorageMap { locations: MapLocation[]; unfiled: MapDossier[] }

export interface WorkItem { kind: string; title: string; subtitle: string | null; to: string; tone: Tone; at: string | null; days: number | null; mine: boolean }
export interface WorkSection { key: string; title: string; hint: string; tone: Tone; total: number; items: WorkItem[] }
export interface MyWork { greeting: string; displayName: string; today: string; sections: WorkSection[] }

export interface ChainEntry {
  chainNo: number; id: number; atUtc: string; at: string; userId: string; username: string; branchId: string; branchCode: string | null;
  action: string; targetType: string; targetId: string; detail: string; ipAddress: string; prevHash: string; hash: string; valid: boolean;
}
export interface Chain { entries: ChainEntry[]; lastChainNo: number; separator: string }

export interface Abbreviation { abbreviation: string; expansion: string; note: string | null; createdAt: string }
export interface AbbreviationUse { typed: string; alsoFinds: string }

export interface QuickResult { kind: 'CUSTOMER' | 'DOSSIER' | 'DOCUMENT'; id: string; title: string; subtitle: string; to: string }
export interface QuickSearch { customers: QuickResult[]; dossiers: QuickResult[]; documents: QuickResult[]; expanded: AbbreviationUse[] }

export interface NearDuplicate {
  documentId: string; title: string; dossierId: string; dossierCode: string; currentVersion: number; score: number;
  basis: 'TEXT' | 'IMAGE'; sameDossier: boolean; dossierEditable: boolean;
}

export interface ScanPage {
  index: number; kept: boolean; blank: boolean; rotation: number; cropped: boolean; textLayer: boolean; startsDocument: boolean;
  reason: string | null; textStart: string | null; ink: number;
}
export interface ScanSegment {
  fromPage: number; toPage: number; textStart: string | null; text: string | null;
  fields: { documentNumber: string | null; issuedOn: string | null; expiresOn: string | null; taxCode: string | null; companyName: string | null };
}
export interface ScanAnalysis { pages: ScanPage[]; segments: ScanSegment[]; pdfBase64: string; originalPages: number; keptPages: number; ocr: boolean; millis: number }

export interface SplitPart {
  fromPage: number; toPage: number; typeCode: string; title: string; documentNumber: string; issuedOn: string; expiresOn: string;
}
