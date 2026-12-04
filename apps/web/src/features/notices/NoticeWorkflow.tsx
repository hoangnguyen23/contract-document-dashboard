import { useSourceFiles } from '../branch-operations/useSourceFiles';
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import type { Notice } from '@/types/governance';
import type { Contract, Relationship } from '@/types/business';
import { useIntentKey } from '../approvals/useIntentKey';
import { CleanFileSelection, SourceFiles } from '../branch-operations/SourceFiles';
import {
  Field,
  Options,
  QueryState,
  SourceLink,
  fieldStyle,
  panelStyle,
} from '../branch-operations/OperationFields';
import { getResource, isUuid, vietnamTime, writeResource } from '../branch-operations/operations';

const purposes = {
  GENERAL: 'Thông báo chung',
  CONTRACTUAL_REMINDER: 'Nhắc việc theo hợp đồng',
  TERMINATION: 'Chấm dứt',
};
const transports = {
  LOCAL_CAPTURE: 'Hộp thư nội bộ',
  MANUAL_EXTERNAL: 'Ghi nhận chuyển phát bên ngoài',
};

export function NoticeDraft({
  notice,
  contractId,
  changeId,
  initialPurpose,
  onSaved,
}: {
  notice?: Notice;
  contractId: string;
  changeId: string;
  initialPurpose?: string;
  onSaved: (next: Notice) => void;
}) {
  const [selectedContract, setSelectedContract] = useState(contractId);
  const contract = useQuery({
    queryKey: ['notice-draft-contract', selectedContract],
    enabled: !notice && isUuid(selectedContract),
    queryFn: ({ signal }) => getResource<Contract>('/contracts/' + selectedContract, signal),
    retry: false,
  });
  const { showApiError } = useToast();
  const intent = useIntentKey();
  const save = useMutation({
    mutationFn: (body: unknown) => {
      const path = notice ? '/notices/' + notice.id : '/notices';
      return writeResource<Notice>(
        notice ? 'put' : 'post',
        path,
        body,
        intent.keyFor(path, notice?.version, body),
        notice?.version
      );
    },
    onSuccess: onSaved,
    onError: (error) => showApiError(error),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const fields = new FormData(event.currentTarget);
    const read = (name: string) => String(fields.get(name) ?? '').trim();
    const draft = { subject: read('subject'), bodyText: read('bodyText') };
    if (!draft.subject || !draft.bodyText) return;
    if (notice) {
      save.mutate(draft);
      return;
    }
    if (!contract.data || (changeId && !isUuid(changeId))) return;
    const clauseVersion = changeId
      ? 'TARIFF-ACK-7D-1'
      : (contract.data.currentVersion?.terms ?? contract.data.approvedTerms)?.clauseVersion;
    if (!clauseVersion) {
      showApiError(new Error('Chưa xác định được phiên bản điều khoản.'));
      return;
    }
    save.mutate({
      ...draft,
      contractId: contract.data.id,
      changeId: changeId || null,
      clauseVersion,
      purpose: changeId ? 'TARIFF_CHANGE' : read('purpose'),
      transport: read('transport'),
    });
  }
  return (
    <form className={panelStyle} onSubmit={submit}>
      <h2 className="font-semibold">{notice ? 'Sửa dự thảo' : 'Soạn thông báo'}</h2>
      <fieldset className="space-y-3" disabled={save.isPending}>
        {!notice && (
          <>
            <Field
              label="Mã hợp đồng"
              value={selectedContract}
              required
              readOnly={!!changeId}
              onChange={(event) => setSelectedContract(event.target.value.trim())}
            />
            {isUuid(selectedContract) && (
              <QueryState query={contract}>
                {contract.data && (
                  <p>
                    Hợp đồng <SourceLink kind="CONTRACT" id={contract.data.id} /> ·{' '}
                    {contract.data.state}
                  </p>
                )}
              </QueryState>
            )}
            {changeId ? (
              <p>
                Thông báo biểu phí cho phụ lục <SourceLink kind="CHANGE" id={changeId} />
              </p>
            ) : (
              <Options
                label="Mục đích"
                name="purpose"
                values={purposes}
                defaultValue={
                  initialPurpose && Object.hasOwn(purposes, initialPurpose) ? initialPurpose : 'GENERAL'
                }
              />
            )}
            <Options label="Cách chuyển phát" name="transport" values={transports} />
          </>
        )}
        <Field label="Tiêu đề" name="subject" defaultValue={notice?.subject} maxLength={200} required />
        <label className="block">
          Nội dung
          <textarea
            name="bodyText"
            defaultValue={notice?.bodyText}
            required
            maxLength={5000}
            className={fieldStyle}
            rows={4}
          />
        </label>
        <Button
          type="submit"
          size="sm"
          isLoading={save.isPending}
          disabled={!notice && (!contract.data || contract.isError)}
        >
          Lưu dự thảo
        </Button>
      </fieldset>
    </form>
  );
}

const labels = {
  SUBMIT: 'Trình duyệt và tạo PDF',
  APPROVE: 'Phê duyệt phát hành',
  RETURN: 'Trả bổ sung',
  REJECT: 'Từ chối',
  RECORD_EXTERNAL_DISPATCH: 'Ghi chuyển phát bên ngoài',
  RECORD_RECEIPT: 'Ghi nhận bằng chứng đã nhận',
};
type Action = keyof typeof labels;

export function NoticeWorkflow({
  notice,
  onSaved,
}: {
  notice: Notice;
  onSaved: (next: Notice) => void;
}) {
  const { showApiError } = useToast();
  const [action, setAction] = useState<Action>();
  const sourceContract = useQuery({
    queryKey: ['notice-source', notice.contractId],
    enabled: action === 'SUBMIT',
    staleTime: 0,
    queryFn: ({ signal }) => getResource<Contract>('/contracts/' + notice.contractId, signal),
    retry: false,
  });
  const relationshipId = sourceContract.data?.relationshipId;
  const contact = useQuery({
    queryKey: ['notice-source-contact', relationshipId],
    enabled: action === 'SUBMIT' && !!relationshipId,
    staleTime: 0,
    queryFn: ({ signal }) => getResource<Relationship>('/relationships/' + relationshipId, signal),
    retry: false,
  });
  const files = useSourceFiles('NOTICE', notice.id);
  const intent = useIntentKey();
  const send = useMutation({
    mutationFn: (body: unknown) =>
      writeResource<Notice>(
        'post',
        '/notices/' + notice.id + '/commands',
        body,
        intent.keyFor(notice.id, notice.version, body),
        notice.version
      ),
    onSuccess: onSaved,
    onError: (error) =>
      showApiError(error, () => {
        if (action === 'SUBMIT') void contact.refetch();
      }),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || send.isPending || !notice.allowedActions.includes(action)) return;
    const fields = new FormData(event.currentTarget);
    const read = (name: string) => String(fields.get(name) ?? '').trim();
    const reason = read('reason');
    if (action === 'SUBMIT') {
      if (!contact.data || contact.isFetching || contact.isError || !fields.has('confirmContact'))
        return;
      send.mutate({ action, reason, expectedContactVersion: contact.data.contactVersion });
      return;
    }
    if (action !== 'RECORD_EXTERNAL_DISPATCH' && action !== 'RECORD_RECEIPT') {
      send.mutate({ action, reason });
      return;
    }
    const fileIds = fields.getAll('fileIds').map(String);
    if (!fileIds.length || fileIds.length > 20) {
      showApiError(new Error('Chọn từ 1 đến 20 tài liệu làm bằng chứng.'));
      return;
    }
    const receiptEvidence = {
      fileIds,
      basis: read('basis'),
      observedAt: vietnamTime(read('observedAt')),
      sourceLabel: read('sourceLabel'),
    };
    if (action === 'RECORD_EXTERNAL_DISPATCH')
      send.mutate({ action, reason, dispatchAt: vietnamTime(read('dispatchAt')), receiptEvidence });
    else {
      const deliveredAt = vietnamTime(read('deliveredAt'));
      const deemedReceivedAt = vietnamTime(read('deemedReceivedAt'));
      if (!deliveredAt && !deemedReceivedAt) {
        showApiError(new Error('Nhập thời điểm đã giao hoặc được coi là đã nhận.'));
        return;
      }
      send.mutate({ action, deliveredAt, deemedReceivedAt, receiptEvidence });
    }
  }
  const hasReceipt = action === 'RECORD_EXTERNAL_DISPATCH' || action === 'RECORD_RECEIPT';
  return (
    <div className="space-y-3 text-slate-900 dark:text-slate-100">
      {notice.allowedActions.includes('UPDATE') && (
        <NoticeDraft
          notice={notice}
          contractId={notice.contractId}
          changeId={notice.changeId ?? ''}
          onSaved={onSaved}
        />
      )}
      <div className={panelStyle}>
        <p>
          Người nhận đã chốt {notice.recipient.personName} · phiên bản liên hệ {notice.contactVersion}
        </p>
        {notice.artifactId && (
          <p>
            PDF <SourceLink kind="FILE" id={notice.artifactId} />
          </p>
        )}
        {notice.artifactJobId && (
          <a className="underline" href={'/jobs?id=' + notice.artifactJobId}>
            Theo dõi tạo PDF
          </a>
        )}
        <SourceFiles
          kind="NOTICE"
          id={notice.id}
          branchId={notice.branchId}
          purpose="NOTICE_EVIDENCE"
          uploadAllowed={notice.allowedActions.some((a) =>
            ['UPDATE', 'RECORD_EXTERNAL_DISPATCH', 'RECORD_ACK'].includes(a)
          )}
        />
        <div className="flex flex-wrap gap-2">
          {(Object.keys(labels) as Action[])
            .filter((a) => notice.allowedActions.includes(a))
            .map((a) => (
              <Button
                key={a}
                type="button"
                variant="outline"
                size="sm"
                disabled={send.isPending}
                onClick={() => setAction(a)}
              >
                {labels[a]}
              </Button>
            ))}
        </div>
        {notice.blockedActions
          .filter((item) => Object.hasOwn(labels, item.action))
          .map((item) => (
            <p key={item.action} role="status">
              {labels[item.action as Action]} · {item.reason}
            </p>
          ))}
        {action && (
          <form key={action} onSubmit={submit}>
            <fieldset className="space-y-3" disabled={send.isPending}>
              <legend className="font-semibold">
                {labels[action]} · phiên bản {notice.version}
              </legend>
              {action === 'SUBMIT' && (
                <QueryState query={sourceContract}>
                  {sourceContract.data && (
                    <QueryState query={contact}>
                      {contact.data && (
                        <label key={contact.data.contactVersion} className="block">
                          <input type="checkbox" name="confirmContact" required /> Tôi xác nhận người
                          nhận hiện tại là {contact.data.confirmedContact.personName}
                          {' · '}
                          {contact.data.confirmedContact.email} · phiên bản{' '}
                          {contact.data.contactVersion}.
                        </label>
                      )}
                    </QueryState>
                  )}
                </QueryState>
              )}
              {action !== 'RECORD_RECEIPT' && (
                <Field label="Lý do" name="reason" required maxLength={1000} />
              )}
              {hasReceipt && (
                <>
                  {action === 'RECORD_EXTERNAL_DISPATCH' ? (
                    <Field
                      label="Giờ phát đi tại Việt Nam"
                      name="dispatchAt"
                      type="datetime-local"
                      step={1}
                      required
                    />
                  ) : (
                    <>
                      <Field
                        label="Giờ giao tại Việt Nam"
                        name="deliveredAt"
                        type="datetime-local"
                        step={1}
                      />
                      <Field
                        label="Giờ được coi là đã nhận tại Việt Nam"
                        name="deemedReceivedAt"
                        type="datetime-local"
                        step={1}
                      />
                    </>
                  )}
                  <Field
                    label="Giờ quan sát tại Việt Nam"
                    name="observedAt"
                    type="datetime-local"
                    step={1}
                    required
                  />
                  <Field label="Căn cứ" name="basis" maxLength={1000} required />
                  <Options
                    label="Nguồn bằng chứng"
                    name="sourceLabel"
                    values={{ EXTERNAL_RECORDED: 'Đã ghi nhận bên ngoài', SIMULATED: 'Mô phỏng' }}
                  />
                  <CleanFileSelection files={files.data} />
                </>
              )}
              <div className="flex gap-2">
                <Button
                  type="submit"
                  size="sm"
                  isLoading={send.isPending}
                  disabled={
                    action === 'SUBMIT' && (!contact.data || contact.isFetching || contact.isError)
                  }
                >
                  Xác nhận
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setAction(undefined)}>
                  Quay lại
                </Button>
              </div>
            </fieldset>
          </form>
        )}
      </div>
    </div>
  );
}
