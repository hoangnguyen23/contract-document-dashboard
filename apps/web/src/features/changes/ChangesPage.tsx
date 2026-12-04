import { useQuery } from '@tanstack/react-query';
import { listResources } from '../branch-operations/operations';
import type { Round } from '@/types/governance';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { collectChecks, type Assessment, type Code } from '@/features/approvals/assessment';
import { MandatoryFields } from '@/features/approvals/MandatoryFields';
import type { Contract, PageResponse, StoredFile } from '@/types/business';
import { ContractHistory } from '../contracts/ContractHistory';
import { ContractSummary } from '../contracts/ContractSummary';
import {
  ApiProblem,
  ContractSelector,
  EvidenceUpload,
  FileChoices,
  FileReference,
  PageActions,
  Reason,
  RelatedLink,
  ReviewerFields,
} from './OperationFields';
import {
  canUseFile,
  formIds,
  formText,
  inputClass,
  panelClass,
  stateText,
  uuidPattern,
  purposeLabels,
  useContractSource,
  useOperationDetail,
  useOperationList,
  useSourceFiles,
  useWriteOperation,
  type UploadPurpose,
} from './contractOperations';
import { typeText, type Change, type ChangeTarget } from './changeTypes';
import { AmendmentSigning } from './AmendmentSigning';
import { WriteFeedback } from './WriteFeedback';

const draftPurposes: UploadPurpose[] = [
  'SERVICE_APPLICATION',
  'CORPORATE_ID',
  'REPRESENTATION_BASIS',
  'SERVICE_TERMS',
  'IDENTITY_IMAGE',
];
const commandText: Record<string, string> = {
  SUBMIT: 'Gửi duyệt',
  WITHDRAW: 'Rút vòng duyệt',
  CANCEL: 'Hủy đề nghị',
  COMMIT: 'Đặt lịch áp dụng',
  REBASE: 'Lấy phiên bản nguồn mới',
  REQUEST_CANCEL_SCHEDULE: 'Đề nghị hủy lịch',
  APPROVE_CANCEL_SCHEDULE: 'Duyệt hủy lịch',
  REJECT_CANCEL_SCHEDULE: 'Từ chối hủy lịch',
};
const changeStates = [
  'DRAFT',
  'IN_REVIEW',
  'RETURNED',
  'APPROVED',
  'READY',
  'SCHEDULED',
  'APPLIED',
  'REJECTED',
  'CANCELLED',
  'CONFLICTED',
];

