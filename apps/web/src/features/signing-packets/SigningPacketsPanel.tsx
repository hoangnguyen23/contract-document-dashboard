import { PacketDecision } from './PacketDecision';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';
import type { Contract, PageResponse, Representation } from '@/types/business';
import { useApprovedRevision, useCleanContractFiles } from './contractEvidence';
import { useStaffInvitations } from '@/features/signing-portal/staffInvitations';

type Authority = Representation & { sourceFileId: string };
type PacketInput = {
  targetKind: 'CONTRACT'; targetId: string; artifactId: string; artifactHash: string;
  signedCopyIds: string[]; signingMethod: 'PAPER_SCAN' | 'EXTERNALLY_SIGNED';
  authority: { bank: Authority; beneficiary: Authority }; bankSignedAt: string; beneficiarySignedAt: string;
};
type Packet = { id: string; verificationStatus: 'PENDING' | 'VERIFIED' | 'RETURNED'; verificationReason: string | null; createdAt: string };
type Intent = { key: string; body: PacketInput };
const inputStyle = 'block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white';
const buttonStyle = 'rounded-lg border border-indigo-500 px-3 py-2 text-white disabled:opacity-50';

function timestamp(value: string) {
  return new Date(`${value}+07:00`).toISOString();
}

function SigningPacketEditor({ contract, onCloseGuard }: { contract: Contract; onCloseGuard: (dirty: boolean) => void }) {
  const cache = useQueryClient();
  const [intent, setIntent] = useState<Intent>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [selectedCopies, setSelectedCopies] = useState<string[]>([]);
  useEffect(() => {
    onCloseGuard(!!intent);
    return () => onCloseGuard(false);
  }, [intent, onCloseGuard]);
  const docs = useCleanContractFiles(contract.id);
  const revision = useApprovedRevision(contract);
  const portal = useStaffInvitations(contract.id);
  const copies = docs.data?.filter(file => file.purpose === 'SIGNING_COPY' && file.origin === 'UPLOADED') ?? [];
  const authorityFiles = docs.data?.filter(file => file.purpose === 'REPRESENTATION_BASIS' && file.origin === 'UPLOADED') ?? [];
  const receipts = portal.list.isError ? [] : (portal.list.data ?? []);
  const selectedPortal = receipts.filter(receipt => receipt.evidenceFileId && selectedCopies.includes(receipt.evidenceFileId));
  const receivedAt = selectedPortal[0]?.signedAt ?? undefined;

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (intent || !revision.data || !contract.approvedArtifactId || !contract.approvedArtifactHash) return;
    setError('');
    setMessage('');
    try {
      const fields = new FormData(event.currentTarget);
      const read = (key: string) => String(fields.get(key) ?? '').trim();
      const signedCopyIds = fields.getAll('copies').map(String);
      if (!signedCopyIds.length || signedCopyIds.length > 20 || !signedCopyIds.every(id => copies.some(copy => copy.id === id))) {
        throw new Error('Chọn từ 1 đến 20 bản ký đã quét sạch của hợp đồng này.');
      }
      const sourceFileId = read('sourceFileId');
      if (!authorityFiles.some(file => file.id === sourceFileId)) throw new Error('Chọn tài liệu thẩm quyền đã quét sạch.');
      const bank: Authority = {
        basisType: read('basisType') === 'LEGAL_REPRESENTATIVE' ? 'LEGAL_REPRESENTATIVE' : 'POWER_OF_ATTORNEY',
        personName: read('personName'), title: read('title'), scopeText: read('scopeText'), validFrom: read('validFrom'),
        validTo: read('validTo') || null, sourceFileId, issuerReference: read('issuerReference'),
        checkedAt: null, checkEvidenceFileId: null, knownRevocationAt: read('revocation') ? timestamp(read('revocation')) : null,
      };
      if (![bank.personName, bank.title, bank.scopeText, bank.issuerReference].every(Boolean)) throw new Error('Điền đủ thông tin thẩm quyền phía ngân hàng.');
      const bankSignedAt = timestamp(read('bankSignedAt'));
      if (selectedPortal.length > 1) throw new Error('Chỉ chọn một bản ký của doanh nghiệp từ cổng.');
      const beneficiarySignedAt = receivedAt ?? timestamp(read('beneficiarySignedAt'));
      setIntent({ key: crypto.randomUUID(), body: {
        targetKind: 'CONTRACT', targetId: contract.id, artifactId: contract.approvedArtifactId, artifactHash: contract.approvedArtifactHash,
        signedCopyIds, authority: { bank, beneficiary: revision.data.representation },
        signingMethod: !receivedAt && read('signingMethod') === 'PAPER_SCAN' ? 'PAPER_SCAN' : 'EXTERNALLY_SIGNED', bankSignedAt, beneficiarySignedAt,
      } });
    } catch (failure) { setError(formatApiError(failure).message); }
  }

  async function submit() {
    if (!intent || busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await apiClient.post<Packet>('/api/v1/signing-packets', intent.body, { headers: { 'Idempotency-Key': intent.key } });
      setMessage(`Đã nộp hồ sơ ký ${data.id}. Trạng thái ${data.verificationStatus}.`);
      setUncertain(false);
      setIntent(undefined);
      await cache.invalidateQueries({ queryKey: ['contract-signing-packets', contract.id] });
      await cache.invalidateQueries({ queryKey: ['contracts-list'] });
      await cache.invalidateQueries({ queryKey: ['contract-detail', contract.id] });
    } catch (failure) {
      const problem = formatApiError(failure);
      setError(problem.message);
      setUncertain(problem.status >= 500 || problem.status === 0 || problem.code === 'IDEMPOTENCY_IN_PROGRESS');
    } finally { setBusy(false); }
  }

  return <div className="space-y-3">
    <h4 className="font-semibold">Lập hồ sơ ký</h4>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {(docs.isError || revision.isError) && <p role="alert" className="text-rose-300">{formatApiError(docs.error ?? revision.error).message}</p>}
    <button type="button" className={buttonStyle} disabled={docs.isFetching || portal.list.isFetching || busy || !!intent} onClick={() => { void docs.refetch(); if (portal.secure && portal.canList) void portal.list.refetch(); }}>Cập nhật kết quả quét tài liệu</button>
    <Link to={`/documents?${new URLSearchParams({ contract: contract.id })}`} target="_blank" rel="noopener noreferrer" className="ml-3 text-indigo-300 underline">Tải thêm bằng chứng cho hợp đồng</Link>
    {!docs.isFetching && !docs.isError && !copies.length && <p>Cần tải ít nhất một bản ký và đợi quét sạch.</p>}
    {revision.data && <p>Người đại diện doanh nghiệp theo hồ sơ đã duyệt: {revision.data.representation.personName} · {revision.data.representation.title}</p>}
    <form onSubmit={review}>
      <fieldset className="space-y-3" disabled={busy || !!intent}>
        <legend className="mb-2 font-semibold">Bản ký và thẩm quyền</legend>
        {copies.map(file => <label key={file.id} className="flex gap-2">
          <input type="checkbox" name="copies" value={file.id} checked={selectedCopies.includes(file.id)} onChange={event => setSelectedCopies(current => event.target.checked ? [...current, file.id] : current.filter(id => id !== file.id))} />
          {file.filename}{receipts.some(receipt => receipt.evidenceFileId === file.id) && ' · Nhận từ cổng ký'}
        </label>)}
        <label className="block">Phương thức{receivedAt ? <input className={inputStyle} readOnly value="Bản ký điện tử từ cổng doanh nghiệp" /> : <select className={inputStyle} name="signingMethod"><option value="EXTERNALLY_SIGNED">Bản ký được cung cấp dưới dạng điện tử</option><option value="PAPER_SCAN">Bản ký giấy đã quét</option></select>}</label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Ngân hàng ký, giờ Việt Nam<input required className={inputStyle} name="bankSignedAt" type="datetime-local" /></label>
          <label>Doanh nghiệp ký, giờ Việt Nam{receivedAt ? <input className={inputStyle} readOnly value={new Date(receivedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} /> : <input required className={inputStyle} name="beneficiarySignedAt" type="datetime-local" />}</label>
          <label>Cơ sở đại diện ngân hàng<select className={inputStyle} name="basisType"><option value="POWER_OF_ATTORNEY">Ủy quyền</option><option value="LEGAL_REPRESENTATIVE">Đại diện pháp luật</option></select></label>
          <label>Người ký phía ngân hàng<input required className={inputStyle} name="personName" maxLength={120} /></label>
          <label>Chức danh<input required className={inputStyle} name="title" maxLength={120} /></label>
          <label>Mã văn bản ban hành<input required className={inputStyle} name="issuerReference" maxLength={200} /></label>
          <label>Hiệu lực từ ngày<input required className={inputStyle} name="validFrom" type="date" /></label>
          <label>Hiệu lực đến trước ngày<input className={inputStyle} name="validTo" type="date" /></label>
          <label>Thời điểm thu hồi đã biết, giờ Việt Nam<input className={inputStyle} name="revocation" type="datetime-local" /></label>
          <label>Tài liệu thẩm quyền ngân hàng<select required className={inputStyle} name="sourceFileId" defaultValue=""><option value="">Chọn tài liệu đã quét sạch</option>{authorityFiles.map(file => <option key={file.id} value={file.id}>{file.filename}</option>)}</select></label>
        </div>
        <label className="block">Phạm vi được ký<textarea required className={inputStyle} name="scopeText" maxLength={1000} /></label>
        <button type="submit" className={buttonStyle} disabled={!revision.data || !copies.length || !authorityFiles.length || portal.list.isLoading}>Rà soát hồ sơ ký</button>
      </fieldset>
    </form>
    {intent && <div className="space-y-2 rounded-lg border border-slate-700 p-3">
      <p>Hồ sơ ký gồm {intent.body.signedCopyIds.length} bản ký và thông tin hai bên. Sau khi nộp, hồ sơ chờ kiểm soát viên xác minh.</p>
      <p className="break-all text-xs text-slate-300">SHA-256 PDF đã duyệt {intent.body.artifactHash}</p>
      {uncertain && <p role="status">Chưa xác định kết quả. Lần gửi lại dùng cùng mã yêu cầu để tránh nộp trùng.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonStyle} disabled={busy} onClick={() => void submit()}>{busy ? 'Đang nộp…' : uncertain ? 'Gửi lại cùng yêu cầu' : 'Xác nhận nộp hồ sơ ký'}</button>
        <button type="button" className={buttonStyle} disabled={busy || uncertain} onClick={() => setIntent(undefined)}>Quay lại chỉnh sửa</button>
      </div>
    </div>}
  </div>;
}

