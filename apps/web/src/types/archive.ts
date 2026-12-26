import type { Role } from './auth';

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  active: boolean;
  createdAt: string;
  userCount: number;
  customerCount: number;
}

export interface AppUser {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  role: Role;
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
  active: boolean;
  createdAt: string;
  twoFactorEnabled: boolean;
}

export interface DocumentType {
  code: string;
  name: string;
  description: string | null;
  hasExpiry: boolean;
  active: boolean;
  sortOrder: number;
  documentCount: number;
  /** Viewed and downloaded files of this type carry the viewer's name. */
  watermark: boolean;
  /** Years kept after archiving; null means permanently. */
  retentionYears: number | null;
}

export interface Customer {
  id: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  name: string;
  taxCode: string;
  address: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  note: string | null;
  dossierCount: number;
  documentCount: number;
  createdAt: string;
  updatedAt: string;
}

export type CustomerInput = Pick<Customer, 'name' | 'taxCode' | 'address' | 'contactName' | 'contactPhone' | 'contactEmail' | 'note'> & {
  branchId?: string | null;
};

export type DossierStatus = 'IN_PROGRESS' | 'COMPLETE' | 'ARCHIVED' | 'DISPOSED';

export interface Dossier {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  customerTaxCode: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  title: string;
  status: DossierStatus;
  note: string | null;
  documentCount: number;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  completedByName: string | null;
  completedAt: string | null;
  archivedByName: string | null;
  archivedAt: string | null;
  typeCode: string | null;
  typeName: string | null;
  requiredTotal: number;
  requiredMet: number;
  /** LEGAL: the customer's shared legal papers; BUSINESS: an ordinary dossier. */
  kind: 'BUSINESS' | 'LEGAL';
  linkedCount: number;
}

export interface DossierTypeRequirement {
  documentTypeCode: string;
  documentTypeName?: string;
  required: boolean;
  note: string | null;
}

export interface DossierType {
  code: string;
  name: string;
  description: string | null;
  active: boolean;
  sortOrder: number;
  requirements: DossierTypeRequirement[];
  dossierCount: number;
}

export type ChecklistItemStatus = 'OK' | 'MISSING' | 'EXPIRED' | 'REJECTED';

export interface DossierChecklist {
  dossierTypeCode: string | null;
  dossierTypeName: string | null;
  items: { documentTypeCode: string; documentTypeName: string; required: boolean; note: string | null; documentCount: number; status: ChecklistItemStatus }[];
  requiredTotal: number;
  requiredMet: number;
  percent: number;
  extras: { documentTypeCode: string; documentTypeName: string; documentCount: number }[];
}

export type ScanStatus = 'PENDING' | 'CLEAN' | 'INFECTED' | 'SKIPPED';
export type ReviewStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface DocumentSummary {
  id: string;
  dossierId: string;
  dossierCode: string;
  dossierTitle: string;
  dossierStatus: DossierStatus;
  customerId: string;
  customerName: string;
  customerTaxCode: string;
  branchId: string;
  branchCode: string;
  typeCode: string;
  typeName: string;
  title: string;
  documentNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  tags: string[];
  note: string | null;
  currentVersion: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  scanStatus: ScanStatus;
  ocrStatus: OcrStatus;
  hasText: boolean;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  snippet: string | null;
  reviewStatus: ReviewStatus;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
}

export type OcrStatus = 'NONE' | 'PENDING' | 'DONE' | 'FAILED';

export interface DocumentVersion {
  id: string;
  versionNo: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  scanStatus: ScanStatus;
  scannedAt: string | null;
  ocrStatus: OcrStatus;
  hasText: boolean;
  uploadedByName: string | null;
  uploadedAt: string;
}

/** What the server read from a file before upload; every field is a suggestion. */
export interface UploadCheck {
  source: 'PDF' | 'OCR' | 'NONE';
  textStart: string | null;
  /** Everything read from the file, for the AI to read and the screen to highlight in. */
  text: string | null;
  fields: {
    documentNumber: string | null;
    issuedOn: string | null;
    expiresOn: string | null;
    taxCode: string | null;
    companyName: string | null;
  };
  /** Things that do not fit the dossier; they never block the upload. */
  warnings: { code: 'TAX_CODE_MISMATCH' | 'COMPANY_MISMATCH' | 'DUPLICATE_FILE'; message: string }[];
  /** Earlier scans of the same paper for this customer (a rescan), best match first. */
  nearDuplicates?: import('./insights').NearDuplicate[];
}

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  createdAt: string;
}

export interface VersionText {
  versionNo: number;
  ocrStatus: OcrStatus;
  text: string | null;
}

export interface DocumentDetail {
  document: DocumentSummary;
  versions: DocumentVersion[];
  /** Details a person confirmed (amount, borrower, representative...), in their plain form. */
  details: Record<string, string>;
}

export interface DocumentMetadata {
  typeCode: string;
  title: string;
  documentNumber: string;
  issuedOn: string;
  expiresOn: string;
  tags: string[];
  note: string;
  /** Only sent when changed; leaving it out keeps the stored details. */
  details?: Record<string, string>;
}

