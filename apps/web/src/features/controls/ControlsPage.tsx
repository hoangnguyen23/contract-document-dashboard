import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import type { Contract, StoredFile } from '@/types/business';
import { WriteFeedback } from '@/features/changes/WriteFeedback';
import { ContractSummary } from '@/features/contracts/ContractSummary';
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
} from '@/features/changes/OperationFields';
import {
  canUseFile,
  formIds,
  formText,
  inputClass,
  panelClass,
  stateText,
  toVietnamInstant,
  uuidPattern,
  useContractSource,
  useOperationDetail,
  useOperationList,
  useSourceFiles,
  useWriteOperation,
  type OperationRecord,
} from '@/features/changes/contractOperations';

const kinds = {
  ACTIVATE: 'Kích hoạt dịch vụ',
  SUSPEND: 'Tạm dừng dịch vụ',
  RESUME: 'Khôi phục dịch vụ',
  TERMINATE: 'Chấm dứt hợp đồng',
  STOP: 'Dừng dịch vụ sau hiệu lực',
} as const;
type Kind = keyof typeof kinds;
interface ControlRequest extends OperationRecord {
  kind: Kind;
  effectOn: string;
  evidenceFileIds: string[];
  noticeId: string | null;
  urgent: boolean;
  requesterId: string | null;
  observedAt: string | null;
  externalAcknowledgement: {
    fileIds: string[];
    basis: string;
    observedAt: string;
    sourceLabel: 'EXTERNAL_RECORDED' | 'SIMULATED';
  } | null;
}
type NoticeOption = { id: string; subject: string; state: string; purpose: string };
const actionsText = {
  SUBMIT: 'Gửi yêu cầu',
  CONFIRM: 'Xác nhận đã thực hiện',
  CANCEL: 'Hủy yêu cầu',
} as const;
type Action = keyof typeof actionsText;
const controlStates = [
  'DRAFT',
  'REQUESTED',
  'IN_REVIEW',
  'APPROVED',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
];
const affectsEnding = (kind: Kind) => kind === 'TERMINATE' || kind === 'STOP';
const needsRound = (kind: Kind) => kind !== 'SUSPEND' && kind !== 'STOP';

function kindsFor(contract: Contract): Kind[] {
  if (contract.state === 'ACTIVE') {
    const eligible: Kind[] = ['TERMINATE'];
    if (contract.serviceState === 'NOT_STARTED' && contract.readiness === 'READY')
      eligible.unshift('ACTIVATE');
    if (contract.serviceState === 'RUNNING') eligible.unshift('SUSPEND');
    if (contract.serviceState === 'SUSPENDED' && contract.readiness === 'READY')
      eligible.unshift('RESUME');
    return eligible;
  }
  return (contract.state === 'TERMINATED' || contract.state === 'EXPIRED') &&
    contract.serviceState !== 'STOPPED'
    ? ['STOP']
    : [];
}

