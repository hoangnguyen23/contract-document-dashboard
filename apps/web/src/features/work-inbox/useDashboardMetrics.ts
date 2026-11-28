import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi } from '@/lib/businessApi';

const reportingRoles = new Set(['MAKER', 'CHECKER', 'MANAGER', 'DATA_OFFICER', 'AUDITOR']);

export function useDashboardMetrics(autoRefresh = false) {
  const { user } = useAuth();
  const branches = [...(user?.branchIds ?? [])].sort();
  const roles = [...(user?.roles ?? [])].sort();
  const scope = JSON.stringify([user?.id, branches, roles]);
  const canReadMetrics = branches.length > 0 && roles.some(role => reportingRoles.has(role));
  const metrics = useQuery({
    queryKey: ['dashboard-metrics', scope],
    queryFn: ({ signal }) => dashboardApi.getMetrics(signal),
    enabled: canReadMetrics,
    staleTime: 30_000,
    refetchOnWindowFocus: autoRefresh,
    refetchInterval: autoRefresh ? 60_000 : false,
    retry: false,
  });
  return { ...metrics, canReadMetrics, scope };
}
