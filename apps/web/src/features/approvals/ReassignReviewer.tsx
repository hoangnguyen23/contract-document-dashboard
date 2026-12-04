import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import { reviewerApi } from '@/lib/businessApi';
import { approvalApi } from '@/lib/governanceApi';
import type { Round } from '@/types/governance';
import { useIntentKey } from './useIntentKey';
import { Field, Options, QueryState } from '../branch-operations/OperationFields';

export function ReassignReviewer({ round, onSaved }: { round: Round; onSaved: (next: Round) => void }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<'L1' | 'L2'>();
  const intent = useIntentKey();
  const { showApiError } = useToast();
  const options = useQuery({
    queryKey: ['reviewer-reassignment', round.targetKind, round.targetId, round.version],
    queryFn: () => reviewerApi.getOptions(round.targetKind, round.targetId),
    enabled: open,
    retry: false,
  });
  const send = useMutation({
    mutationFn: ({ reviewerId, reason }: { reviewerId: string; reason: string }) => {
      if (!level || !round.allowedActions.includes('REASSIGN'))
        throw new Error('Chưa có bước phù hợp để phân công.');
      const body = { action: 'REASSIGN' as const, level, reviewerId, reason };
      return approvalApi.command(round, body, intent.keyFor(round.id, round.version, body));
    },
    onSuccess: onSaved,
    onError: (error) => showApiError(error),
  });
  const steps = round.steps.filter((step) => step.state === 'PENDING' || step.state === 'WAITING');
  const names = Object.fromEntries(
    (options.data?.items ?? [])
      .filter(
        (item) => item.level === level && !round.steps.some((step) => step.reviewerId === item.userId)
      )
      .map((item) => [item.userId, item.displayName])
  );
  if (!round.allowedActions.includes('REASSIGN')) return null;
  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(!open)}>
        {open ? 'Đóng phân công' : 'Đổi người duyệt'}
      </Button>
      {open && (
        <QueryState query={options}>
          {options.data && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const reason = String(form.get('reason') ?? '').trim();
                const reviewerId = String(form.get('reviewerId') ?? '');
                if (reason && Object.hasOwn(names, reviewerId) && !send.isPending)
                  send.mutate({ reason, reviewerId });
              }}
            >
              <label>
                Bước xét duyệt{' '}
                <select
                  className="rounded border bg-slate-900 text-slate-200"
                  value={level ?? ''}
                  onChange={(event) => setLevel((event.target.value || undefined) as typeof level)}
                  required
                >
                  <option value="">Chọn bước</option>
                  {steps.map((step) => (
                    <option key={step.level} value={step.level}>
                      {step.level}
                    </option>
                  ))}
                </select>
              </label>
              {level && (
                <Options key={level} label="Người đủ điều kiện" name="reviewerId" values={names} />
              )}
              <Field label="Lý do đổi phân công" name="reason" required maxLength={1000} />
              <Button
                type="submit"
                size="sm"
                disabled={!level || !Object.keys(names).length}
                isLoading={send.isPending}
              >
                Lưu phân công
              </Button>
            </form>
          )}
        </QueryState>
      )}
    </div>
  );
}
