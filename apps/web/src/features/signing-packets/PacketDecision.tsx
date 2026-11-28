import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';
import { fileApi } from '@/lib/businessApi';
import type { Contract, MandatoryCheck } from '@/types/business';
import { EvidenceOptions } from './EvidenceOptions';
import { useContractEvidence } from './contractEvidence';

const SignatureComparison = lazy(() => import('@/features/signature-comparison/SignatureComparison'));

type VerificationCode = 'AUTHORITY_CURRENT' | 'SERVICE_READINESS' | 'LEGAL_CONDITION';
type AuthoritySource = { personName: string; sourceFileId: string; checkEvidenceFileId: string | null };
type PacketDetail = {
  id: string; targetId: string; targetKind: string; allowedActions: string[];
  verificationStatus: string; signedCopyIds: string[];
  authority: { bank: AuthoritySource; beneficiary: AuthoritySource };
};
type Command = { action: 'RETURN_SIGNING'; reason: string } | {
  action: 'VERIFY_SIGNING'; reason: string;
  checks: Array<{ fileId: string; result: 'PASS'; reason: string; basis: string; checkedAt: string }>;
  mandatoryChecks: MandatoryCheck[];
};
type Intent = { key: string; tag: string; body: Command };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const inputStyle = 'block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white';
const buttonStyle = 'rounded-lg border border-indigo-500 px-3 py-2 text-white disabled:opacity-50';
const labels: Record<VerificationCode, string> = { AUTHORITY_CURRENT: 'Thẩm quyền hiện tại của hai bên', SERVICE_READINESS: 'Xác nhận sẵn sàng cung cấp dịch vụ', LEGAL_CONDITION: 'Điều kiện pháp lý' };