function ControlCreate({
  contract,
  onCreated,
  refresh,
}: {
  contract: Contract;
  onCreated: (id: string) => void;
  refresh: () => Promise<unknown>;
}) {
  const { user } = useAuth();
  const source = { kind: 'CONTRACT' as const, id: contract.id, branchId: contract.branchId };
  const hasMaker = !!user?.roles.includes('MAKER') && contract.assignedMakerId === user.id;
  const hasChecker = !!user?.roles.includes('CHECKER');
  const options = kindsFor(contract).filter((kind) => hasMaker || (hasChecker && kind === 'SUSPEND'));
  const [chosen, setChosen] = useState<Kind>();
  const kind = chosen && options.includes(chosen) ? chosen : options[0];
  const [validation, setValidation] = useState('');
  const [noticeId, setNoticeId] = useState('');
  const [noticeCursor, setNoticeCursor] = useState('');
  const files = useSourceFiles(source);
  const notices = useOperationList<NoticeOption>('notices', {
    contractId: contract.id,
    cursor: noticeCursor,
    purpose: kind === 'TERMINATE' ? 'TERMINATION' : '',
  });
  const write = useWriteOperation('control-requests', onCreated);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!kind) return;
    const form = new FormData(event.currentTarget);
    const reason = formText(form, 'reason');
    const effectOn = formText(form, 'effectOn');
    const evidenceFileIds = formIds(form, 'evidence');
    if (
      !reason ||
      !effectOn ||
      !evidenceFileIds.length ||
      evidenceFileIds.length > 20 ||
      evidenceFileIds.some((id) => !files.data?.some((file) => file.id === id && canUseFile(file)))
    ) {
      return setValidation(
        'Chọn ngày tác động, nhập lý do và chọn từ 1 đến 20 chứng từ sạch của hợp đồng.'
      );
    }
    const notice = formText(form, 'noticeId');
    if (notice && !uuidPattern.test(notice)) return setValidation('Mã thông báo không đúng định dạng.');
    setValidation('');
    void write.write('control-requests', {
      contractId: contract.id,
      kind,
      effectOn,
      reason,
      evidenceFileIds,
      noticeId: notice || null,
      urgent: kind === 'SUSPEND' && (!hasMaker || form.has('urgent')),
    });
  }

  return (
    <section className={panelClass}>
      <h2 className="text-lg font-semibold">Lập yêu cầu kiểm soát</h2>
      <ContractSummary contract={contract} />
      {!kind ? (
        <p>Trạng thái và quyền hiện tại chưa cho phép lập yêu cầu mới.</p>
      ) : (
        <>
          <p className="text-sm">
            Chuẩn bị chứng từ dưới hợp đồng trước khi lập yêu cầu. Máy chủ xác định điều kiện hiện hành
            khi ghi nhận.
          </p>
          {files.isError && <ApiProblem error={files.error} />}
          <EvidenceUpload
            source={source}
            purposes={['CONTROL_EVIDENCE', 'NOTICE_EVIDENCE', 'DUTY_EVIDENCE']}
          />
          <form onSubmit={save}>
            <fieldset disabled={write.busy || write.stale || write.uncertain} className="space-y-3">
              <label className="block">
                Loại yêu cầu
                <select
                  className={inputClass}
                  value={kind}
                  onChange={(event) => {
                    setChosen(event.target.value as Kind);
                    setNoticeId('');
                    setNoticeCursor('');
                  }}
                >
                  {options.map((value) => (
                    <option key={value} value={value}>
                      {kinds[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                Ngày tác động ghi nhận
                <input type="date" name="effectOn" required className={inputClass} />
              </label>
              <Reason max={2000} />
              {kind === 'SUSPEND' && (
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    name="urgent"
                    defaultChecked={!hasMaker}
                    disabled={!hasMaker}
                  />
                  Tạm dừng khẩn
                </label>
              )}
              <FileChoices files={files.data ?? []} name="evidence" allowAnyPurpose />
              <label className="block">
                Mã thông báo đã phát hành, nếu áp dụng
                <input
                  name="noticeId"
                  value={noticeId}
                  onChange={(event) => setNoticeId(event.target.value.trim().toLowerCase())}
                  className={inputClass}
                />
              </label>
              <label className="block">
                Chọn thông báo của hợp đồng
                <select
                  className={inputClass}
                  value={notices.data?.items.some((notice) => notice.id === noticeId) ? noticeId : ''}
                  onChange={(event) => setNoticeId(event.target.value)}
                >
                  <option value="">Chọn thông báo</option>
                  {notices.data?.items.map((notice) => (
                    <option key={notice.id} value={notice.id}>
                      {notice.subject} · {notice.state}
                    </option>
                  ))}
                </select>
              </label>
              <PageActions
                cursor={noticeCursor}
                nextCursor={notices.data?.nextCursor}
                setCursor={setNoticeCursor}
                busy={notices.isFetching}
              />
              {notices.isError && <ApiProblem error={notices.error} />}
              {kind === 'TERMINATE' && (
                <p>
                  <RelatedLink to={'/notices?contractId=' + contract.id + '&purpose=TERMINATION'}>
                    Mở thông báo chấm dứt
                  </RelatedLink>
                </p>
              )}
              <Button type="submit">Tạo bản nháp yêu cầu</Button>
            </fieldset>
          </form>
          <WriteFeedback write={write} validation={validation} refresh={refresh} />
        </>
      )}
    </section>
  );
}

function ControlCommands({
  item,
  contract,
  files,
  onSaved,
  refresh,
}: {
  item: ControlRequest;
  contract?: Contract;
  files: StoredFile[];
  onSaved: () => Promise<unknown>;
  refresh: () => Promise<unknown>;
}) {
  const { user } = useAuth();
  const [choice, setChoice] = useState<Action | ''>('');
  const [reviewedVersion, setReviewedVersion] = useState<number>();
  const [validation, setValidation] = useState('');
  const write = useWriteOperation('control-requests', async () => {
    setChoice('');
    await onSaved();
  });
  const actions = item.allowedActions.filter((value): value is Action => value in actionsText);
  const action = choice && actions.includes(choice) ? choice : '';
  const checkerEvidence = files.filter((file) => file.uploadedBy !== user?.id);
  const requiresIndependentCancel = item.state === 'APPROVED' || !item.requesterId;

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || reviewedVersion !== item.version) return;
    const form = new FormData(event.currentTarget);
    const reason = formText(form, 'reason');
    if (!reason) return setValidation('Nhập lý do trước khi ghi quyết định.');
    let body: object;
    if (action === 'SUBMIT') {
      const l1ReviewerId = formText(form, 'l1ReviewerId') || null;
      const l2ReviewerId = formText(form, 'l2ReviewerId') || null;
      if (
        needsRound(item.kind) &&
        (!l1ReviewerId || (item.kind === 'TERMINATE' && !l2ReviewerId) || l1ReviewerId === l2ReviewerId)
      ) {
        return setValidation('Chọn đủ người duyệt theo cấp và bảo đảm hai người khác nhau.');
      }
      body = { action, reason, l1ReviewerId, l2ReviewerId };
    } else {
      const independent = action === 'CONFIRM' || requiresIndependentCancel;
      const eligible = independent ? checkerEvidence : files;
      const fileIds = formIds(form, 'evidence');
      if (
        (independent && !fileIds.length) ||
        fileIds.length > 20 ||
        fileIds.some((id) => !eligible.some((file) => file.id === id && canUseFile(file)))
      ) {
        return setValidation(
          'Chọn chứng từ sạch hợp lệ. Xác nhận độc lập cần tệp của người khác tải lên.'
        );
      }
      if (action === 'CANCEL') body = { action, reason, evidenceFileIds: fileIds };
      else {
        const basis = formText(form, 'basis');
        const sourceLabel = formText(form, 'sourceLabel');
        const neverStarted = form.has('neverStarted');
        if (!basis || !['EXTERNAL_RECORDED', 'SIMULATED'].includes(sourceLabel))
          return setValidation('Ghi rõ căn cứ và nguồn chứng từ.');
        if (affectsEnding(item.kind) && contract?.serviceState === 'NOT_STARTED' && !neverStarted) {
          return setValidation('Cần xác nhận bằng chứng dịch vụ chưa từng khởi chạy.');
        }
        try {
          body = {
            action,
            reason,
            neverStarted,
            observedAt: toVietnamInstant(formText(form, 'observedAt')),
            externalAcknowledgement: {
              fileIds,
              basis,
              sourceLabel,
              observedAt: toVietnamInstant(formText(form, 'externalObservedAt')),
            },
          };
        } catch (failure) {
          return setValidation(
            failure instanceof Error ? failure.message : 'Ngày quan sát chưa hợp lệ.'
          );
        }
      }
    }
    setValidation('');
    void write.write('control-requests/' + item.id + '/commands', body, 'post', item.version);
  }
  if (!actions.length && !item.blockedActions.length) return null;
  return (
    <section className={panelClass}>
      <h2 className="text-lg font-semibold">Quyết định kiểm soát</h2>
      {item.blockedActions.map((blocker) => (
        <p key={blocker.action} className="text-sm text-amber-700 dark:text-amber-300">
          {actionsText[blocker.action as Action] ?? blocker.action} · {blocker.reason}
        </p>
      ))}
      {!!actions.length && (
        <form onSubmit={confirm}>
          <fieldset disabled={write.busy || write.stale || write.uncertain} className="space-y-3">
            <label className="block">
              Thao tác
              <select
                className={inputClass}
                value={action}
                onChange={(event) => {
                  setChoice(event.target.value as Action | '');
                  setReviewedVersion(item.version);
                  setValidation('');
                  write.reset();
                }}
              >
                <option value="">Chọn thao tác</option>
                {actions.map((value) => (
                  <option key={value} value={value}>
                    {actionsText[value]}
                  </option>
                ))}
              </select>
            </label>
            {action && (
              <div className="space-y-3" key={action}>
                <Reason />
                {action === 'SUBMIT' &&
                  (needsRound(item.kind) ? (
                    <ReviewerFields
                      kind="CONTROL_REQUEST"
                      id={item.id}
                      l2={item.kind === 'TERMINATE' ? 'required' : 'none'}
                    />
                  ) : (
                    <p>Yêu cầu chuyển sang chờ người kiểm soát độc lập xác nhận đã thực hiện.</p>
                  ))}
                {action === 'CONFIRM' && (
                  <>
                    <p className="text-sm">
                      Đối chiếu việc thực hiện dịch vụ và chứng từ. Cả hai mốc nhập theo giờ Việt Nam.
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label>
                        Thời điểm quan sát dịch vụ
                        <input
                          name="observedAt"
                          type="datetime-local"
                          required
                          className={inputClass}
                        />
                      </label>
                      <label>
                        Thời điểm trên xác nhận
                        <input
                          name="externalObservedAt"
                          type="datetime-local"
                          required
                          className={inputClass}
                        />
                      </label>
                    </div>
                    <label className="block">
                      Nguồn xác nhận
                      <select name="sourceLabel" required defaultValue="" className={inputClass}>
                        <option value="">Chọn nguồn</option>
                        <option value="EXTERNAL_RECORDED">Đã ghi nhận từ nguồn bên ngoài</option>
                        <option value="SIMULATED">Nguồn mô phỏng</option>
                      </select>
                    </label>
                    <label className="block">
                      Căn cứ xác nhận
                      <textarea required name="basis" maxLength={1000} className={inputClass} />
                    </label>
                    {affectsEnding(item.kind) && contract?.serviceState === 'NOT_STARTED' && (
                      <label className="flex gap-2">
                        <input type="checkbox" name="neverStarted" required />
                        Tôi đã đối chiếu chứng từ cho thấy dịch vụ chưa từng khởi chạy
                      </label>
                    )}
                    <FileChoices files={checkerEvidence} name="evidence" allowAnyPurpose />
                  </>
                )}
                {action === 'CANCEL' && (
                  <FileChoices
                    files={requiresIndependentCancel ? checkerEvidence : files}
                    name="evidence"
                    allowAnyPurpose
                  />
                )}
                {reviewedVersion !== item.version ? (
                  <p role="alert">Yêu cầu đã đổi. Chọn lại thao tác để rà soát phiên bản mới.</p>
                ) : (
                  <Button type="submit">{actionsText[action]}</Button>
                )}
              </div>
            )}
          </fieldset>
        </form>
      )}
      <WriteFeedback write={write} validation={validation} refresh={refresh} />
    </section>
  );
}

function ControlDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const detail = useOperationDetail<ControlRequest>('control-requests', id);
  const item = detail.data;
  const contract = useContractSource(item?.contractId ?? '');
  const direct = item
    ? { kind: 'CONTROL_REQUEST' as const, id: item.id, branchId: item.branchId }
    : undefined;
  const contractSource = item
    ? { kind: 'CONTRACT' as const, id: item.contractId, branchId: item.branchId }
    : undefined;
  const requestFiles = useSourceFiles(direct);
  const contractFiles = useSourceFiles(contractSource);
  if (detail.isError) return <ApiProblem error={detail.error} />;
  if (!item || !direct) return <p role="status">Đang tải yêu cầu kiểm soát…</p>;
  const files = [...(requestFiles.data ?? []), ...(contractFiles.data ?? [])];
  const hasUploadRole = user?.roles.some(
    (role) => role === 'MAKER' || role === 'CHECKER' || role === 'DATA_OFFICER'
  );
  const canUpload =
    hasUploadRole &&
    !['CONFIRMED', 'REJECTED', 'CANCELLED'].includes(item.state) &&
    !item.allowedActions.includes('CONFIRM');
  async function refresh() {
    await Promise.all([
      detail.refetch(),
      contract.refetch(),
      requestFiles.refetch(),
      contractFiles.refetch(),
    ]);
  }
  return (
    <article className="min-w-0 space-y-4">
      <section className={panelClass}>
        <h2 className="text-lg font-semibold">
          {kinds[item.kind]} · {stateText[item.state] ?? item.state}
        </h2>
        <p className="break-all">
          Mã {item.id} · Phiên bản {item.version}
          {item.urgent ? ' · Khẩn' : ''}
        </p>
        <p>
          Ngày tác động {item.effectOn} · {item.reason}
        </p>
        {item.observedAt && (
          <p>
            Đã quan sát lúc{' '}
            {new Date(item.observedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (giờ
            Việt Nam)
          </p>
        )}
        {item.externalAcknowledgement && (
          <p>
            {item.externalAcknowledgement.sourceLabel === 'SIMULATED'
              ? 'Nguồn mô phỏng'
              : 'Nguồn bên ngoài'}{' '}
            · {item.externalAcknowledgement.basis}
          </p>
        )}
        {contract.isError && <ApiProblem error={contract.error} />}
        {contract.data && <ContractSummary contract={contract.data} />}
        <div className="flex flex-wrap gap-4">
          {item.roundId && (
            <RelatedLink to={'/approvals?id=' + item.roundId}>Mở vòng duyệt và bản chốt</RelatedLink>
          )}
          {item.noticeId && <RelatedLink to={'/notices?id=' + item.noticeId}>Mở thông báo</RelatedLink>}
          <RelatedLink to={'/incidents?contractId=' + item.contractId}>Sự cố của hợp đồng</RelatedLink>
          <RelatedLink to={'/obligations?contractId=' + item.contractId}>
            Nghĩa vụ của hợp đồng
          </RelatedLink>
        </div>
        {item.evidenceFileIds.map((id) => (
          <FileReference id={id} key={id} label="Chứng từ nguồn" />
        ))}
        {item.externalAcknowledgement?.fileIds.map((id) => (
          <FileReference id={id} key={id} label="Chứng từ xác nhận" />
        ))}
      </section>
      <section className={panelClass}>
        <h2 className="text-lg font-semibold">Bằng chứng vận hành</h2>
        {requestFiles.isError && <ApiProblem error={requestFiles.error} />}
        {contractFiles.isError && <ApiProblem error={contractFiles.error} />}
        <p className="text-sm">
          Người lập hoặc người cung cấp chứng từ có thể bổ sung tệp. Người xác nhận cần độc lập với hồ
          sơ và với người tải chứng từ xác nhận.
        </p>
        {canUpload && (
          <EvidenceUpload source={direct} purposes={['CONTROL_EVIDENCE', 'NOTICE_EVIDENCE']} />
        )}
        {files
          .filter((file) => file.state === 'SCANNING' || file.state === 'SCAN_FAILED')
          .map((file) => (
            <p key={file.id}>
              {file.filename} · {file.state}
            </p>
          ))}
        <Button variant="outline" size="sm" type="button" onClick={() => void refresh()}>
          Cập nhật hồ sơ và chứng từ
        </Button>
      </section>
      <ControlCommands
        item={item}
        contract={contract.data}
        files={files}
        onSaved={refresh}
        refresh={refresh}
      />
    </article>
  );
}

export function ControlsPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const id = params.get('id') ?? '';
  const contractId = params.get('contractId') ?? '';
  const [selectedContract, setSelectedContract] = useState(contractId);
  const [state, setState] = useState('');
  const [kind, setKind] = useState('');
  const [branchId, setBranchId] = useState('');
  const [cursor, setCursor] = useState('');
  const [creating, setCreating] = useState(false);
  const rows = useOperationList<ControlRequest>('control-requests', {
    state,
    kind,
    branchId,
    cursor,
    contractId: uuidPattern.test(contractId) ? contractId : '',
  });
  const contract = useContractSource(creating ? selectedContract : '');
  function open(requestId: string) {
    setCreating(false);
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('id', requestId);
      return next;
    });
  }
  return (
    <main className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Kiểm soát dịch vụ</h1>
        {user?.roles.some((role) => role === 'MAKER' || role === 'CHECKER') && (
          <Button
            type="button"
            onClick={() => {
              setSelectedContract(contractId);
              setCreating(!creating);
            }}
          >
            {creating ? 'Đóng bản nháp' : 'Lập yêu cầu'}
          </Button>
        )}
      </header>
      {creating && (
        <div className={panelClass}>
          <ContractSelector value={selectedContract} onChange={setSelectedContract} />
          {contract.isError && <ApiProblem error={contract.error} />}
          {contract.data && (
            <ControlCreate
              key={contract.data.id}
              contract={contract.data}
              onCreated={open}
              refresh={contract.refetch}
            />
          )}
        </div>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
        <section className={panelClass} aria-label="Hàng đợi kiểm soát">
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
            Loại yêu cầu
            <select
              className={inputClass}
              value={kind}
              onChange={(event) => {
                setKind(event.target.value);
                setCursor('');
              }}
            >
              <option value="">Tất cả loại</option>
              {Object.entries(kinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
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
              {controlStates.map((value) => (
                <option key={value} value={value}>
                  {stateText[value] ?? value}
                </option>
              ))}
            </select>
          </label>
          {rows.isPending && <p role="status">Đang tải yêu cầu…</p>}
          {rows.isError && <ApiProblem error={rows.error} />}
          {rows.data?.items.length === 0 && <p>Chưa có yêu cầu trong phạm vi lọc.</p>}
          <ul className="space-y-2">
            {rows.data?.items.map((item) => (
              <li key={item.id}>
                <Button
                  type="button"
                  variant={item.id === id ? 'primary' : 'outline'}
                  className="w-full justify-start break-all text-left"
                  onClick={() => open(item.id)}
                >
                  {kinds[item.kind]} · {stateText[item.state] ?? item.state} · {item.effectOn} ·{' '}
                  {item.id.slice(0, 8)}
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
          <ControlDetail key={id} id={id} />
        ) : id ? (
          <p role="alert">Mã yêu cầu không hợp lệ.</p>
        ) : (
          <p>Chọn yêu cầu để xem chi tiết.</p>
        )}
      </div>
    </main>
  );
}
