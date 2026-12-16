import { useAuth } from '@/context/AuthContext';

/** Menu and button visibility. The server enforces the same rules on every request. */
export function usePermission() {
  const { user } = useAuth();
  const role = user?.role;
  return {
    role,
    isAdmin: role === 'ADMIN',
    isSupervisor: role === 'SUPERVISOR',
    canReview: role === 'SUPERVISOR' || role === 'ADMIN',
    canViewAudit: role === 'SUPERVISOR' || role === 'ADMIN',
    canManageSystem: role === 'ADMIN',
    /** Changes are only made inside one's own branch; another branch's dossier opened with a temporary grant is read-only. */
    canWriteBranch: (branchId: string | null | undefined) => role === 'ADMIN' || (!!branchId && branchId === user?.branchId),
  };
}