export function PacketDecision({ contract, packetId, onCloseGuard }: { contract: Contract; packetId: string; onCloseGuard: (dirty: boolean) => void }) {
  const queryClient = useQueryClient();
  const [action, setAction] = useState<Command['action']>('RETURN_SIGNING');
  const [intent, setIntent] = useState<Intent>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [showSignatureComparison, setShowSignatureComparison] = useState(false);
  useEffect(() => {
    onCloseGuard(!!intent);
    return () => onCloseGuard(false);
  }, [intent, onCloseGuard]);
  const detail = useQuery({
    queryKey: ['signing-packet-detail', packetId], retry: false, staleTime: 0,
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<PacketDetail>(`/api/v1/signing-packets/${packetId}`, { signal });
      if (response.data.targetKind !== 'CONTRACT' || response.data.targetId !== contract.id) throw new Error('Hồ sơ ký không thuộc hợp đồng hiện tại.');
      return { packet: response.data, tag: String(response.headers.etag ?? '') };
    },
  });
  const packet = detail.data?.packet;
  const available: Command['action'][] = packet?.verificationStatus === 'PENDING' ? (['RETURN_SIGNING', 'VERIFY_SIGNING'] as const).filter(item => packet.allowedActions.includes(item)) : [];
  const currentAction = available.includes(action) ? action : available[0];
  const evidence = useContractEvidence(contract, currentAction === 'VERIFY_SIGNING');
  const codes = Array.from(new Set<VerificationCode>(['AUTHORITY_CURRENT', 'SERVICE_READINESS', ...contract.mandatoryChecks.map(check => check.code)]));
  const stale = !!intent && !uncertain && detail.data?.tag !== intent.tag;

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || intent || !packet || !currentAction || !detail.data?.tag || detail.isError) return;
    setError('');
    setNotice('');
    const fields = new FormData(event.currentTarget);
    const read = (field: string) => String(fields.get(field) ?? '').trim();
    try {
      const reason = read('reason');
      if (!reason) throw new Error('Nhập lý do quyết định.');
      if (currentAction === 'RETURN_SIGNING') {
        setIntent({ key: crypto.randomUUID(), tag: detail.data.tag, body: { action: currentAction, reason } });
        return;
      }
      const checkedAt = new Date().toISOString();
      const checks = packet.signedCopyIds.map(fileId => {
        const basis = read(`basis-${fileId}`);
        const finding = read(`finding-${fileId}`);
        if (!basis || !finding || fields.get(`pass-${fileId}`) !== 'on') throw new Error('Cần xác nhận và ghi căn cứ cho từng bản ký.');
        return { fileId, result: 'PASS' as const, basis, reason: finding, checkedAt };
      });
      if (!checks.length) throw new Error('Hồ sơ ký chưa có bản ký để đối chiếu.');
      const mandatoryChecks = codes.map(code => {
        const selected = fields.getAll(`evidence-${code}`).map(String);
        if (selected.some(id => !evidence.files.some(file => file.id === id))) throw new Error('Danh sách tài liệu đã thay đổi. Rà soát lại bằng chứng.');
        if (code === 'AUTHORITY_CURRENT') {
          for (const side of Object.values(packet.authority)) {
            if (side.sourceFileId) selected.push(side.sourceFileId);
            if (side.checkEvidenceFileId) selected.push(side.checkEvidenceFileId);
          }
        }
        const evidenceFileIds = [...new Set(selected)];
        const basis = read(`basis-${code}`);
        if (!basis || fields.get(`pass-${code}`) !== 'on' || !evidenceFileIds.length || evidenceFileIds.length > 20 || !evidenceFileIds.every(id => uuid.test(id))) {
          throw new Error(`Cần ghi căn cứ, xác nhận và chọn bằng chứng hợp lệ cho mục ${labels[code]}.`);
        }
        return { code, result: 'PASS' as const, basis, evidenceFileIds, checkedAt };
      });
      setIntent({ key: crypto.randomUUID(), tag: detail.data.tag, body: { action: currentAction, reason, checks, mandatoryChecks } });
    } catch (failure) { setError(formatApiError(failure).message); }
  }

  async function send() {
    if (!intent || busy || stale) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await apiClient.post<PacketDetail>(`/api/v1/signing-packets/${packetId}/commands`, intent.body, {
        headers: { 'Idempotency-Key': intent.key, 'If-Match': intent.tag },
      });
      setNotice(data.verificationStatus === 'VERIFIED' ? 'Đã xác minh hồ sơ ký.' : 'Đã trả hồ sơ ký để bổ sung.');
      setIntent(undefined);
      setUncertain(false);
      await Promise.all([
        detail.refetch(),
        queryClient.invalidateQueries({ queryKey: ['contract-signing-packets', contract.id] }),
        queryClient.invalidateQueries({ queryKey: ['contracts-list'] }),
        queryClient.invalidateQueries({ queryKey: ['contract-detail', contract.id] }),
      ]);
    } catch (failure) {
      const problem = formatApiError(failure);
      setError(problem.message);
      setUncertain(problem.status === 0 || problem.status >= 500 || problem.code === 'IDEMPOTENCY_IN_PROGRESS');
      if (problem.status === 412) await detail.refetch();
    } finally { setBusy(false); }
  }

  return <div className="space-y-3 border-t border-slate-700 pt-3">
    {detail.isFetching && <p role="status">Đang tải quyền và nội dung hồ sơ ký…</p>}
    {(error || detail.isError) && <p role="alert" className="text-rose-300">{error || formatApiError(detail.error).message}</p>}
    {notice && <p role="status">{notice}</p>}
    {packet && !available.length && !notice && <p>Không có quyết định khả dụng với tài khoản hiện tại.</p>}
    {packet && currentAction && <form onSubmit={prepare}>
      <fieldset className="space-y-3" disabled={busy || !!intent}>
        <label className="block">Quyết định<select value={currentAction} className={inputStyle} onChange={event => {
          setAction(event.target.value as Command['action']);
          setShowSignatureComparison(false);
        }}>{available.map(item => <option key={item} value={item}>{item === 'RETURN_SIGNING' ? 'Trả bổ sung' : 'Xác minh ký và điều kiện hiệu lực'}</option>)}</select></label>
        {currentAction === 'VERIFY_SIGNING' && <>
          <button type="button" className={buttonStyle} disabled={evidence.loading} onClick={() => void evidence.refresh()}>Cập nhật tài liệu</button>
          {evidence.error && <p role="alert">{formatApiError(evidence.error).message}</p>}
          {packet.signedCopyIds.map(fileId => {
            const file = evidence.files.find(item => item.id === fileId);
            return <fieldset className="space-y-2 rounded border border-slate-700 p-3" key={fileId}>
              <legend className="break-all">{file?.filename ?? `Bản ký ${fileId}`}</legend>
              {file && <button type="button" className={buttonStyle} onClick={() => void fileApi.download(file.id, file.filename).catch(failure => setError(formatApiError(failure).message))}>Tải bản ký</button>}
              <label className="block">Căn cứ đối chiếu<input required maxLength={500} name={`basis-${fileId}`} className={inputStyle} /></label>
              <label className="block">Kết quả rà soát<textarea required maxLength={1000} name={`finding-${fileId}`} className={inputStyle} /></label>
              <label className="flex gap-2"><input type="checkbox" required name={`pass-${fileId}`} />Tôi đã đối chiếu và xác nhận bản ký đạt yêu cầu</label>
            </fieldset>;
          })}
          {codes.map(code => <fieldset className="space-y-2 rounded border border-slate-700 p-3" key={code}>
            <legend>{labels[code]}</legend>
            {code !== 'AUTHORITY_CURRENT' && <EvidenceOptions files={evidence.files} name={`evidence-${code}`} />}
            {code === 'AUTHORITY_CURRENT' && <p>Bằng chứng lấy từ hai hồ sơ đại diện đã chốt.</p>}
            <label className="block">Căn cứ xác nhận<input required maxLength={1000} name={`basis-${code}`} className={inputStyle} /></label>
            <label className="flex gap-2"><input type="checkbox" required name={`pass-${code}`} />Tôi xác nhận điều kiện này đã đạt</label>
          </fieldset>)}
        </>}
        <label className="block">Lý do<textarea name="reason" required maxLength={1000} className={inputStyle} /></label>
        <button className={buttonStyle} type="submit" disabled={!detail.data?.tag}>Rà soát quyết định</button>
      </fieldset>
    </form>}
    {packet && currentAction === 'VERIFY_SIGNING' && !intent && !detail.isError && <div className="space-y-2">
      <button type="button" className={buttonStyle} aria-expanded={showSignatureComparison} onClick={() => setShowSignatureComparison(open => !open)}>
        {showSignatureComparison ? 'Đóng đối chiếu nét ký' : 'Đối chiếu nét ký với hồ sơ cũ'}
      </button>
      {showSignatureComparison && <Suspense fallback={<p role="status">Đang mở công cụ đối chiếu nét ký…</p>}>
        <SignatureComparison contract={contract} packet={packet} files={evidence.files} />
      </Suspense>}
    </div>}
    {intent && <div className="space-y-2">
      <p>{intent.body.action === 'RETURN_SIGNING' ? 'Trả hồ sơ ký để lập lại hoặc bổ sung.' : 'Gửi quyết định xác minh. Hệ thống sẽ kiểm tra lại mọi điều kiện trước khi lập lịch hiệu lực.'}</p>
      <p>{intent.body.reason}</p>
      {stale && <p role="alert">Phiên bản hồ sơ ký đã thay đổi. Quay lại để rà soát theo dữ liệu mới.</p>}
      {uncertain && <p role="status">Chưa xác định kết quả. Hãy gửi lại cùng yêu cầu.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonStyle} disabled={busy || stale} onClick={() => void send()}>{busy ? 'Đang gửi…' : uncertain ? 'Gửi lại cùng yêu cầu' : 'Xác nhận quyết định'}</button>
        <button type="button" className={buttonStyle} disabled={busy || uncertain} onClick={() => setIntent(undefined)}>Quay lại</button>
      </div>
    </div>}
  </div>;
}
