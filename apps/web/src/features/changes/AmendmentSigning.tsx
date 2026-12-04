import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { approvalApi } from '@/lib/governanceApi';
import { collectChecks, type Assessment, type Code } from '@/features/approvals/assessment';
import { MandatoryFields } from '@/features/approvals/MandatoryFields';
import type { BlockedAction, Representation, StoredFile } from '@/types/business';
import type { Change } from './changeTypes';
import { ApiProblem, FileChoices, FileReference, PageActions, Reason } from './OperationFields';
import {
  canUseFile,
  formIds,
  formText,
  inputClass,
  panelClass,
  toVietnamInstant,
  useOperationDetail,
  useOperationList,
  useWriteOperation,
} from './contractOperations';
import { WriteFeedback } from './WriteFeedback';

type SubmittedRepresentation = Representation & { sourceFileId: string };
interface Packet {
  id: string;
  version: number;
  targetId: string;
  targetKind: 'CONTRACT' | 'CHANGE';
  allowedActions: string[];
  blockedActions: BlockedAction[];
  artifactId: string;
  artifactHash: string;
  signedCopyIds: string[];
  bankSignedAt: string;
  beneficiarySignedAt: string;
  signingMethod: 'PAPER_SCAN' | 'EXTERNALLY_SIGNED';
  authority: { bank: SubmittedRepresentation; beneficiary: SubmittedRepresentation };
  verificationStatus: 'PENDING' | 'VERIFIED' | 'RETURNED';
  verificationReason: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
}

const statusText = { PENDING: 'Chờ xác minh', VERIFIED: 'Đã xác minh', RETURNED: 'Cần bổ sung' };
const localDisplay = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'medium',
});

