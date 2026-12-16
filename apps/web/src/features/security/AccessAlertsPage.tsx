import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button, cn } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Checkbox, Textarea } from '@/components/ui/Form';
import { Input } from '@/components/ui/Input';
import { EmptyState, LoadError, LoadingRows, PageHeader, Pagination } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import type { AccessAlert, AccessAlertRule, AlertStatus } from '@/types/archive';

const statusLabels: Record<AlertStatus, string> = { OPEN: 'Chưa xử lý', RESOLVED: 'Đã xử lý', DISMISSED: 'Không đáng ngại' };
const statusVariant: Record<AlertStatus, 'rose' | 'emerald' | 'slate'> = { OPEN: 'rose', RESOLVED: 'emerald', DISMISSED: 'slate' };
const tabs: [string, string][] = [['OPEN', 'Chưa xử lý'], ['', 'Tất cả'], ['RESOLVED', 'Đã xử lý'], ['DISMISSED', 'Không đáng ngại']];
const isoDay = (value: string) => new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/** Unusual access found in the audit log, for supervisors (their branch) and admins. */
export default function AccessAlertsPage() {
  const client = useQueryClient();
  const { user } = useAuth();
  const { isAdmin } = usePermission();
  const { success, showApiError } = useToast();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'OPEN';
  const page = Number(params.get('page') ?? 0);
  const [closing, setClosing] = useState<AccessAlert | null>(null);
  const [outcome, setOutcome] = useState<'RESOLVED' | 'DISMISSED'>('RESOLVED');
  const [note, setNote] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const alerts = useQuery({ queryKey: ['alerts', status, page], queryFn: () => archiveApi.accessAlerts({ status, page, size: 20 }), placeholderData: keepPreviousData });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const refresh = () => { void client.invalidateQueries({ queryKey: ['alerts'] }); void client.invalidateQueries({ queryKey: ['dashboard'] }); };
  const scan = useMutation({
    mutationFn: archiveApi.scanAlerts,
    onSuccess: (r) => { success('Đã quét nhật ký', `${r.open} cảnh báo chưa xử lý`); refresh(); },
    onError: (error) => showApiError(error),
  });
  const resolve = useMutation({
    mutationFn: () => archiveApi.resolveAlert(closing!.id, outcome, note),
    onSuccess: () => { success('Đã đóng cảnh báo'); setClosing(null); refresh(); },
    onError: (error) => showApiError(error),
  });

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader title="Cảnh báo truy cập" description="Hệ thống đọc nhật ký mỗi 5 phút để tìm truy cập bất thường: mở hàng loạt, ngoài giờ, xem quá nhiều khách hàng, xuất dữ liệu liên tục, đăng nhập sai nhiều lần."
        actions={<>
          <Button variant="outline" onClick={() => setRulesOpen(true)}><SlidersHorizontal className="w-4 h-4" /> Quy tắc</Button>
          <Button isLoading={scan.isPending} onClick={() => scan.mutate()}><RefreshCw className="w-4 h-4" /> Quét ngay</Button>
        </>} />
      <Card>
        <div className="p-4 flex flex-wrap gap-1.5 border-b border-slate-100 dark:border-slate-800">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" onClick={() => set('status', key)}
              className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold', status === key ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700')}>{label}</button>
          ))}
        </div>
        {alerts.isLoading ? <LoadingRows /> : alerts.isError ? <LoadError error={alerts.error} onRetry={() => void alerts.refetch()} /> : alerts.data && alerts.data.items.length > 0 ? (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.data.items.map((a) => (
                <li key={a.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-start gap-3">
                  <ShieldAlert className={cn('w-5 h-5 shrink-0 mt-0.5', a.status === 'OPEN' ? 'text-rose-500' : 'text-slate-400')} />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold text-slate-900 dark:text-white">{a.ruleName}</p>
                    <p className="text-slate-700 dark:text-slate-300">
                      <span className="font-medium">{a.displayName ?? a.username}</span> ({a.username}{a.branchCode ? ` · ${a.branchCode}` : ''}): <b>{a.detail}</b>
                    </p>
                    <p className="text-xs text-slate-500">Từ {formatDateTime(a.firstAt)} đến {formatDateTime(a.lastAt)}</p>
                    <Link className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline" to={`/audit-logs?username=${encodeURIComponent(a.username)}&from=${isoDay(a.firstAt)}&to=${isoDay(a.lastAt)}`}>Xem nhật ký của người này</Link>
                    {a.status !== 'OPEN' && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{a.resolvedByName} · {formatDateTime(a.resolvedAt)}: {a.resolutionNote}</p>}
                  </div>
                  <div className="flex sm:flex-col items-end gap-2">
                    <Badge variant={statusVariant[a.status]}>{statusLabels[a.status]}</Badge>
                    {a.status === 'OPEN' && a.username !== user?.username && (
                      <Button size="sm" variant="outline" onClick={() => { setClosing(a); setOutcome('RESOLVED'); setNote(''); }}>Xử lý</Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={alerts.data.page} size={alerts.data.size} total={alerts.data.total} onChange={(p) => set('page', String(p))} />
          </>
        ) : <EmptyState title={status === 'OPEN' ? 'Không có cảnh báo chưa xử lý' : 'Không có cảnh báo'} hint="Bấm “Quét ngay” để đọc lại nhật ký." />}
      </Card>

      <Modal open={!!closing} onClose={() => setClosing(null)} title="Xử lý cảnh báo" footer={
        <><Button variant="outline" onClick={() => setClosing(null)}>Hủy</Button><Button disabled={!note.trim()} isLoading={resolve.isPending} onClick={() => resolve.mutate()}>Đóng cảnh báo</Button></>
      }>
        {closing && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-700 dark:text-slate-300">{closing.ruleName}: {closing.displayName ?? closing.username}, {closing.detail}.</p>
            <div className="flex gap-2">
              {(['RESOLVED', 'DISMISSED'] as const).map((o) => (
                <button key={o} type="button" onClick={() => setOutcome(o)} className={cn('flex-1 rounded-lg border px-3 py-2 text-sm font-medium', outcome === o ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' : 'border-slate-200 dark:border-slate-700')}>
                  {o === 'RESOLVED' ? 'Đã xử lý (có vấn đề)' : 'Không đáng ngại'}
                </button>
              ))}
            </div>
            <Textarea label="Ghi chú xử lý *" value={note} maxLength={1000} placeholder="VD: Đã trao đổi, nhân viên đối chiếu hồ sơ cho đợt kiểm toán nội bộ" onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
      </Modal>
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} editable={isAdmin} />
    </div>
  );
}

function RulesModal({ open, onClose, editable }: { open: boolean; onClose: () => void; editable: boolean }) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const rules = useQuery({ queryKey: ['alert-rules'], queryFn: archiveApi.alertRules, enabled: open });
  const [drafts, setDrafts] = useState<Record<string, AccessAlertRule>>({});
  const save = useMutation({
    mutationFn: async () => { for (const r of Object.values(drafts)) await archiveApi.updateAlertRule(r.code, r); },
    onSuccess: () => { success('Đã lưu quy tắc cảnh báo'); setDrafts({}); void client.invalidateQueries({ queryKey: ['alert-rules'] }); onClose(); },
    onError: (error) => showApiError(error),
  });
  const value = (r: AccessAlertRule) => drafts[r.code] ?? r;
  const change = (r: AccessAlertRule, patch: Partial<AccessAlertRule>) => setDrafts({ ...drafts, [r.code]: { ...value(r), ...patch } });
  const describe = (r: AccessAlertRule) => r.description.replace('{ngưỡng}', String(r.threshold)).replace('{cửa sổ}', String(r.windowMinutes));
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Quy tắc cảnh báo" footer={editable
      ? <><Button variant="outline" onClick={onClose}>Hủy</Button><Button disabled={Object.keys(drafts).length === 0} isLoading={save.isPending} onClick={() => save.mutate()}>Lưu</Button></>
      : <Button variant="outline" onClick={onClose}>Đóng</Button>}>
      <ul className="space-y-3">
        {rules.data?.map((r) => {
          const v = value(r);
          return (
            <li key={r.code} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{r.name}</p>
              <p className="text-xs text-slate-500">{describe(v)}</p>
              {editable && (
                <div className="grid gap-2 sm:grid-cols-[auto_1fr_1fr] items-end">
                  <Checkbox label="Bật" checked={v.enabled} onChange={(enabled) => change(r, { enabled })} />
                  <Input label="Ngưỡng" type="number" min={1} value={v.threshold} onChange={(e) => change(r, { threshold: Number(e.target.value) })} />
                  {!['OFF_HOURS', 'MANY_CUSTOMERS'].includes(r.code) && (
                    <Input label="Trong (phút)" type="number" min={5} max={1440} value={v.windowMinutes} onChange={(e) => change(r, { windowMinutes: Number(e.target.value) })} />
                  )}
                </div>
              )}
              {!editable && !r.enabled && <Badge>Đang tắt</Badge>}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
