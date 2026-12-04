import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import type { StoredFile } from '@/types/business';
import {
  dateInput,
  dateLabel,
  dutyTypes,
  isId,
  outcomes,
  stateNames,
  uuidPattern,
  type Duty,
} from './operationsApi';
import {
  EvidenceLibrary,
  FilePicker,
  FileReferences,
  ReceiptFields,
  ReceiptSummary,
  controlClass,
  eligibleFiles,
  formText,
  getFileIds,
  readReceipt,
  useOperationEvidence,
} from './OperationEvidence';
import { CommandPanel, OperationsPage, TextField, requireText } from './OperationsPage';

const actions: Record<string, string> = {
  SUBMIT_EVIDENCE: 'Nộp chứng cứ',
  APPROVE: 'Chấp nhận và đóng',
  RETURN: 'Trả bổ sung',
  REQUEST_EXTENSION: 'Đề nghị gia hạn',
  DECIDE_EXTENSION: 'Quyết định gia hạn',
  REQUEST_WAIVER: 'Đề nghị miễn nghĩa vụ',
  DECIDE_WAIVER: 'Quyết định miễn nghĩa vụ',
  SUPERSEDE: 'Thay thế nghĩa vụ',
  CANCEL_INAPPLICABLE: 'Hủy vì không còn áp dụng',
};
const basisNames = {
  INTERNAL: 'Nội bộ',
  CONTRACTUAL: 'Hợp đồng',
  STATUTORY_EXTERNAL: 'Quy định bên ngoài',
};
const decisionRequest = (duty: Duty, action: string) =>
  action === 'DECIDE_EXTENSION' ? duty.extensionRequest : duty.waiverRequest;

