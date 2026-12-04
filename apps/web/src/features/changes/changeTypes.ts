import type { DocumentLink } from '@/types/business';
import type { OperationRecord } from './contractOperations';

export type ChangeTarget =
  | { kind: 'AMENDMENT'; feeVnd?: string; endExclusive?: string }
  | { kind: 'RENEWAL'; feeVnd?: string; endExclusive: string }
  | { kind: 'TARIFF_NOTICE'; feeVnd: string };

export interface Change extends OperationRecord {
  target: ChangeTarget;
  baseContractVersionId: string;
  expectedScheduleVersion: number;
  effectiveOn: string;
  documents: DocumentLink[];
  noticeId: string | null;
  artifactId: string | null;
  artifactHash: string | null;
  artifactJobId: string | null;
  signingPacketId: string | null;
  appliedVersionId: string | null;
  committedScheduleVersion: number | null;
  conflictReason: string | null;
  evaluation: {
    route: 'L1' | 'L1_L2' | 'BLOCKED';
    results: { ruleId: string; result: string; message: string }[];
  } | null;
  cancelScheduleRequest: {
    id: string;
    state: 'PENDING' | 'APPROVED' | 'REJECTED';
    reason: string;
    requesterId: string;
    evidenceFileIds: string[];
    decisionBy: string | null;
    decidedAt: string | null;
  } | null;
}

export const typeText: Record<ChangeTarget['kind'], string> = {
  AMENDMENT: 'Phụ lục thỏa thuận',
  RENEWAL: 'Gia hạn',
  TARIFF_NOTICE: 'Thông báo biểu phí',
};
