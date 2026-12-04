import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/context/AuthContext';
import { apiClient } from '@/lib/api';

export const invitationSchema = z.object({
  id: z.uuid(),
  version: z.number().int().positive(),
  recipientName: z.string().min(1),
  status: z.enum(['ISSUED', 'REDEEMED', 'SUBMITTED', 'LOCKED', 'EXPIRED', 'REVOKED']),
  createdAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  signedAt: z.iso.datetime({ offset: true }).nullable(),
  evidenceFileId: z.uuid().nullable(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export function useStaffInvitations(contractId: string) {
  const { user } = useAuth();
  const resource = `/api/v1/contracts/${contractId}/signing-invitations`;
  const queryKey = ['contract-signing-invitations', user?.id, contractId];
  const secure = window.location.protocol === 'https:' && window.isSecureContext;
  const canList = !!user?.roles.some(role => role === 'MAKER' || role === 'CHECKER');
  const list = useQuery({
    queryKey, enabled: !!contractId && secure && canList, retry: false,
    queryFn: async ({ signal }) => z.object({ items: z.array(invitationSchema) }).parse((await apiClient.get(resource, { signal })).data).items,
  });
  return { resource, queryKey, secure, canList, list };
}
