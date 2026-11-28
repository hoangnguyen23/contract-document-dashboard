import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { useApprovedRevision } from '@/features/signing-packets/contractEvidence';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';
import type { Contract } from '@/types/business';
import { invitationSchema, useStaffInvitations, type Invitation } from './staffInvitations';

const labels = {
  ISSUED: 'Chờ xác nhận lời mời', REDEEMED: 'Đang có phiên ký', SUBMITTED: 'Đã nộp bản ký',
  LOCKED: 'Đã khóa', EXPIRED: 'Hết hạn', REVOKED: 'Đã thu hồi',
};
const issuance = invitationSchema.extend({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(), code: z.string().regex(/^[0-9]{8}$/).optional() });
type Intent = { key: string; version: number } & ({ kind: 'create' } | { kind: 'revoke'; id: string; reason: string });

function formatTime(value: string) {
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export function SigningInvitations({ contract, onCloseGuard }: { contract: Contract; onCloseGuard: (dirty: boolean) => void }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const isMaker = !!user?.roles?.includes('MAKER');
  const { resource, queryKey: key, secure, canList, list } = useStaffInvitations(contract.id);
  const canIssue = secure && isMaker && contract.state === 'PREPARED' && contract.allowedActions.includes('SIGN') && !!contract.approvedArtifactHash;
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<Invitation>();
  const [reason, setReason] = useState('');
  const [credentials, setCredentials] = useState<{ token: string; code: string; expiresAt: string }>();
  const [copied, setCopied] = useState<{ link: boolean; code: boolean }>({ link: false, code: false });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<Intent>();
  const current = useRef<AbortController | null>(null);
  const revision = useApprovedRevision(contract, canIssue && creating);
  const blocked = busy || !!retry;
  const sensitive = !!credentials || blocked;

  useEffect(() => () => current.current?.abort(), []);
  useEffect(() => {
    onCloseGuard(sensitive);
    return () => onCloseGuard(false);
  }, [sensitive, onCloseGuard]);
  useEffect(() => {
    function clearFromHistory(event: PageTransitionEvent) { if (event.persisted) setCredentials(undefined); }
    window.addEventListener('pageshow', clearFromHistory);
    return () => window.removeEventListener('pageshow', clearFromHistory);
  }, []);

  async function send(intent: Intent) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError('');
    setNote('');
    const config = { signal: controller.signal, headers: { 'If-Match': `"r-${intent.version}"`, 'Idempotency-Key': intent.key } };
    try {
      if (intent.kind === 'create') {
        const response = await apiClient.post(resource, { attestedRepresentative: true, attestedIndependentChannels: true }, config);
        const result = issuance.parse(response.data);
        if (response.status === 201 && result.token && result.code) {
          setCredentials({ token: result.token, code: result.code, expiresAt: result.expiresAt });
          setCopied({ link: false, code: false });
        } else if (response.status === 200 && !result.token && !result.code) {
          setNote('Đã có lời mời từ yêu cầu này. Nếu chưa nhận được liên kết hoặc mã xác nhận, hãy kiểm tra danh sách và thu hồi lời mời trước khi cấp lại.');
        } else throw new Error('Phản hồi cấp lời mời chưa đầy đủ.');
        setCreating(false);
      } else {
        const response = await apiClient.post(`${resource}/${intent.id}/commands`, { action: 'REVOKE', reason: intent.reason }, config);
        const result = invitationSchema.parse(response.data);
        if (result.id !== intent.id || result.status !== 'REVOKED') throw new Error('Chưa xác nhận được kết quả thu hồi.');
        setRevoking(undefined);
        setReason('');
        setNote('Đã thu hồi lời mời.');
      }
      setRetry(undefined);
      void cache.invalidateQueries({ queryKey: key });
    } catch (failure) {
      if (controller.signal.aborted) return;
      const problem = formatApiError(failure);
      const unknown = problem.status === 0 || problem.status >= 500 || problem.code === 'IDEMPOTENCY_IN_PROGRESS';
      setRetry(unknown ? intent : undefined);
      setError(typeof (failure as { status?: unknown })?.status === 'number' ? problem.message : 'Chưa xác định được kết quả trả về từ máy chủ.');
      if (problem.status === 412) {
        setCreating(false);
        setRevoking(undefined);
        void cache.invalidateQueries({ queryKey: ['contract-detail', contract.id] });
        void cache.invalidateQueries({ queryKey: key });
      }
    } finally {
      if (current.current === controller) current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || !canIssue || !revision.data || credentials) return;
    const selected = new FormData(event.currentTarget);
    if (selected.get('representative') !== 'on' || selected.get('channels') !== 'on') return;
    void send({ kind: 'create', key: crypto.randomUUID(), version: contract.version });
  }

  async function copy(kind: 'link' | 'code') {
    if (!credentials) return;
    try {
      const link = new URL('/signing-portal', window.location.origin);
      link.hash = new URLSearchParams({ token: credentials.token }).toString();
      await navigator.clipboard.writeText(kind === 'link' ? link.href : credentials.code);
      setCopied(value => ({ ...value, [kind]: true }));
      setError('');
    } catch {
      setError('Không chép được. Kiểm tra quyền dùng bảng nhớ tạm của trình duyệt và thử lại.');
    }
  }

  if (!canList) return null;
  return <section className="space-y-3 rounded-xl border border-slate-800 p-4" aria-labelledby="signing-invitations-title">
    <h3 id="signing-invitations-title" className="font-semibold text-white">Lời mời ký cho doanh nghiệp</h3>
    {list.isLoading && <p role="status" className="text-sm text-slate-400">Đang tải lời mời…</p>}
    {list.isError && <p role="alert" className="text-sm text-rose-300">{formatApiError(list.error).status === 404 ? 'Cổng ký chưa được bật cho hợp đồng này.' : formatApiError(list.error).message}</p>}
    {list.data?.length === 0 && <p className="text-sm text-slate-400">Chưa có lời mời ký.</p>}
    {!!list.data?.length && <ul className="divide-y divide-slate-800">
      {list.data.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div className="space-y-1 text-sm"><p><strong>{item.recipientName}</strong> · {labels[item.status]}</p><p className="text-xs text-slate-400">Hết hạn {formatTime(item.expiresAt)} (giờ Việt Nam)</p></div>
        {isMaker && !credentials && (item.status === 'ISSUED' || item.status === 'REDEEMED') && <Button type="button" variant="outline" size="sm" disabled={blocked} onClick={() => { setCreating(false); setReason(''); setError(''); setRevoking(item); }}>Thu hồi</Button>}
      </li>)}
    </ul>}
    {note && <p role="status" className="text-sm text-emerald-300">{note}</p>}
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    {!secure && isMaker && <p className="text-sm text-slate-400">Mở ứng dụng qua HTTPS để cấp và chép lời mời.</p>}
    {canIssue && list.isSuccess && !creating && !revoking && !credentials && <Button type="button" size="sm" onClick={() => { setError(''); setNote(''); setCreating(true); }}>Cấp lời mời ký</Button>}
    {creating && <form onSubmit={issue} className="space-y-3 rounded-lg border border-slate-700 p-3 text-sm">
      {revision.isPending && <p role="status">Đang kiểm tra đại diện trong hồ sơ đã duyệt…</p>}
      {revision.isError && <p role="alert" className="text-rose-300">{formatApiError(revision.error).message}</p>}
      {revision.data && <p>Đại diện đã duyệt <strong>{revision.data.representation.personName}</strong></p>}
      <label className="flex gap-2"><input type="checkbox" name="representative" required disabled={blocked} />Đã xác nhận đúng đại diện và thẩm quyền trong hồ sơ hiện hành.</label>
      <label className="flex gap-2"><input type="checkbox" name="channels" required disabled={blocked} />Đã xác minh hai kênh giao độc lập của người nhận.</label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" isLoading={busy} disabled={!!retry || !revision.data || !canIssue}>Xác nhận cấp lời mời</Button>
        <Button type="button" size="sm" variant="outline" disabled={blocked} onClick={() => setCreating(false)}>Quay lại</Button>
      </div>
    </form>}
    {revoking && <form className="space-y-3 rounded-lg border border-slate-700 p-3 text-sm" onSubmit={event => {
      event.preventDefault();
      if (!blocked && reason.trim()) void send({ kind: 'revoke', key: crypto.randomUUID(), id: revoking.id, version: revoking.version, reason: reason.trim() });
    }}>
      <p>Thu hồi lời mời của <strong>{revoking.recipientName}</strong> sẽ chặn phiên ký hiện tại.</p>
      <label className="block">Lý do thu hồi<textarea required maxLength={1000} disabled={blocked} value={reason} onChange={event => setReason(event.target.value)} className="mt-1 w-full rounded border border-slate-700 bg-slate-950 p-2" /></label>
      <div className="flex gap-2">
        <Button type="submit" variant="danger" size="sm" isLoading={busy} disabled={!!retry || !reason.trim()}>Xác nhận thu hồi</Button>
        <Button type="button" size="sm" variant="outline" disabled={blocked} onClick={() => setRevoking(undefined)}>Quay lại</Button>
      </div>
    </form>}
    {!!retry && <div className="space-y-2 text-sm" role="status"><p>Chưa rõ kết quả. Lần gửi lại sẽ giữ nguyên mã yêu cầu.</p><Button type="button" size="sm" isLoading={busy} onClick={() => void send(retry)}>Gửi lại cùng yêu cầu</Button></div>}
    {credentials && <div className="space-y-3 rounded-lg border border-indigo-700 p-3 text-sm">
      <p>Lời mời có hiệu lực tới {formatTime(credentials.expiresAt)}. Gửi liên kết và mã qua hai kênh độc lập. Mỗi mục chỉ được cấp trong phản hồi này.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void copy('link')}>{copied.link ? 'Đã chép liên kết · chép lại' : 'Chép liên kết mời'}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => void copy('code')}>{copied.code ? 'Đã chép mã · chép lại' : 'Chép mã xác nhận'}</Button>
      </div>
      <Button type="button" size="sm" disabled={!copied.link || !copied.code} onClick={() => { setCredentials(undefined); setError(''); }}>Đã chuyển qua hai kênh</Button>
    </div>}
  </section>;
}