export function SigningPacketsPanel({ contract, onCloseGuard }: { contract: Contract; onCloseGuard: (dirty: boolean) => void }) {
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState<string>();
  const [packetDirty, setPacketDirty] = useState(false);
  const [decisionDirty, setDecisionDirty] = useState(false);
  useEffect(() => {
    onCloseGuard(packetDirty || decisionDirty);
    return () => onCloseGuard(false);
  }, [packetDirty, decisionDirty, onCloseGuard]);
  const packets = useQuery({
    queryKey: ['contract-signing-packets', contract.id],
    retry: false,
    queryFn: async ({ signal }) => (await apiClient.get<PageResponse<Packet>>('/api/v1/signing-packets', {
      params: { targetKind: 'CONTRACT', targetId: contract.id, limit: 20 }, signal,
    })).data,
  });
  const statusLabels = { PENDING: 'Chờ xác minh', VERIFIED: 'Đã xác minh', RETURNED: 'Cần bổ sung' };
  const canSign = contract.state === 'PREPARED' && contract.allowedActions.includes('SIGN') && !!contract.approvedArtifactId;
  return <section className="space-y-3 rounded-xl border border-slate-800 p-4 text-sm text-slate-200">
    <h3 className="font-semibold text-white">Hồ sơ ký</h3>
    {packets.isPending && <p role="status">Đang tải hồ sơ ký…</p>}
    {packets.isError && <p role="alert">{formatApiError(packets.error).message}</p>}
    {packets.data?.items.length === 0 && <p>Chưa có hồ sơ ký.</p>}
    {!!packets.data?.items.length && <ul className="space-y-2">{packets.data.items.map(packet => <li key={packet.id} className="break-words border-b border-slate-800 pb-2"><strong>{statusLabels[packet.verificationStatus]}</strong> · {new Date(packet.createdAt).toLocaleString('vi-VN')}<br />{packet.id}{packet.verificationReason && <p>{packet.verificationReason}</p>}{packet.verificationStatus === 'PENDING' && <button className={buttonStyle} type="button" disabled={decisionDirty && reviewing !== packet.id} onClick={() => setReviewing(packet.id)}>Mở rà soát hồ sơ ký</button>}</li>)}</ul>}
    {packets.data?.nextCursor && <p>Đang hiển thị 20 hồ sơ ký gần nhất.</p>}
    {reviewing && <PacketDecision key={reviewing} contract={contract} packetId={reviewing} onCloseGuard={setDecisionDirty} />}
    {canSign && !editing && <button type="button" className={buttonStyle} onClick={() => setEditing(true)}>Lập hồ sơ ký</button>}
    {canSign && editing && <SigningPacketEditor contract={contract} onCloseGuard={setPacketDirty} />}
  </section>;
}