function ChangeDraft({
  contract,
  existing,
  files = [],
  onSave,
  refresh,
}: {
  contract: Contract;
  existing?: Change;
  files?: StoredFile[];
  onSave: (id: string) => void;
  refresh: () => Promise<unknown>;
}) {
  const source = contract.currentVersion;
  const [kind, setKind] = useState<ChangeTarget['kind']>(existing?.target.kind ?? 'AMENDMENT');
  const [draftVersion] = useState(existing?.version);
  const [error, setError] = useState('');
  const write = useWriteOperation('changes', onSave);
  const fixed = source?.terms.termKind === 'FIXED';
  const tariff =
    source?.terms.clauseVersion === 'TARIFF-ACK-7D-1' &&
    source?.terms.pricingMode === 'STANDARD_TARIFF';
  const oldTarget = existing?.target;
  const sourceMismatch =
    existing &&
    (existing.baseContractVersionId !== source?.id ||
      existing.expectedScheduleVersion !== contract.scheduleVersion);
  const renewalAllowed = fixed || kind === 'RENEWAL';
  const versionChanged = !!existing && draftVersion !== existing.version;
  const canSave = !!source && contract.state === 'ACTIVE' && !sourceMismatch && !versionChanged;
  const documentOptions = files.filter(
    (file) =>
      draftPurposes.includes(file.purpose as UploadPurpose) ||
      existing?.documents.some((document) => document.fileId === file.id)
  );

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source || !canSave) return;
    const fields = new FormData(event.currentTarget);
    const feeVnd = formText(fields, 'feeVnd');
    const endExclusive = formText(fields, 'endExclusive');
    const effectiveOn =
      kind === 'RENEWAL' ? source.terms.endExclusive : formText(fields, 'effectiveOn');
    const reason = formText(fields, 'reason');
    if (!effectiveOn || !reason || (feeVnd && !/^(0|[1-9][0-9]{0,9})$/.test(feeVnd))) {
      return setError('Ngày hiệu lực, phí và lý do cần hợp lệ. Phí là số nguyên VND.');
    }
    let target: ChangeTarget;
    if (kind === 'RENEWAL') {
      if (!endExclusive || endExclusive <= effectiveOn)
        return setError('Ngày kết thúc mới phải sau ngày kết thúc hiện hành.');
      target = { kind, endExclusive, ...(feeVnd ? { feeVnd } : {}) };
    } else if (kind === 'TARIFF_NOTICE') {
      if (!feeVnd || !tariff)
        return setError('Cần mức phí mới và điều khoản biểu phí cho phép thông báo thay đổi.');
      target = { kind, feeVnd };
    } else {
      if (!feeVnd && !endExclusive) return setError('Nhập ít nhất một điều khoản thay đổi.');
      target = {
        kind,
        ...(feeVnd ? { feeVnd } : {}),
        ...(fixed && endExclusive ? { endExclusive } : {}),
      };
    }
    const documents = formIds(fields, 'documents').map((fileId) => {
      const file = documentOptions.find((item) => item.id === fileId && canUseFile(item));
      return file ? { fileId, purpose: file.purpose } : null;
    });
    if (documents.length > 20 || documents.some((item) => !item))
      return setError('Chỉ chọn tối đa 20 tệp sạch có quyền đọc đầy đủ.');
    if (
      existing?.documents.some(
        (link) => !documentOptions.some((file) => file.id === link.fileId && canUseFile(file))
      )
    ) {
      return setError('Chưa thể đối chiếu tất cả tài liệu đã gắn. Tải lại tệp trước khi sửa nháp.');
    }
    setError('');
    const body = { effectiveOn, target, reason, documents };
    if (existing) void write.write('changes/' + existing.id, body, 'put', draftVersion);
    else
      void write.write('changes', {
        ...body,
        contractId: contract.id,
        baseContractVersionId: source.id,
        expectedScheduleVersion: contract.scheduleVersion,
      });
  }

  return (
    <div className={panelClass}>
      <h2 className="text-lg font-semibold">{existing ? 'Sửa đề nghị' : 'Lập đề nghị thay đổi'}</h2>
      {sourceMismatch && (
        <p role="alert">
          Nguồn hoặc lịch hợp đồng đã đổi. Kiểm tra thông tin hiện hành và dùng thao tác lấy phiên bản
          nguồn mới.
        </p>
      )}
      {versionChanged && (
        <p role="alert">Bản nháp đã đổi phiên bản. Đóng phần sửa và mở lại để đọc nội dung mới nhất.</p>
      )}
      {!source && <p role="alert">Hợp đồng chưa có phiên bản áp dụng.</p>}
      <form onSubmit={save}>
        <fieldset
          disabled={write.busy || write.stale || !canSave || write.uncertain}
          className="space-y-3"
        >
          <label className="block">
            Loại thay đổi
            <select
              className={inputClass}
              value={kind}
              onChange={(event) => setKind(event.target.value as ChangeTarget['kind'])}
            >
              <option value="AMENDMENT">Phụ lục thỏa thuận</option>
              {renewalAllowed && <option value="RENEWAL">Gia hạn</option>}
              {(tariff || kind === 'TARIFF_NOTICE') && (
                <option value="TARIFF_NOTICE">Thông báo biểu phí</option>
              )}
            </select>
          </label>
          {kind === 'RENEWAL' ? (
            <p>Ngày hiệu lực gia hạn {source?.terms.endExclusive ?? 'Chưa xác định'}</p>
          ) : (
            <label className="block">
              Ngày dự kiến áp dụng
              <input
                required
                name="effectiveOn"
                type="date"
                defaultValue={existing?.effectiveOn}
                className={inputClass}
              />
            </label>
          )}
          <label className="block">
            Phí đề nghị (VND)
            <input
              name="feeVnd"
              inputMode="numeric"
              maxLength={10}
              pattern="0|[1-9][0-9]{0,9}"
              required={kind === 'TARIFF_NOTICE'}
              defaultValue={oldTarget?.feeVnd ?? ''}
              className={inputClass}
            />
          </label>
          {fixed && kind !== 'TARIFF_NOTICE' && (
            <label className="block">
              Ngày hết hạn mới
              <input
                name="endExclusive"
                type="date"
                required={kind === 'RENEWAL'}
                defaultValue={
                  oldTarget && 'endExclusive' in oldTarget ? (oldTarget.endExclusive ?? '') : ''
                }
                className={inputClass}
              />
            </label>
          )}
          <Reason initial={existing?.reason} />
          {existing && (
            <FileChoices
              name="documents"
              files={documentOptions}
              selected={existing.documents.map((link) => link.fileId)}
            />
          )}
          <Button type="submit">{existing ? 'Lưu thay đổi nháp' : 'Tạo bản nháp'}</Button>
        </fieldset>
      </form>
      <WriteFeedback write={write} validation={error} refresh={refresh} />
    </div>
  );
}

