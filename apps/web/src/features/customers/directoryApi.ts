import { apiClient } from '@/lib/api';
import type { BlockedAction, Contact, PageResponse } from '@/types/business';

export type DirectoryRecord = {
  id: string;
  version: number;
  allowedActions: string[];
  blockedActions: BlockedAction[];
};
export type Party = DirectoryRecord & { name: string; taxId: string };
export type Branch = DirectoryRecord & { name: string; code: string; active: boolean };
export type Staff = DirectoryRecord & {
  username: string;
  displayName: string;
  roles: string[];
  branchIds: string[];
  permissions: string[];
  active: boolean;
};
export type Relationship = DirectoryRecord & {
  partyId: string;
  branchId: string;
  assignedMakerId: string;
  active: boolean;
  contactVersion: number;
  confirmedContact: Contact;
};
export type ContactRequest = DirectoryRecord & {
  relationshipId: string;
  branchId: string;
  requesterId: string;
  requestedContact: Contact;
  expectedRelationshipVersion: number;
  decision: 'PENDING' | 'APPROVED' | 'REJECTED';
  decidedBy: string | null;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Collection = 'parties' | 'relationships' | 'contact-requests' | 'branches' | 'users';

export const pathOf = (collection: Collection) => '/api/v1/' + collection;
export const resourcePath = (collection: Collection, id: string) =>
  pathOf(collection) + '/' + encodeURIComponent(id);

export function directoryPage<T>(
  collection: Collection,
  params: Record<string, unknown>,
  signal: AbortSignal
) {
  return apiClient
    .get<PageResponse<T>>(pathOf(collection), { params, signal })
    .then(({ data }) => data);
}

export function directoryRecord<T>(collection: Collection, id: string, signal: AbortSignal) {
  return apiClient.get<T>(resourcePath(collection, id), { signal }).then(({ data }) => data);
}