export type FieldKind = 'TEXT' | 'PERSON' | 'CODE' | 'DATE' | 'MONEY' | 'PERCENT' | 'TAX_CODE';
export interface ExtractionField { key: string; label: string; kind: FieldKind; hint: string }
export interface ExtractionFields { common: ExtractionField[]; byType: Record<string, ExtractionField[]> }
export interface ExtractionStatus { enabled: boolean; available: boolean; model: string; message: string | null }
export interface AiSuggestion {
  key: string;
  label: string;
  kind: FieldKind;
  value: string;
  display: string;
  confidence: number;
  level: 'HIGH' | 'MEDIUM' | 'LOW';
  /** Where the value is written in the text that was read. */
  start: number;
  end: number;
  source: string;
  rule: string | null;
  ruleDisplay: string | null;
  agreesWithRule: boolean | null;
  notes: string[];
  /** RULE when the model left the field empty or its value was less clearly labelled in the text. */
  origin: 'AI' | 'RULE';
  /** What the model itself read, when that passed the checks. */
  ai: string | null;
  aiDisplay: string | null;
}
export interface AiRejected { key: string; label: string; value: string; reason: string }
export interface AiResult {
  available: boolean;
  model: string;
  millis: number;
  message: string | null;
  fields: AiSuggestion[];
  rejected: AiRejected[];
}
export interface EvaluationScore { correct: number; wrong: number; missed: number; extra: number }
export interface EvaluationField {
  key: string; label: string; truth: string | null; rule: string | null; ai: string | null;
  ruleOk: boolean | null; aiOk: boolean | null; aiConfidence: number | null; aiRejected: string | null; aiRejectedReason: string | null;
  /** What the screens suggest: the AI and the rules together. Missing in runs from before they were combined. */
  combined: string | null; combinedOk: boolean | null;
}
export interface EvaluationDocument {
  id: string; title: string; typeCode: string; typeName: string; dossierCode: string; millis: number;
  aiAvailable: boolean; aiMessage: string | null; fields: EvaluationField[];
}
export interface EvaluationFieldSummary {
  key: string; label: string; withTruth: number; hasRule: boolean; rule: EvaluationScore; ai: EvaluationScore; combined: EvaluationScore;
  blockedWrong: number; blockedRight: number;
}
export interface Evaluation {
  id: string; model: string; status: 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED'; total: number; done: number;
  startedAt: string; finishedAt: string | null; startedByName: string | null; message: string | null;
  fields: EvaluationFieldSummary[]; rule: EvaluationScore; ai: EvaluationScore; combined: EvaluationScore | null; ruleOnRuleFields: EvaluationScore;
  aiOnRuleFields: EvaluationScore; averageMillis: number; blockedWrong: number; blockedRight: number;
  documents: EvaluationDocument[];
}

export interface DocumentQuery {
  q?: string;
  typeCode?: string;
  branchId?: string;
  customerId?: string;
  dossierId?: string;
  dossierStatus?: string;
  issuedFrom?: string;
  issuedTo?: string;
  expiry?: '' | 'EXPIRING' | 'EXPIRED';
  days?: number;
  tag?: string;
  sort?: string;
  review?: string;
  page?: number;
  size?: number;
}

export interface Dashboard {
  customers: number;
  dossiers: Record<DossierStatus, number>;
  documents: number;
  documentsThisMonth: number;
  expiringSoon: number;
  expired: number;
  pendingScan: number;
  byType: { typeCode: string; typeName: string; documents: number }[];
  byBranch: { branchId: string; branchCode: string; branchName: string; customers: number; dossiers: number; documents: number }[];
  /** Last 12 months, oldest first; month is the first day (yyyy-MM-01). */
  uploadsByMonth: MonthCount[];
  openedByMonth: MonthCount[];
  /** This month and the next 11. */
  expiringByMonth: MonthCount[];
  storedBytes: number;
  /** Work waiting for someone, by kind; see TodoStrip for the labels. */
  todo: Record<string, number>;
}

export interface MonthCount { month: string; count: number }

/** A digital signature in a PDF version, as the server checked it. */
export interface PdfSignature {
  status: 'VALID' | 'MODIFIED_AFTER' | 'INVALID' | 'UNREADABLE';
  signerName: string | null;
  organization: string | null;
  issuer: string | null;
  serialNumber: string | null;
  signedAt: string | null;
  certificateFrom: string | null;
  certificateTo: string | null;
  certificateValidAtSigning: boolean | null;
  coversWholeFile: boolean;
  reason: string | null;
  location: string | null;
  subFilter: string | null;
}

export interface HistoryEvent {
  id: number;
  at: string;
  username: string | null;
  displayName: string | null;
  branchCode: string | null;
  action: string;
  detail: string | null;
  ipAddress: string | null;
}

export interface AuditVerification {
  intact: boolean;
  entries: number;
  lastChainNo: number | null;
  lastHash: string | null;
  firstBreak: { chainNo: number; id: number; at: string; action: string; reason: string } | null;
  /** Whether the entry noted at the previous check still has the same hash; null when none was passed. */
  anchorMatches: boolean | null;
  checkedAt: string;
}