function ConfirmationInputs({ files, required }: { files: StoredFile[]; required: boolean }) {
  const [rows, setRows] = useState<number[]>(required ? [0] : []);
  return (
    <div className="space-y-2">
      {required && (
        <p className="text-sm">
          Thanh lý cần chứng từ xác nhận đối soát, phí, khiếu nại hoặc căn cứ không áp dụng.
        </p>
      )}
      {rows.map((row, index) => (
        <div key={row} className="space-y-1">
          <input type="hidden" name="receiptRows" value={row} />
          <ReceiptFields
            prefix={'receipt' + row}
            title={'Xác nhận bên ngoài ' + (index + 1)}
            files={files}
          />
          {(!required || rows.length > 1) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRows((previous) => previous.filter((value) => value !== row))}
            >
              Bỏ xác nhận này
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={rows.length >= 20}
        onClick={() => setRows((previous) => [...previous, (previous.at(-1) ?? -1) + 1])}
      >
        Thêm xác nhận bên ngoài
      </Button>
    </div>
  );
}

function DutyFields({
  action,
  duty,
  files,
  actorId,
}: {
  action: string;
  duty: Duty;
  files: StoredFile[];
  actorId?: string;
}) {
  const eligible = eligibleFiles(files);
  const independent = eligibleFiles(files, actorId);
  if (action === 'SUBMIT_EVIDENCE')
    return (
      <>
        <TextField name="summary" label="Tóm tắt kết quả" />
        {duty.type === 'TERM_REVIEW' ? (
          <label className="block text-sm">
            Kết quả rà soát kỳ hạn
            <select required name="outcome" className={controlClass} defaultValue="">
              <option value="" disabled>
                Chọn kết quả
              </option>
              {['RENEW', 'DECLINE', 'NEW_AGREEMENT'].map((outcome) => (
                <option key={outcome} value={outcome}>
                  {outcomes[outcome]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm">
            Kết quả đề nghị là đã hoàn thành. Kiểm soát viên sẽ đánh giá chứng cứ trước khi đóng.
          </p>
        )}
        <FilePicker
          field="evidence"
          label="Chứng cứ hoàn thành"
          files={eligible}
          initial={duty.evidenceFileIds}
        />
        <ConfirmationInputs required={duty.type === 'CLOSEOUT'} files={eligible} />
      </>
    );
  if (action === 'DECIDE_EXTENSION' || action === 'DECIDE_WAIVER')
    return (
      <>
        <p className="text-sm">Đề nghị đang chờ · {decisionRequest(duty, action)?.reason}</p>
        <label className="block text-sm">
          Quyết định
          <select required name="decision" className={controlClass} defaultValue="">
            <option disabled value="">
              Chọn quyết định
            </option>
            <option value="APPROVE">Chấp nhận</option>
            <option value="REJECT">Từ chối</option>
          </select>
        </label>
        <TextField name="reason" label="Lý do quyết định" />
        <TextField name="basis" label="Căn cứ quyết định" />
        {duty.basisType === 'CONTRACTUAL' && (
          <p className="text-sm">Khi chấp nhận ngoại lệ theo hợp đồng, cần chứng cứ hai bên đồng ý.</p>
        )}
        <FilePicker label="Chứng cứ chấp nhận song phương" field="bilateral" files={independent} />
      </>
    );
  if (action === 'SUPERSEDE' || action === 'CANCEL_INAPPLICABLE')
    return (
      <>
        {action === 'SUPERSEDE' && (
          <label className="block text-sm">
            Mã nghĩa vụ kế tiếp nếu đã có
            <input name="replacement" className={controlClass} pattern={uuidPattern} />
          </label>
        )}
        <TextField name="ending" label="Căn cứ kết thúc" />
        <FilePicker
          label="Chứng cứ kết thúc do người khác cung cấp"
          field="evidence"
          files={independent}
        />
      </>
    );
  return (
    <>
      <TextField name="reason" label="Lý do" />
      {action === 'REQUEST_EXTENSION' && (
        <label className="block text-sm">
          Hạn đề xuất (giờ Việt Nam)
          <input type="datetime-local" name="due" required className={controlClass} />
        </label>
      )}
      {(action === 'REQUEST_EXTENSION' || action === 'REQUEST_WAIVER') && (
        <FilePicker field="evidence" label="Chứng cứ cho đề nghị" files={eligible} />
      )}
    </>
  );
}

function commandBody(duty: Duty, action: string, form: FormData): Record<string, unknown> {
  switch (action) {
    case 'SUBMIT_EVIDENCE': {
      const closureOutcome = duty.type === 'TERM_REVIEW' ? formText(form, 'outcome') : 'FULFILLED';
      if (!closureOutcome) throw new Error('Chọn kết quả rà soát kỳ hạn.');
      return {
        action,
        closureOutcome,
        evidenceFileIds: getFileIds(form, 'evidence'),
        summary: requireText(form, 'summary', 'tóm tắt kết quả'),
        externalConfirmations: form
          .getAll('receiptRows')
          .map((row) => readReceipt(form, 'receipt' + row)),
      };
    }
    case 'DECIDE_EXTENSION':
    case 'DECIDE_WAIVER': {
      const request = decisionRequest(duty, action);
      if (!request || request.state !== 'PENDING')
        throw new Error('Yêu cầu này hiện không còn chờ quyết định.');
      const decision = formText(form, 'decision');
      if (!['APPROVE', 'REJECT'].includes(decision)) throw new Error('Vui lòng chọn quyết định.');
      return {
        action,
        requestId: request.id,
        decision,
        reason: requireText(form, 'reason', 'lý do quyết định'),
        basis: requireText(form, 'basis', 'căn cứ quyết định'),
        bilateralAcceptanceFileIds: getFileIds(
          form,
          'bilateral',
          duty.basisType === 'CONTRACTUAL' && decision === 'APPROVE'
        ),
      };
    }
    case 'SUPERSEDE':
    case 'CANCEL_INAPPLICABLE': {
      const ending = {
        action,
        endingBasis: requireText(form, 'ending', 'căn cứ kết thúc'),
        evidenceFileIds: getFileIds(form, 'evidence'),
      };
      if (action === 'CANCEL_INAPPLICABLE') return ending;
      const replacementId = formText(form, 'replacement');
      if (replacementId && (!isId(replacementId) || replacementId === duty.id))
        throw new Error('Chọn mã nghĩa vụ kế tiếp hợp lệ.');
      return { ...ending, replacementId: replacementId || null };
    }
    case 'REQUEST_EXTENSION': {
      const requestedDueAt = dateInput(formText(form, 'due'));
      if (requestedDueAt <= duty.currentDueAt) throw new Error('Hạn đề xuất phải sau hạn hiện hành.');
      return {
        action,
        requestedDueAt,
        reason: requireText(form, 'reason', 'lý do'),
        evidenceFileIds: getFileIds(form, 'evidence'),
      };
    }
    case 'REQUEST_WAIVER':
      return {
        action,
        reason: requireText(form, 'reason', 'lý do'),
        evidenceFileIds: getFileIds(form, 'evidence'),
      };
    case 'APPROVE':
    case 'RETURN':
      return { action, reason: requireText(form, 'reason', 'lý do') };
    default:
      throw new Error('Thao tác nghĩa vụ không hợp lệ.');
  }
}

function DutyDetail({ duty }: { duty: Duty }) {
  const { user } = useAuth();
  const source = { kind: 'OBLIGATION' as const, id: duty.id, branchId: duty.branchId };
  const evidence = useOperationEvidence(source, duty.contractId);
  const canUpload =
    !['CLOSED', 'CANCELLED'].includes(duty.state) &&
    !!user &&
    (user.roles.some((role) => ['CHECKER', 'DATA_OFFICER'].includes(role)) ||
      (user.roles.includes('MAKER') && duty.assignedMakerId === user.id));
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-semibold">Hạn gốc</dt>
          <dd>{dateLabel(duty.originalDueAt)}</dd>
        </div>
        <div>
          <dt className="font-semibold">Hạn hiện hành</dt>
          <dd>{dateLabel(duty.currentDueAt)}</dd>
        </div>
        <div>
          <dt className="font-semibold">Vi phạm hạn hiện hành</dt>
          <dd>{dateLabel(duty.breachedAt)}</dd>
        </div>
        <div className="break-all">
          <dt className="font-semibold">Người phụ trách</dt>
          <dd>{duty.assignedMakerId}</dd>
        </div>
        <div>
          <dt className="font-semibold">{basisNames[duty.basisType]}</dt>
          <dd className="break-words">{duty.basisText}</dd>
        </div>
        <div>
          <dt className="font-semibold">Kết quả</dt>
          <dd>{duty.closureOutcome ? (outcomes[duty.closureOutcome] ?? duty.closureOutcome) : '—'}</dd>
        </div>
      </dl>
      {duty.type === 'NOTICE_ACK' && (
        <Link
          className="break-all text-indigo-700 underline dark:text-indigo-300"
          to={'/notices?id=' + duty.sourceId}
        >
          Mở thông báo để đối chiếu và xác minh ký nhận
        </Link>
      )}
      {duty.type === 'REMEDIATION' && (
        <Link
          className="break-all text-indigo-700 underline dark:text-indigo-300"
          to={'/incidents?id=' + duty.sourceId}
        >
          Mở sự cố nguồn
        </Link>
      )}
      {duty.supersededById && (
        <Link
          className="break-all text-indigo-700 underline dark:text-indigo-300"
          to={'/obligations?id=' + duty.supersededById}
        >
          Mở nghĩa vụ thay thế
        </Link>
      )}
      {duty.unresolvedIncidentIds.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">
            Sự cố chưa đóng ({duty.unresolvedIncidentIds.length})
          </summary>
          <ul className="pl-4">
            {duty.unresolvedIncidentIds.map((id) => (
              <li key={id}>
                <Link
                  className="break-all text-sm text-indigo-700 underline dark:text-indigo-300"
                  to={'/incidents?id=' + id}
                >
                  {id}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary className="cursor-pointer font-medium">
          Lịch sử hạn ({duty.deadlineHistory.length})
        </summary>
        <ol className="mt-2 space-y-2 text-sm">
          {duty.deadlineHistory.map((entry) => (
            <li key={entry.number} className="break-words border-l-2 border-slate-300 pl-3">
              <p>
                Lần {entry.number} · Hạn {dateLabel(entry.dueAt)} · Áp dụng{' '}
                {dateLabel(entry.effectiveAt)}
              </p>
              <p>{entry.basis}</p>
              {!!entry.decisionBy && <p className="break-all">Người quyết định {entry.decisionBy}</p>}
              {!!entry.breachedAt && (
                <p className="text-red-700 dark:text-red-300">
                  Vi phạm lúc {dateLabel(entry.breachedAt)}
                </p>
              )}
            </li>
          ))}
        </ol>
      </details>
      {(
        [
          ['Đề nghị gia hạn', duty.extensionRequest],
          ['Đề nghị miễn', duty.waiverRequest],
        ] as const
      ).map(
        ([label, request]) =>
          request && (
            <details key={request.id}>
              <summary className="cursor-pointer font-medium">
                {label} · {stateNames[request.state] ?? request.state}
              </summary>
              <div className="mt-2 space-y-1 break-words text-sm">
                <p className="break-all">Người đề nghị {request.requesterId}</p>
                <p>{request.reason}</p>
                {request.requestedDueAt && <p>Hạn đề xuất {dateLabel(request.requestedDueAt)}</p>}
                {request.decisionBy && (
                  <p className="break-all">
                    Người quyết định {request.decisionBy} · {dateLabel(request.decidedAt)}
                  </p>
                )}
                <FileReferences ids={request.evidenceFileIds} />
              </div>
            </details>
          )
      )}
      {!!duty.evidenceSummary && (
        <section className="space-y-1 text-sm">
          <h3 className="font-semibold">Nội dung đã nộp</h3>
          <p className="whitespace-pre-wrap break-words">{duty.evidenceSummary}</p>
          <FileReferences ids={duty.evidenceFileIds} />
          {duty.externalConfirmations.length > 0 && (
            <ul className="space-y-2">
              {duty.externalConfirmations.map((receipt, index) => (
                <ReceiptSummary receipt={receipt} key={index} />
              ))}
            </ul>
          )}
        </section>
      )}
      <EvidenceLibrary {...evidence} source={source} canUpload={canUpload} />
      <CommandPanel
        collection="obligations"
        record={duty}
        labels={actions}
        fields={(action) => (
          <DutyFields action={action} duty={duty} files={evidence.files} actorId={user?.id} />
        )}
        makeBody={(action, form) => commandBody(duty, action, form)}
      />
    </div>
  );
}

export function ObligationsPage() {
  return (
    <OperationsPage<Duty>
      collection="obligations"
      title="Nghĩa vụ hợp đồng"
      typeField="type"
      typeOptions={dutyTypes}
      states={['OPEN', 'EVIDENCE_SUBMITTED', 'RETURNED', 'CLOSED', 'CANCELLED']}
      label={(record) => dutyTypes[record.type]}
      renderSummary={(record) => (
        <small className="block">
          Hạn {dateLabel(record.currentDueAt)}
          {record.breachedAt && ' · Đã vi phạm hạn'}
        </small>
      )}
      renderDetail={(record) => <DutyDetail key={record.id} duty={record} />}
    />
  );
}