function PacketCreate({
  change,
  files,
  beneficiary,
  refresh,
}: {
  change: Change;
  files: StoredFile[];
  beneficiary: SubmittedRepresentation;
  refresh: () => Promise<unknown>;
}) {
  const [error, setError] = useState('');
  const write = useWriteOperation('signing-packets', async () => {
    await refresh();
  });
  const copies = files.filter(
    (file) =>
      file.purpose === 'SIGNING_COPY' && file.origin === 'UPLOADED' && file.id !== change.artifactId
  );
  const authorityFiles = files.filter(
    (file) => file.purpose === 'REPRESENTATION_BASIS' && file.origin === 'UPLOADED' && canUseFile(file)
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const get = (field: string) => formText(data, field);
    const signedCopyIds = formIds(data, 'copies');
    const sourceFileId = get('bankSource');
    if (
      !change.artifactHash ||
      !change.artifactId ||
      !signedCopyIds.length ||
      signedCopyIds.length > 20 ||
      signedCopyIds.some((id) => !copies.some((file) => file.id === id && canUseFile(file)))
    ) {
      return setError('Cần PDF đã duyệt và từ 1 đến 20 bản ký tải lên đã quét sạch.');
    }
    if (
      !authorityFiles.some((file) => file.id === sourceFileId) ||
      !get('personName') ||
      !get('title') ||
      !get('scopeText') ||
      !get('issuerReference') ||
      !get('validFrom') ||
      (get('validTo') && get('validTo') <= get('validFrom'))
    ) {
      return setError(
        'Nhập đủ thông tin và khoảng hiệu lực của người ký ngân hàng. Chọn tài liệu thẩm quyền phù hợp.'
      );
    }
    if (!data.has('reviewed')) return setError('Xác nhận đã kiểm tra PDF, người ký và thời điểm ký.');
    try {
      const bank = {
        basisType: get('basisType'),
        personName: get('personName'),
        title: get('title'),
        scopeText: get('scopeText'),
        issuerReference: get('issuerReference'),
        validFrom: get('validFrom'),
        validTo: get('validTo') || null,
        knownRevocationAt: get('revokedAt') ? toVietnamInstant(get('revokedAt')) : null,
        checkedAt: null,
        checkEvidenceFileId: null,
        sourceFileId,
      };
      setError('');
      void write.write('signing-packets', {
        targetKind: 'CHANGE',
        targetId: change.id,
        artifactId: change.artifactId,
        artifactHash: change.artifactHash,
        signedCopyIds,
        signingMethod: get('signingMethod'),
        authority: { bank, beneficiary },
        bankSignedAt: toVietnamInstant(get('bankSignedAt')),
        beneficiarySignedAt: toVietnamInstant(get('beneficiarySignedAt')),
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Mốc giờ ký không hợp lệ.');
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-300 p-3 dark:border-slate-800">
      <h3 className="font-semibold">Lập hồ sơ ký phụ lục</h3>
      <p>
        Người đại diện doanh nghiệp theo bản chốt {beneficiary.personName} · {beneficiary.title}
      </p>
      <p className="break-all text-sm">SHA-256 PDF đã duyệt {change.artifactHash}</p>
      <form onSubmit={submit}>
        <fieldset disabled={write.busy || write.stale || write.uncertain} className="space-y-3">
          <FileChoices files={copies} name="copies" />
          <label className="block">
            Phương thức ký
            <select name="signingMethod" required className={inputClass} defaultValue="">
              <option value="">Chọn phương thức</option>
              <option value="PAPER_SCAN">Bản ký giấy đã quét</option>
              <option value="EXTERNALLY_SIGNED">Bản ký điện tử bên ngoài</option>
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              Ngân hàng ký, giờ Việt Nam
              <input name="bankSignedAt" type="datetime-local" required className={inputClass} />
            </label>
            <label>
              Doanh nghiệp ký, giờ Việt Nam
              <input name="beneficiarySignedAt" type="datetime-local" required className={inputClass} />
            </label>
            <label>
              Người ký ngân hàng
              <input name="personName" maxLength={120} required className={inputClass} />
            </label>
            <label>
              Chức danh
              <input name="title" maxLength={120} required className={inputClass} />
            </label>
            <label>
              Cơ sở đại diện
              <select name="basisType" className={inputClass}>
                <option value="POWER_OF_ATTORNEY">Ủy quyền</option>
                <option value="LEGAL_REPRESENTATIVE">Đại diện pháp luật</option>
              </select>
            </label>
            <label>
              Mã văn bản ban hành
              <input name="issuerReference" maxLength={200} required className={inputClass} />
            </label>
            <label>
              Ngày bắt đầu thẩm quyền
              <input name="validFrom" required type="date" className={inputClass} />
            </label>
            <label>
              Ngày kết thúc thẩm quyền
              <input name="validTo" type="date" className={inputClass} />
            </label>
            <label>
              Thu hồi đã biết, giờ Việt Nam
              <input name="revokedAt" type="datetime-local" className={inputClass} />
            </label>
            <label>
              Căn cứ thẩm quyền ngân hàng
              <select name="bankSource" required defaultValue="" className={inputClass}>
                <option value="">Chọn tài liệu đã quét sạch</option>
                {authorityFiles.map((file) => (
                  <option key={file.id} value={file.id}>
                    {file.filename}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            Phạm vi được ký
            <textarea name="scopeText" required maxLength={1000} className={inputClass} />
          </label>
          <label className="flex gap-2">
            <input type="checkbox" required name="reviewed" />
            Tôi đã đối chiếu đúng PDF đã duyệt và thông tin ký của hai bên
          </label>
          <Button type="submit">Nộp hồ sơ ký phụ lục</Button>
        </fieldset>
      </form>
      <WriteFeedback write={write} validation={error} refresh={refresh} />
    </div>
  );
}

function PacketReview({
  selected,
  change,
  files,
  codes,
  refresh,
}: {
  selected: string;
  change: Change;
  files: StoredFile[];
  codes?: Code[];
  refresh: () => Promise<unknown>;
}) {
  const detail = useOperationDetail<Packet>('signing-packets', selected);
  const packet = detail.data;
  const [action, setAction] = useState<'RETURN_SIGNING' | 'VERIFY_SIGNING' | ''>('');
  const [reviewedVersion, setReviewedVersion] = useState<number>();
  const [conditions, setConditions] = useState<Assessment>({});
  const [error, setError] = useState('');
  const write = useWriteOperation('signing-packets', async () => {
    setAction('');
    await refresh();
  });
  const sources = files.filter(canUseFile).map((file) => ({ fileId: file.id, purpose: file.filename }));
  if (detail.isError) return <ApiProblem error={detail.error} />;
  if (!packet) return <p role="status">Đang tải hồ sơ ký…</p>;
  if (packet.targetKind !== 'CHANGE' || packet.targetId !== change.id)
    return <p role="alert">Hồ sơ ký không thuộc thay đổi này.</p>;
  const actions = packet.allowedActions.filter(
    (value) => value === 'RETURN_SIGNING' || (value === 'VERIFY_SIGNING' && codes)
  );
  const currentAction = action && actions.includes(action) ? action : '';
  const mayVerify = currentAction === 'VERIFY_SIGNING';

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!packet || !currentAction || reviewedVersion !== packet.version) return;
    const fields = new FormData(event.currentTarget);
    const reason = formText(fields, 'reason');
    if (!reason) return setError('Nhập lý do để ghi nhận quyết định.');
    const endpoint = 'signing-packets/' + packet.id + '/commands';
    if (!mayVerify) {
      setError('');
      void write.write(endpoint, { action: currentAction, reason }, 'post', packet.version);
      return;
    }
    if (!codes) return;
    const mandatoryChecks = collectChecks(conditions, codes, sources);
    const authorityIds = new Set(
      Object.values(packet.authority).flatMap((side) =>
        [side.sourceFileId, side.checkEvidenceFileId].filter(Boolean)
      )
    );
    const authorityCheck = mandatoryChecks?.find((item) => item.code === 'AUTHORITY_CURRENT');
    if (
      !mandatoryChecks ||
      mandatoryChecks.some((item) => item.result !== 'PASS' || !item.evidenceFileIds.length) ||
      [...authorityIds].some((id) => !id || !authorityCheck?.evidenceFileIds.includes(id))
    ) {
      return setError(
        'Mọi điều kiện phải được xác nhận Đạt và dẫn chứng từ. Điều kiện thẩm quyền phải chứa căn cứ của cả hai bên.'
      );
    }
    const checkedAt = new Date().toISOString();
    const checks = packet.signedCopyIds.map((fileId) => ({
      fileId,
      result: 'PASS',
      checkedAt,
      reason: formText(fields, 'finding-' + fileId),
      basis: formText(fields, 'basis-' + fileId),
    }));
    if (
      !checks.length ||
      checks.some((item) => !item.reason || !item.basis || !fields.has('check-' + item.fileId))
    ) {
      return setError('Đối chiếu và ghi kết quả có căn cứ cho từng bản ký.');
    }
    setError('');
    void write.write(
      endpoint,
      { action: currentAction, reason, checks, mandatoryChecks },
      'post',
      packet.version
    );
  }

  return (
    <section className="space-y-3 rounded-lg border border-slate-300 p-3 dark:border-slate-800">
      <h3 className="font-semibold">Hồ sơ ký · {statusText[packet.verificationStatus]}</h3>
      {packet.verificationReason && <p>{packet.verificationReason}</p>}
      <p>
        {packet.authority.bank.personName} · Ngân hàng ·{' '}
        {localDisplay.format(new Date(packet.bankSignedAt))}
      </p>
      <p>
        {packet.authority.beneficiary.personName} · Doanh nghiệp ·{' '}
        {localDisplay.format(new Date(packet.beneficiarySignedAt))}
      </p>
      {packet.verifiedAt && (
        <p className="break-all">
          Xác minh {localDisplay.format(new Date(packet.verifiedAt))} · {packet.verifiedBy}
        </p>
      )}
      <FileReference id={packet.artifactId} label="PDF được duyệt" />
      <p className="break-all text-sm">SHA-256 {packet.artifactHash}</p>
      <FileReference id={packet.authority.bank.sourceFileId} label="Căn cứ đại diện ngân hàng" />
      <FileReference
        id={packet.authority.beneficiary.sourceFileId}
        label="Căn cứ đại diện doanh nghiệp"
      />
      {packet.signedCopyIds.map((fileId) => (
        <FileReference key={fileId} id={fileId} label="Bản đã ký" />
      ))}
      {packet.blockedActions.map((blocked) => (
        <p key={blocked.action} className="text-amber-700 dark:text-amber-300">
          {blocked.reason}
        </p>
      ))}
      {!!actions.length && (
        <form onSubmit={save}>
          <fieldset disabled={write.busy || write.stale || write.uncertain} className="space-y-3">
            <label className="block">
              Quyết định
              <select
                className={inputClass}
                value={currentAction}
                onChange={(event) => {
                  setAction(event.target.value as typeof action);
                  setReviewedVersion(packet.version);
                  setError('');
                  write.reset();
                }}
              >
                <option value="">Chọn thao tác</option>
                {actions.map((value) => (
                  <option key={value} value={value}>
                    {value === 'RETURN_SIGNING' ? 'Trả để bổ sung' : 'Xác minh ký'}
                  </option>
                ))}
              </select>
            </label>
            {currentAction && (
              <div className="space-y-3" key={currentAction}>
                {mayVerify && codes && (
                  <>
                    {packet.signedCopyIds.map((fileId) => (
                      <fieldset
                        key={fileId}
                        className="space-y-2 rounded border border-slate-300 p-2 dark:border-slate-800"
                      >
                        <legend className="break-all">
                          {files.find((file) => file.id === fileId)?.filename ?? fileId}
                        </legend>
                        <label className="block">
                          Căn cứ đối chiếu
                          <input
                            name={'basis-' + fileId}
                            required
                            maxLength={500}
                            className={inputClass}
                          />
                        </label>
                        <label className="block">
                          Kết quả đối chiếu
                          <textarea
                            name={'finding-' + fileId}
                            required
                            maxLength={1000}
                            className={inputClass}
                          />
                        </label>
                        <label className="flex gap-2">
                          <input type="checkbox" name={'check-' + fileId} required />
                          Tôi đã đối chiếu và xác nhận bản ký đạt yêu cầu
                        </label>
                      </fieldset>
                    ))}
                    <div className="rounded bg-slate-900 p-3">
                      <MandatoryFields
                        value={conditions}
                        onChange={setConditions}
                        sources={sources}
                        required={codes}
                      />
                    </div>
                  </>
                )}
                <Reason />
                {reviewedVersion !== packet.version ? (
                  <p role="alert">Hồ sơ ký đã đổi. Chọn lại thao tác để rà soát phiên bản mới.</p>
                ) : (
                  <Button type="submit">{mayVerify ? 'Gửi xác minh độc lập' : 'Trả hồ sơ ký'}</Button>
                )}
              </div>
            )}
          </fieldset>
        </form>
      )}
      <WriteFeedback
        write={write}
        validation={error}
        refresh={async () => {
          await detail.refetch();
          await refresh();
        }}
      />
    </section>
  );
}

export function AmendmentSigning({
  change,
  files,
  onUpdated,
}: {
  change: Change;
  files: StoredFile[];
  onUpdated: () => Promise<unknown>;
}) {
  const [selected, setSelected] = useState('');
  const [cursor, setCursor] = useState('');
  const packets = useOperationList<Packet>('signing-packets', {
    targetKind: 'CHANGE',
    targetId: change.id,
    cursor,
  });
  const round = useQuery({
    queryKey: ['change-signing-round', change.roundId],
    enabled: !!change.roundId,
    retry: false,
    queryFn: () => approvalApi.getRound(change.roundId!),
  });
  const maySign = change.allowedActions.includes('SIGN');
  const current = useOperationDetail<Packet>('signing-packets', change.signingPacketId ?? '');
  const canCreate =
    maySign &&
    (!change.signingPacketId ||
      (current.data?.targetId === change.id && current.data.verificationStatus === 'RETURNED'));
  const snapshot = useQuery({
    queryKey: ['change-signing-snapshot', change.roundId],
    enabled: canCreate && !!change.roundId,
    retry: false,
    queryFn: () => approvalApi.getRoundSnapshot(change.roundId!),
  });
  const revision =
    snapshot.data?.targetKind === 'CHANGE' &&
    snapshot.data.revision.id === round.data?.revisionId &&
    round.data?.targetKind === 'CHANGE' &&
    round.data.targetId === change.id
      ? snapshot.data.revision
      : undefined;
  const codes: Code[] = Array.from(
    new Set<Code>([
      'AUTHORITY_CURRENT',
      'SERVICE_READINESS',
      ...(round.data?.mandatoryChecks.map((check) => check.code) ?? []),
    ])
  );
  async function refresh() {
    await Promise.all([onUpdated(), packets.refetch()]);
  }
  return (
    <section className={panelClass}>
      <h2 className="text-lg font-semibold">Ký phụ lục và xác minh</h2>
      {packets.isPending && <p role="status">Đang tải hồ sơ ký…</p>}
      {packets.isError && <ApiProblem error={packets.error} />}
      {current.isError && <ApiProblem error={current.error} />}
      {packets.data?.items.length === 0 && <p>Chưa có hồ sơ ký.</p>}
      {!!packets.data?.items.length && (
        <ul className="space-y-2">
          {packets.data.items.map((packet) => (
            <li key={packet.id}>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelected(packet.id)}
                className="max-w-full break-all"
              >
                {statusText[packet.verificationStatus]} · {packet.id}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PageActions
        cursor={cursor}
        nextCursor={packets.data?.nextCursor}
        setCursor={setCursor}
        busy={packets.isFetching}
      />
      {selected && (
        <PacketReview
          key={selected}
          selected={selected}
          files={files}
          change={change}
          codes={round.isSuccess ? codes : undefined}
          refresh={refresh}
        />
      )}
      {round.isError && <ApiProblem error={round.error} />}
      {canCreate &&
        (revision ? (
          <PacketCreate
            change={change}
            files={files}
            beneficiary={revision.representation}
            refresh={refresh}
          />
        ) : snapshot.isError ? (
          <ApiProblem error={snapshot.error} />
        ) : round.isError ? (
          <ApiProblem error={round.error} />
        ) : (
          <p role="status">Đang kiểm tra người đại diện theo bản chốt…</p>
        ))}
    </section>
  );
}
