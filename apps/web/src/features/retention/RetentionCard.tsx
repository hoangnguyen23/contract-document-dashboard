import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, FileX2, Hourglass, Lock, Unlock, X } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Textarea, fieldErrors } from '@/components/ui/Form';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { formatDate, formatDateTime } from '@/lib/format';
import type { Disposal } from '@/types/archive';

type Action = 'hold' | 'release' | 'propose' | 'reject' | 'approve';
const titles: Record<Action, string> = {
  hold: 'Phong tỏa hồ sơ', release: 'Gỡ phong tỏa', propose: 'Đề xuất tiêu hủy', reject: 'Từ chối tiêu hủy', approve: 'Duyệt tiêu hủy',
};
const disposalLabels: Record<Disposal['status'], string> = { PROPOSED: 'Chờ duyệt', APPROVED: 'Đã tiêu hủy', REJECTED: 'Từ chối' };

/** Retention of an archived dossier: until when it is kept, legal hold, and the two-person disposal. */
export function RetentionCard({ dossierId, branchWritable }: { dossierId: string; branchWritable: boolean }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const { canReview, isAdmin } = usePermission();
  const { success, showApiError } = useToast();
  const info = useQuery({ queryKey: ['retention', dossierId], queryFn: () => archiveApi.dossierRetention(dossierId) });
  const [action, setAction] = useState<Action | null>(null);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const run = useMutation({
    mutationFn: () => {
      const r = info.data!;
      switch (action) {
        case 'hold': return archiveApi.setLegalHold(dossierId, true, text);
        case 'release': return archiveApi.setLegalHold(dossierId, false, text);
        case 'propose': return archiveApi.proposeDisposal(dossierId, text);
        case 'reject': return archiveApi.decideDisposal(r.proposal!.id, false, text);
        default: return archiveApi.decideDisposal(r.proposal!.id, true, text);
      }
    },
    onSuccess: () => {
      success(titles[action!]);
      setAction(null);
      void client.invalidateQueries({ queryKey: ['retention', dossierId] });
      void client.invalidateQueries({ queryKey: ['dossier', dossierId] });
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  const open = (a: Action) => { setErrors({}); setText(''); setAction(a); };

  const r = info.data;
  if (!r) return null;
  const supervisorHere = canReview && branchWritable;
  const proposal = r.proposal;
  const mine = proposal && user && proposal.proposedByName === user.displayName;

  return (
    <Card>
      <CardHeader>
        <h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Hourglass className="w-4 h-4 text-indigo-500" /> Thời hạn lưu trữ</h2>
      </CardHeader>
      <div className="px-5 py-4 space-y-3 text-sm">
        {r.disposedAt ? (
          <p className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300"><FileX2 className="w-4 h-4" /> Đã tiêu hủy lúc {formatDateTime(r.disposedAt)}</p>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span>Lưu trữ đến: <b>{r.retentionUntil ? formatDate(r.retentionUntil) : 'vĩnh viễn'}</b></span>
            {r.due && <Badge variant="amber">Đã hết hạn</Badge>}
          </div>
        )}
        {r.legalHold && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300"><Lock className="w-3.5 h-3.5" /> Đang phong tỏa, không được tiêu hủy</p>
            <p className="mt-1">{r.legalHoldReason}</p>
            <p className="text-slate-500 mt-0.5">{r.legalHoldByName} · {formatDateTime(r.legalHoldAt)}</p>
          </div>
        )}
        {proposal && (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs">
            <p className="font-semibold">Đề xuất tiêu hủy chờ quản trị viên duyệt</p>
            <p className="mt-1">{proposal.reason}</p>
            <p className="text-slate-500 mt-0.5">{proposal.proposedByName} · {formatDateTime(proposal.proposedAt)}</p>
            {isAdmin && (
              <div className="flex gap-2 mt-2">
                {!mine && <Button size="sm" variant="danger" onClick={() => open('approve')}><Check className="w-3.5 h-3.5" /> Duyệt tiêu hủy</Button>}
                <Button size="sm" variant="outline" onClick={() => open('reject')}><X className="w-3.5 h-3.5" /> {mine ? 'Rút đề xuất' : 'Từ chối'}</Button>
              </div>
            )}
          </div>
        )}
        {!r.disposedAt && supervisorHere && (
          <div className="flex flex-wrap gap-2">
            {r.legalHold
              ? <Button size="sm" variant="outline" onClick={() => open('release')}><Unlock className="w-3.5 h-3.5" /> Gỡ phong tỏa</Button>
              : <Button size="sm" variant="outline" onClick={() => open('hold')}><Lock className="w-3.5 h-3.5" /> Phong tỏa</Button>}
            {r.due && !proposal && <Button size="sm" variant="secondary" onClick={() => open('propose')}><Ban className="w-3.5 h-3.5" /> Đề xuất tiêu hủy</Button>}
          </div>
        )}
        {r.history.filter((h) => h.status !== 'PROPOSED').length > 0 && (
          <ul className="space-y-1.5 text-xs border-t border-slate-100 dark:border-slate-800 pt-2">
            {r.history.filter((h) => h.status !== 'PROPOSED').map((h) => (
              <li key={h.id}>
                <Badge variant={h.status === 'APPROVED' ? 'rose' : 'slate'}>{disposalLabels[h.status]}</Badge>{' '}
                {h.decidedByName} · {formatDateTime(h.decidedAt)}{h.decisionNote && ` · ${h.decisionNote}`}
                {h.hasRecord && <div className="mt-1"><DownloadLink href={`/api/v1/disposals/${h.id}/record.pdf`}>Biên bản tiêu hủy (PDF ký số)</DownloadLink></div>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal open={action !== null} onClose={() => setAction(null)} title={action ? titles[action] : ''} footer={
        <><Button variant="outline" onClick={() => setAction(null)}>Hủy</Button>
          <Button variant={action === 'approve' ? 'danger' : 'primary'} onClick={() => run.mutate()} isLoading={run.isPending}>Xác nhận</Button></>
      }>
        <div className="space-y-3">
          {action === 'approve' && (
            <p className="text-sm text-rose-700 dark:text-rose-300">Toàn bộ tệp và nội dung chữ của hồ sơ sẽ bị xóa vĩnh viễn, không khôi phục được. Hệ thống giữ lại thông tin mô tả, nhật ký và biên bản tiêu hủy.</p>
          )}
          <Textarea rows={3} value={text}
            label={action === 'approve' ? 'Ý kiến (tùy chọn)' : action === 'propose' ? 'Lý do đề xuất' : action === 'reject' ? 'Lý do' : 'Căn cứ (văn bản, vụ việc…)'}
            error={errors.reason ?? errors.note} onChange={(e) => setText(e.target.value)} />
        </div>
      </Modal>
    </Card>
  );
}
