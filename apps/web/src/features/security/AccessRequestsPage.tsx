import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, Send, X } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, Textarea, fieldErrors } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, LoadingRows, PageHeader } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import type { AccessRequest } from '@/types/archive';

function StatusBadge({ r }: { r: AccessRequest }) {
  if (r.status === 'PENDING') return <Badge variant="amber">Chờ duyệt</Badge>;
  if (r.status === 'APPROVED' && r.active) return <Badge variant="emerald">Đang có hiệu lực</Badge>;
  if (r.status === 'APPROVED') return <Badge>Đã hết hạn</Badge>;
  if (r.status === 'REJECTED') return <Badge variant="rose">Bị từ chối</Badge>;
  return <Badge>Đã thu hồi</Badge>;
}

function RequestRow({ r, incoming, onDecide, onRevoke }: { r: AccessRequest; incoming: boolean; onDecide?: (r: AccessRequest, approve: boolean) => void; onRevoke: (r: AccessRequest) => void }) {
  return (
    <li className="px-5 py-4 flex flex-col sm:flex-row sm:items-start gap-3 text-sm">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-semibold text-slate-900 dark:text-white">
          {r.active || incoming ? <Link className="hover:text-indigo-600" to={`/dossiers/${r.dossierId}`}>{r.dossierCode}</Link> : r.dossierCode} · {r.dossierTitle}
        </p>
        <p className="text-slate-600 dark:text-slate-400">{r.customerName} · chi nhánh {r.dossierBranchCode}</p>
        {incoming && <p className="text-slate-700 dark:text-slate-300">Người xin: <b>{r.requesterName}</b>{r.requesterBranchCode ? ` (${r.requesterBranchCode})` : ''}</p>}
        <p className="text-slate-700 dark:text-slate-300">Lý do: {r.reason} · {r.hours} giờ</p>
        <p className="text-xs text-slate-500">Gửi lúc {formatDateTime(r.createdAt)}
          {r.decidedAt && ` · ${r.decidedByName} quyết định lúc ${formatDateTime(r.decidedAt)}`}
          {r.active && r.expiresAt && ` · hết hạn ${formatDateTime(r.expiresAt)}`}</p>
        {r.decisionNote && <p className="text-xs text-slate-600 dark:text-slate-400">Ghi chú: {r.decisionNote}</p>}
      </div>
      <div className="flex sm:flex-col items-end gap-2">
        <StatusBadge r={r} />
        {incoming && r.status === 'PENDING' && onDecide && (
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => onDecide(r, true)}><Check className="w-3.5 h-3.5" /> Duyệt</Button>
            <Button size="sm" variant="outline" onClick={() => onDecide(r, false)}><X className="w-3.5 h-3.5" /> Từ chối</Button>
          </div>
        )}
        {(r.active || (!incoming && r.status === 'PENDING')) && <Button size="sm" variant="ghost" onClick={() => onRevoke(r)}>{incoming ? 'Thu hồi' : r.active ? 'Kết thúc sớm' : 'Hủy yêu cầu'}</Button>}
      </div>
    </li>
  );
}