function ChangeCommands({
  item,
  contract,
  files,
  onSaved,
  refresh,
}: {
  item: Change;
  contract?: Contract;
  files: StoredFile[];
  onSaved: () => Promise<unknown>;
  refresh: () => Promise<unknown>;
}) {
  const [action, setAction] = useState('');
  const [reviewedVersion, setReviewedVersion] = useState<number>();
  const [assessment, setAssessment] = useState<Assessment>({});
  const [error, setError] = useState('');
  const write = useWriteOperation('changes', async () => {
    setAction('');
    setAssessment({});
    setError('');
    await onSaved();
  });
  const sources = item.documents
    .filter((link) => files.some((file) => file.id === link.fileId && canUseFile(file)))
    .map((link) => ({
      fileId: link.fileId,
      purpose: files.find((file) => file.id === link.fileId)?.filename ?? link.purpose,
    }));
  const actions = item.allowedActions.filter((item) => item in commandText);
  const activeAction = actions.includes(action) ? action : '';
  const previous = useQuery({
    queryKey: ['change-mandatory-history', item.id, item.version],
    enabled: activeAction === 'SUBMIT',
    retry: false,
    queryFn: async ({ signal }) => {
      const codes = new Set<Code>();
      let cursor: string | null = null;
      do {
        const page: PageResponse<Round> = await listResources<Round>('/rounds', {
          targetKind: 'CHANGE', targetId: item.id, limit: 100, cursor: cursor ?? undefined,
        }, signal);
        for (const round of page.items) for (const check of round.mandatoryChecks) codes.add(check.code);
        cursor = page.nextCursor;
      } while (cursor);
      return [...codes];
    },
  });
  const neededConditions = previous.data ?? [];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeAction || write.busy || reviewedVersion !== item.version) return;
    const fields = new FormData(event.currentTarget);
    let body: object;
    if (action === 'SUBMIT') {
      const l1ReviewerId = formText(fields, 'l1ReviewerId');
      const l2ReviewerId = formText(fields, 'l2ReviewerId') || null;
      if (!previous.data || previous.isError) return setError('Chưa đọc được yêu cầu từ các lần xét duyệt trước.');
      const mandatoryChecks = collectChecks(assessment, neededConditions, sources);
      if (!l1ReviewerId || l1ReviewerId === l2ReviewerId || !mandatoryChecks) {
        return setError('Chọn đúng người duyệt và đánh giá ít nhất một điều kiện có căn cứ.');
      }
      body = { action, l1ReviewerId, l2ReviewerId, mandatoryChecks };
    } else if (action === 'COMMIT') {
      body = {
        action,
        expectedBaseContractVersionId: item.baseContractVersionId,
        expectedScheduleVersion: item.expectedScheduleVersion,
      };
    } else {
      const reason = formText(fields, 'reason');
      if (!reason) return setError('Nhập lý do trước khi tiếp tục.');
      if (action === 'REBASE') {
        if (!contract?.currentVersion)
          return setError('Chưa đọc được phiên bản hợp đồng đang áp dụng.');
        body = {
          action,
          reason,
          baseContractVersionId: contract.currentVersion.id,
          expectedScheduleVersion: contract.scheduleVersion,
        };
      } else if (action === 'REQUEST_CANCEL_SCHEDULE' || action === 'APPROVE_CANCEL_SCHEDULE') {
        const evidenceFileIds = formIds(fields, 'evidence');
        if (
          !evidenceFileIds.length ||
          evidenceFileIds.length > 20 ||
          evidenceFileIds.some((id) => !files.some((file) => file.id === id && canUseFile(file)))
        ) {
          return setError('Chọn từ 1 đến 20 chứng từ sạch.');
        }
        body = { action, reason, evidenceFileIds };
      } else body = { action, reason };
    }
    setError('');
    void write.write('changes/' + item.id + '/commands', body, 'post', item.version);
  }

  if (!actions.length && !item.blockedActions.length) return null;
  return (
    <section className={panelClass}>
      <h2 className="text-lg font-semibold">Quyết định xử lý</h2>
      {item.blockedActions.map((blocker) => (
        <p key={blocker.action} className="text-sm text-amber-700 dark:text-amber-300">
          {commandText[blocker.action] ?? (blocker.action === 'SIGN' ? 'Lập hồ sơ ký' : blocker.action)}{' '}
          · {blocker.reason}
        </p>
      ))}
      {!!actions.length && (
        <form onSubmit={submit}>
          <fieldset disabled={write.busy || write.stale || write.uncertain} className="space-y-3">
            <label className="block">
              Thao tác
              <select
                className={inputClass}
                value={activeAction}
                onChange={(event) => {
                  setAction(event.target.value);
                  setReviewedVersion(item.version);
                  setError('');
                  write.reset();
                }}
              >
                <option value="">Chọn thao tác</option>
                {actions.map((item) => (
                  <option key={item} value={item}>
                    {commandText[item]}
                  </option>
                ))}
              </select>
            </label>
            {activeAction && (
              <div key={activeAction} className="space-y-3">
                {activeAction === 'SUBMIT' ? (
                  <>
                    {previous.isPending && <p role="status">Đang đọc các lần xét duyệt trước…</p>}
                    {previous.isError && <Button type="button" size="sm" variant="outline" onClick={()=>void previous.refetch()}>Tải lại lịch sử điều kiện</Button>}
                    <ReviewerFields kind="CHANGE" id={item.id} l2="optional" />
                    <p className="text-sm">
                      Chọn cấp 2 nếu chính sách yêu cầu. Máy chủ xác định tuyến duyệt từ điều khoản và
                      chứng từ đã lưu.
                    </p>
                    <div className="rounded-lg bg-slate-900 p-3">
                      <MandatoryFields
                        value={assessment}
                        onChange={setAssessment}
                        sources={sources}
                        required={neededConditions}
                      />
                    </div>
                  </>
                ) : activeAction === 'COMMIT' ? (
                  <p>
                    Đặt lịch áp dụng ngày {item.effectiveOn} theo nguồn {item.baseContractVersionId} và
                    phiên bản lịch {item.expectedScheduleVersion}.
                  </p>
                ) : (
                  <Reason />
                )}
                {activeAction === 'REBASE' && (
                  <p className="break-all">
                    Nguồn mới {contract?.currentVersion?.id ?? 'chưa tải'} · Lịch{' '}
                    {contract?.scheduleVersion ?? 'chưa tải'}. Đề nghị sẽ cần duyệt lại.
                  </p>
                )}
                {(activeAction === 'REQUEST_CANCEL_SCHEDULE' ||
                  activeAction === 'APPROVE_CANCEL_SCHEDULE') && (
                  <FileChoices files={files} name="evidence" />
                )}
                {reviewedVersion !== item.version ? (
                  <p role="alert">Hồ sơ đã đổi. Chọn lại thao tác để rà soát theo phiên bản mới.</p>
                ) : (
                  <Button type="submit">{commandText[activeAction]}</Button>
                )}
              </div>
            )}
          </fieldset>
        </form>
      )}
      <WriteFeedback write={write} validation={error} refresh={refresh} />
    </section>
  );
}