export interface AuditEntry {
  id: number;
  at: string;
  userId: string | null;
  username: string | null;
  branchCode: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: string | null;
  ipAddress: string | null;
}

export type FindingSeverity = 'ERROR' | 'WARNING' | 'INFO';

/** Cross-check of a dossier's documents against each other and the customer record. */
export interface ConsistencyReport {
  checkedAt: string;
  documentsChecked: number;
  documentsWithoutText: number;
  facts: { legalRepresentative: string | null; representativeSource: string | null; charterCapital: number | null; headOffice: string | null; grantees: string[] };
  findings: { severity: FindingSeverity; code: string; title: string; message: string; documentIds: string[] }[];
}

/** A shared legal paper linked into a business dossier. */
export interface LinkedDocument {
  documentId: string;
  typeCode: string;
  typeName: string;
  title: string;
  documentNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  currentVersion: number;
  linkedVersion: number;
  newerVersion: boolean;
  expired: boolean;
  reviewStatus: ReviewStatus;
  scanStatus: ScanStatus;
  linkedByName: string | null;
  linkedAt: string;
}

export interface DocumentUsage { dossierId: string; dossierCode: string; dossierTitle: string; dossierStatus: DossierStatus; linkedVersion: number }

export type AlertStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

export interface AccessAlert {
  id: string;
  ruleCode: string;
  ruleName: string;
  userId: string | null;
  username: string;
  displayName: string | null;
  branchCode: string | null;
  windowStart: string;
  windowEnd: string;
  firstAt: string;
  lastAt: string;
  eventCount: number;
  detail: string | null;
  status: AlertStatus;
  resolutionNote: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
}

export interface AccessAlertRule { code: string; name: string; description: string; enabled: boolean; threshold: number; windowMinutes: number }

export type AccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';

/** A request for temporary read access to a dossier of another branch. */
export interface AccessRequest {
  id: string;
  dossierId: string;
  dossierCode: string;
  dossierTitle: string;
  customerName: string;
  dossierBranchCode: string;
  requesterId: string;
  requesterName: string;
  requesterBranchCode: string | null;
  reason: string;
  hours: number;
  status: AccessRequestStatus;
  active: boolean;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface SealInfo {
  sealed: boolean;
  sealedAt: string | null;
  sealedByName: string | null;
  documentCount: number | null;
  manifestSha256: string | null;
  certificateSha256: string | null;
  lastVerifiedAt: string | null;
  lastVerifiedOk: boolean | null;
}

export interface SealedFile {
  documentId: string;
  title: string;
  typeName: string;
  versionNo: number;
  fileName: string;
  size: number;
  sha256: string;
  status: 'OK' | 'CHANGED' | 'MISSING';
}

export interface SealVerification {
  valid: boolean;
  sealedAt: string;
  sealedByName: string | null;
  documentCount: number;
  manifestSha256: string;
  manifestIntact: boolean;
  signatureStatus: string;
  certificateSubject: string | null;
  certificateSha256: string;
  auditChainNo: number | null;
  auditEntryIntact: boolean;
  files: SealedFile[];
  checkedAt: string;
  problems: string[];
}

export interface StorageLocation {
  id: string;
  branchId: string;
  branchCode: string;
  code: string;
  name: string;
  capacity: number | null;
  active: boolean;
  dossierCount: number;
  lentCount: number;
}

export interface DossierLoan {
  id: string;
  dossierId: string;
  dossierCode: string;
  dossierTitle: string;
  customerName: string;
  locationName: string | null;
  borrowerName: string;
  borrowerUnit: string | null;
  purpose: string;
  dueOn: string;
  lentByName: string | null;
  lentAt: string;
  returnedAt: string | null;
  returnedByName: string | null;
  returnNote: string | null;
  overdue: boolean;
}

export interface DossierPaper {
  location: StorageLocation | null;
  currentLoan: DossierLoan | null;
  history: DossierLoan[];
}

export interface Disposal {
  id: string;
  dossierId: string;
  reason: string;
  status: 'PROPOSED' | 'APPROVED' | 'REJECTED';
  proposedByName: string;
  proposedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  documentCount: number | null;
  totalBytes: number | null;
  hasRecord: boolean;
}

export interface RetentionInfo {
  retentionUntil: string | null;
  due: boolean;
  legalHold: boolean;
  legalHoldReason: string | null;
  legalHoldByName: string | null;
  legalHoldAt: string | null;
  disposedAt: string | null;
  proposal: Disposal | null;
  history: Disposal[];
}

export interface RetentionRow {
  dossierId: string;
  code: string;
  title: string;
  customerName: string;
  branchCode: string;
  status: DossierStatus;
  archivedAt: string | null;
  retentionUntil: string | null;
  due: boolean;
  legalHold: boolean;
  legalHoldReason: string | null;
  proposal: Disposal | null;
  disposedAt: string | null;
}

export type RetentionView = 'due' | 'proposed' | 'held' | 'disposed' | 'all';