/** Temporary read access to a dossier of another branch: ask, decide, revoke. */
export default function AccessRequestsPage() {
  const client = useQueryClient();
  const { canReview, isAdmin } = usePermission();
  const { success, showApiError } = useToast();
  const [form, setForm] = useState({ dossierCode: '', reason: '', hours: 8 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deciding, setDeciding] = useState<{ r: AccessRequest; approve: boolean } | null>(null);
  const [note, setNote] = useState('');
  const mine = useQuery({ queryKey: ['access', 'mine'], queryFn: () => archiveApi.accessRequests('mine'), enabled: !isAdmin });
  const incoming = useQuery({ queryKey: ['access', 'incoming'], queryFn: () => archiveApi.accessRequests('incoming'), enabled: canReview });
  const refresh = () => { void client.invalidateQueries({ queryKey: ['access'] }); void client.invalidateQueries({ queryKey: ['dashboard'] }); };
  const send = useMutation({
    mutationFn: () => archiveApi.requestAccess(form),
    onSuccess: (r) => { success('Đã gửi yêu cầu', `${r.dossierCode} – chờ chi nhánh ${r.dossierBranchCode} duyệt`); setForm({ dossierCode: '', reason: '', hours: 8 }); setErrors({}); refresh(); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  const decide = useMutation({
    mutationFn: () => archiveApi.decideAccess(deciding!.r.id, deciding!.approve, note),
    onSuccess: (r) => { success(r.status === 'APPROVED' ? 'Đã duyệt' : 'Đã từ chối', r.dossierCode); setDeciding(null); refresh(); },
    onError: (error) => showApiError(error),
  });
  const revoke = useMutation({
    mutationFn: (r: AccessRequest) => archiveApi.revokeAccess(r.id),
    onSuccess: () => { success('Đã kết thúc quyền xem'); refresh(); },
    onError: (error) => showApiError(error),
  });

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <PageHeader title="Quyền xem liên chi nhánh" description="Xin quyền chỉ đọc một hồ sơ của chi nhánh khác trong vài giờ. Kiểm soát viên chi nhánh sở hữu duyệt; mọi lượt xem đều ghi nhật ký." />
      {!isAdmin && (
        <Card>
          <CardHeader><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><KeyRound className="w-4 h-4 text-indigo-500" /> Xin quyền xem</h2></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <Input label="Mã hồ sơ *" placeholder="HS-B02-2026-00012" value={form.dossierCode} error={errors.dossierCode} onChange={(e) => setForm({ ...form, dossierCode: e.target.value })} />
            <Select label="Trong" value={form.hours} onChange={(e) => setForm({ ...form, hours: Number(e.target.value) })}>
              {[2, 4, 8, 24, 48, 72].map((h) => <option key={h} value={h}>{h} giờ</option>)}
            </Select>
            <div className="sm:col-span-2"><Textarea label="Lý do *" value={form.reason} error={errors.reason} maxLength={500} placeholder="VD: Khách hàng đến giao dịch tại chi nhánh mình, cần đối chiếu giấy ủy quyền" onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
            <div className="sm:col-span-2 flex justify-end"><Button isLoading={send.isPending} onClick={() => send.mutate()}><Send className="w-4 h-4" /> Gửi yêu cầu</Button></div>
          </CardContent>
        </Card>
      )}
      {canReview && (
        <Card>
          <CardHeader><h2 className="font-semibold text-slate-900 dark:text-white">Yêu cầu xem hồ sơ {isAdmin ? 'của mọi chi nhánh' : 'của chi nhánh bạn'}</h2></CardHeader>
          {incoming.isLoading ? <LoadingRows /> : incoming.data?.length
            ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{incoming.data.map((r) => <RequestRow key={r.id} r={r} incoming onDecide={(x, approve) => { setDeciding({ r: x, approve }); setNote(''); }} onRevoke={(x) => revoke.mutate(x)} />)}</ul>
            : <EmptyState title="Chưa có yêu cầu nào" />}
        </Card>
      )}
      {!isAdmin && (
        <Card>
          <CardHeader><h2 className="font-semibold text-slate-900 dark:text-white">Yêu cầu của tôi</h2></CardHeader>
          {mine.isLoading ? <LoadingRows /> : mine.data?.length
            ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{mine.data.map((r) => <RequestRow key={r.id} r={r} incoming={false} onRevoke={(x) => revoke.mutate(x)} />)}</ul>
            : <EmptyState title="Bạn chưa xin quyền xem hồ sơ nào" />}
        </Card>
      )}
      <Modal open={!!deciding} onClose={() => setDeciding(null)} title={deciding?.approve ? 'Duyệt quyền xem' : 'Từ chối quyền xem'} footer={
        <><Button variant="outline" onClick={() => setDeciding(null)}>Hủy</Button>
          <Button variant={deciding?.approve ? 'primary' : 'danger'} disabled={!deciding?.approve && !note.trim()} isLoading={decide.isPending} onClick={() => decide.mutate()}>{deciding?.approve ? `Duyệt ${deciding.r.hours} giờ` : 'Từ chối'}</Button></>
      }>
        {deciding && (
          <div className="space-y-3 text-sm">
            <p>{deciding.r.requesterName} xin xem <b>{deciding.r.dossierCode}</b> ({deciding.r.customerName}) trong {deciding.r.hours} giờ.</p>
            <p className="text-slate-600 dark:text-slate-400">Lý do: {deciding.r.reason}</p>
            <Textarea label={deciding.approve ? 'Ghi chú' : 'Lý do từ chối *'} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
      </Modal>
    </div>
  );
}