function ChangeDetail({ id, onSaved }: { id: string; onSaved: (id: string) => void }) {
  const { user } = useAuth();
  const detail = useOperationDetail<Change>('changes', id);
  const item = detail.data;
  const contract = useContractSource(item?.contractId ?? '');
  const source = item ? { kind: 'CHANGE' as const, id: item.id, branchId: item.branchId } : undefined;
  const documents = useSourceFiles(source);
  const [editing, setEditing] = useState(false);
  if (detail.isError) return <ApiProblem error={detail.error} />;
  if (!item || !source) return <p role="status">Đang tải hồ sơ thay đổi…</p>;
  const hasUploadRole = user?.roles.some(
    (role) => role === 'MAKER' || role === 'CHECKER' || role === 'DATA_OFFICER'
  );
  const canUpload = hasUploadRole && !['CANCELLED', 'REJECTED', 'APPLIED'].includes(item.state);
  const canTariff =
    item.target.kind === 'TARIFF_NOTICE' &&
    item.state === 'APPROVED' &&
    !item.noticeId &&
    user?.roles.includes('MAKER') &&
    contract.data?.assignedMakerId === user.id;
  function saved(changeId: string) {
    onSaved(changeId);
    setEditing(false);
  }
  return (
    <article className="min-w-0 space-y-4">
      <section className={panelClass}>
        <h2 className="text-lg font-semibold">
          {typeText[item.target.kind]} · {stateText[item.state] ?? item.state}
        </h2>
        <p className="break-all">
          Hồ sơ {item.id} · Phiên bản {item.version}
        </p>
        <p>{item.reason}</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt>Ngày dự kiến áp dụng</dt>
            <dd>{item.effectiveOn}</dd>
          </div>
          <div>
            <dt>Phí đề nghị</dt>
            <dd>{item.target.feeVnd ? item.target.feeVnd + ' VND' : 'Giữ theo phiên bản nguồn'}</dd>
          </div>
          {'endExclusive' in item.target && (
            <div>
              <dt>Hết hạn đề nghị</dt>
              <dd>{item.target.endExclusive ?? 'Không xác định'}</dd>
            </div>
          )}
          <div>
            <dt>Phiên bản lịch lúc lập</dt>
            <dd>{item.expectedScheduleVersion}</dd>
          </div>
          <div className="break-all">
            <dt>Phiên bản nguồn</dt>
            <dd>{item.baseContractVersionId}</dd>
          </div>
          {item.appliedVersionId && (
            <div className="break-all">
              <dt>Phiên bản đã áp dụng</dt>
              <dd>{item.appliedVersionId}</dd>
            </div>
          )}
          {item.committedScheduleVersion !== null && (
            <div>
              <dt>Phiên bản lịch đã đặt</dt>
              <dd>{item.committedScheduleVersion}</dd>
            </div>
          )}
        </dl>
        {item.conflictReason && <p role="alert">{item.conflictReason}</p>}
        <div className="flex flex-wrap gap-4">
          {item.roundId && (
            <RelatedLink to={'/approvals?id=' + item.roundId}>Mở vòng duyệt và bản chốt</RelatedLink>
          )}
          {item.noticeId && (
            <RelatedLink to={'/notices?id=' + item.noticeId}>Mở thông báo đã liên kết</RelatedLink>
          )}
          {canTariff && (
            <RelatedLink to={'/notices?contractId=' + item.contractId + '&changeId=' + item.id}>
              Soạn thông báo biểu phí
            </RelatedLink>
          )}
          {item.artifactJobId && (
            <RelatedLink to={'/jobs?id=' + item.artifactJobId}>Theo dõi kết xuất PDF</RelatedLink>
          )}
        </div>
        {item.artifactId && <FileReference id={item.artifactId} label="PDF đã duyệt" />}
        {item.evaluation && (
          <details>
            <summary>Tuyến duyệt {item.evaluation.route}</summary>
            <ul className="list-disc pl-4">
              {item.evaluation.results.map((rule, index) => (
                <li key={rule.ruleId + ':' + index}>
                  {rule.ruleId} · {rule.result} · {rule.message}
                </li>
              ))}
            </ul>
          </details>
        )}
        {item.cancelScheduleRequest && (
          <details>
            <summary>Yêu cầu hủy lịch · {item.cancelScheduleRequest.state}</summary>
            <p>{item.cancelScheduleRequest.reason}</p>
            <p className="break-all">Người đề nghị {item.cancelScheduleRequest.requesterId}</p>
            {item.cancelScheduleRequest.decisionBy && (
              <p className="break-all">
                Người quyết định {item.cancelScheduleRequest.decisionBy} ·{' '}
                {item.cancelScheduleRequest.decidedAt}
              </p>
            )}
            {item.cancelScheduleRequest.evidenceFileIds.map((id) => (
              <FileReference key={id} id={id} label="Bằng chứng hủy lịch" />
            ))}
          </details>
        )}
        {contract.isError && <ApiProblem error={contract.error} />}
        {contract.data && (
          <>
            <ContractSummary contract={contract.data} />
            <ContractHistory
              key={contract.data.id}
              contract={contract.data}
              baseId={item.baseContractVersionId}
              appliedId={item.appliedVersionId}
            />
          </>
        )}
      </section>
      <section className={panelClass}>
        <h2 className="text-lg font-semibold">Chứng từ thay đổi</h2>
        {item.documents.length === 0 ? (
          <p>Chưa gắn chứng từ vào đề nghị.</p>
        ) : (
          item.documents.map((link) => (
            <FileReference key={link.fileId} id={link.fileId} label={purposeLabels[link.purpose]} />
          ))
        )}
        {documents.isError && <ApiProblem error={documents.error} />}
        {canUpload && (
          <EvidenceUpload
            source={source}
            purposes={
              item.allowedActions.includes('UPDATE')
                ? [...draftPurposes, 'CONTROL_EVIDENCE']
                : ['REPRESENTATION_BASIS', 'SIGNING_COPY', 'CONTROL_EVIDENCE', 'SERVICE_TERMS']
            }
          />
        )}
        {item.allowedActions.includes('UPDATE') && (
          <Button type="button" variant="outline" onClick={() => setEditing(!editing)}>
            {editing ? 'Đóng phần sửa' : 'Gắn chứng từ hoặc sửa đề nghị'}
          </Button>
        )}
        {documents.data
          ?.filter((file) => file.state !== 'CLEAN')
          .map((file) => (
            <p key={file.id} className="break-all">
              {file.filename} · {file.state}
            </p>
          ))}
      </section>
      {editing && contract.data && item.allowedActions.includes('UPDATE') && documents.data && (
        <ChangeDraft
          key={item.id}
          contract={contract.data}
          existing={item}
          files={documents.data}
          onSave={saved}
          refresh={detail.refetch}
        />
      )}
      <ChangeCommands
        item={item}
        contract={contract.data}
        files={documents.data ?? []}
        onSaved={detail.refetch}
        refresh={detail.refetch}
      />
      {item.target.kind !== 'TARIFF_NOTICE' && (
        <AmendmentSigning change={item} files={documents.data ?? []} onUpdated={detail.refetch} />
      )}
    </article>
  );
}

export function ChangesPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const id = params.get('id') ?? '';
  const contractId = params.get('contractId') ?? '';
  const [selectedContract, setSelectedContract] = useState(contractId);
  const [state, setState] = useState('');
  const [branchId, setBranchId] = useState('');
  const [cursor, setCursor] = useState('');
  const [creating, setCreating] = useState(false);
  const rows = useOperationList<Change>('changes', {
    state,
    branchId,
    cursor,
    contractId: uuidPattern.test(contractId) ? contractId : '',
  });
  const contract = useContractSource(creating ? selectedContract : '');

  function open(changeId: string) {
    setCreating(false);
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('id', changeId);
      return next;
    });
  }

  return (
    <main className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Thay đổi hợp đồng</h1>
        {user?.roles.includes('MAKER') && (
          <Button
            type="button"
            onClick={() => {
              setSelectedContract(contractId);
              setCreating(!creating);
            }}
          >
            {creating ? 'Đóng bản nháp' : 'Lập đề nghị'}
          </Button>
        )}
      </header>
      {creating && (
        <section className={panelClass}>
          <ContractSelector value={selectedContract} onChange={setSelectedContract} />
          {contract.isError && <ApiProblem error={contract.error} />}
          {contract.data && <ContractSummary contract={contract.data} />}
          {contract.data?.state === 'ACTIVE' && contract.data.assignedMakerId === user?.id ? (
            <ChangeDraft
              key={contract.data.id}
              contract={contract.data}
              onSave={open}
              refresh={contract.refetch}
            />
          ) : (
            contract.data && <p role="alert">Cần hợp đồng có hiệu lực do bạn phụ trách.</p>
          )}
        </section>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
        <section className={panelClass} aria-label="Hàng đợi thay đổi">
          {contractId && (
            <div className="space-y-2">
              <p className="break-all">Lọc theo hợp đồng {contractId}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setCursor('');
                  setParams((previous) => {
                    const next = new URLSearchParams(previous);
                    next.delete('contractId');
                    return next;
                  });
                }}
              >
                Bỏ lọc hợp đồng
              </Button>
            </div>
          )}
          <label className="block">
            Chi nhánh
            <select
              className={inputClass}
              value={branchId}
              onChange={(event) => {
                setBranchId(event.target.value);
                setCursor('');
              }}
            >
              <option value="">Toàn bộ chi nhánh được cấp</option>
              {user?.branchIds.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Trạng thái
            <select
              className={inputClass}
              value={state}
              onChange={(event) => {
                setState(event.target.value);
                setCursor('');
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {changeStates.map((value) => (
                <option key={value} value={value}>
                  {stateText[value] ?? value}
                </option>
              ))}
            </select>
          </label>
          {rows.isPending && <p role="status">Đang tải thay đổi…</p>}
          {rows.isError && <ApiProblem error={rows.error} />}
          {rows.data?.items.length === 0 && <p>Chưa có thay đổi trong phạm vi lọc.</p>}
          <ul className="space-y-2">
            {rows.data?.items.map((item) => (
              <li key={item.id}>
                <Button
                  type="button"
                  variant={item.id === id ? 'primary' : 'outline'}
                  className="w-full justify-start break-all text-left"
                  onClick={() => open(item.id)}
                >
                  {typeText[item.target.kind]} · {stateText[item.state] ?? item.state} ·{' '}
                  {item.effectiveOn} · {item.id.slice(0, 8)}
                </Button>
              </li>
            ))}
          </ul>
          <PageActions
            cursor={cursor}
            nextCursor={rows.data?.nextCursor}
            setCursor={setCursor}
            busy={rows.isFetching}
          />
        </section>
        {uuidPattern.test(id) ? (
          <ChangeDetail key={id} id={id} onSaved={open} />
        ) : id ? (
          <p role="alert">Mã thay đổi không hợp lệ.</p>
        ) : (
          <p>Chọn một thay đổi để xem hồ sơ.</p>
        )}
      </div>
    </main>
  );
}
