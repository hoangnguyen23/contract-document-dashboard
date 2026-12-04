import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CursorPager } from '@/components/common/CursorPager';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { usePages } from '@/hooks/usePages';
import { contractApi } from '@/lib/businessApi';
import { useIntentKey } from '@/features/approvals/useIntentKey';
import type { Contract, StoredFile } from '@/types/business';
import {
  createIncident,
  dateInput,
  dateLabel,
  incidentKinds,
  isId,
  type Incident,
  type IncidentCreate,
} from '@/features/obligations/operationsApi';
import {
  EvidenceLibrary,
  ErrorText,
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
} from '@/features/obligations/OperationEvidence';
import {
  CommandPanel,
  OperationsPage,
  TextField,
  requireText,
} from '@/features/obligations/OperationsPage';

const actions: Record<string, string> = {
  VERIFY: 'Xác minh tiếp nhận',
  SUBMIT_RESOLUTION: 'Nộp phương án xử lý',
  RESOLVE: 'Xác nhận đã giải quyết',
  CLOSE: 'Đóng sự cố',
};
const triggers = {
  VERIFICATION_CONFIRMED: 'Xác minh của kiểm soát viên',
  NOTICE_RECEIVED: 'Nhận thông báo theo điều khoản',
};

function IncidentIntake({
  contract,
  onCreated,
}: {
  contract: Contract;
  onCreated: (record: Incident) => void;
}) {
  const client = useQueryClient();
  const intent = useIntentKey();
  const [validation, setValidation] = useState<unknown>();
  const [kind, setKind] = useState<IncidentCreate['kind']>('CONTRACT_PERFORMANCE');
  const [trigger, setTrigger] = useState<Incident['remediationTrigger']>(null);
  const source = { kind: 'CONTRACT' as const, id: contract.id, branchId: contract.branchId };
  const evidence = useOperationEvidence(source, contract.id);
  const mutation = useMutation({
    mutationFn: (body: IncidentCreate) => createIncident(body, intent.keyFor(body)),
    onSuccess: (record) => {
      intent.clear();
      client.setQueryData(['branch-work-detail', 'incidents', record.id], record);
      void client.invalidateQueries({ queryKey: ['branch-work-list', 'incidents'] });
      onCreated(record);
    },
  });
  const complaint = kind === 'PAYMENT_COMPLAINT_REFERENCE';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    setValidation(undefined);
    try {
      const fields = new FormData(event.currentTarget);
      const receivedAt = dateInput(formText(fields, 'receivedAt'));
      const externalReference = formText(fields, 'reference') || null;
      const externalDueText = formText(fields, 'externalDueAt');
      const externalDueAt = externalDueText ? dateInput(externalDueText) : null;
      const externalRuleBasis = formText(fields, 'externalRuleBasis') || null;
      if (complaint && (!externalReference || !externalDueAt || !externalRuleBasis))
        throw new Error('Khiếu nại thanh toán cần mã tham chiếu, hạn và căn cứ bên ngoài.');
      if (!!externalDueAt !== !!externalRuleBasis)
        throw new Error('Hạn bên ngoài và căn cứ phải được nhập cùng nhau.');
      if (externalDueAt && externalDueAt < receivedAt)
        throw new Error('Hạn bên ngoài phải bằng hoặc sau thời điểm tiếp nhận.');
      mutation.mutate({
        contractId: contract.id,
        kind,
        receivedAt,
        summary: requireText(fields, 'summary', 'tóm tắt sự cố'),
        receiptEvidenceFileIds: getFileIds(fields, 'receipt'),
        externalReference,
        externalDueAt,
        externalRuleBasis,
        remediationTrigger: trigger,
        durationHours: trigger ? 48 : null,
        blockingResume: fields.get('blockingResume') === 'on',
      });
    } catch (err) {
      setValidation(err);
    }
  }
  const files = eligibleFiles(evidence.files);
  return (
    <div className="space-y-4">
      <p className="break-all text-sm">
        Bằng chứng tiếp nhận cần được tải vào hợp đồng {contract.id} và ở trạng thái CLEAN trước khi ghi
        nhận sự cố.
      </p>
      <EvidenceLibrary {...evidence} source={source} canUpload />
      <form onSubmit={submit} className="space-y-3">
        <fieldset disabled={mutation.isPending} className="space-y-3">
          <label className="block text-sm">
            Loại sự cố
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as IncidentCreate['kind'])}
              className={controlClass}
            >
              {Object.entries(incidentKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <TextField name="summary" label="Tóm tắt sự cố" max={2000} />
          <label className="block text-sm">
            Thời điểm tiếp nhận (giờ Việt Nam)
            <input name="receivedAt" type="datetime-local" step="1" required className={controlClass} />
          </label>
          <FilePicker field="receipt" label="Chứng cứ tiếp nhận" files={files} />
          <details
            open={complaint || undefined}
            className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
          >
            <summary className="cursor-pointer font-medium">
              Thông tin bên ngoài {complaint ? '(bắt buộc)' : '(nếu có)'}
            </summary>
            <label className="block text-sm">
              Mã tham chiếu
              <input name="reference" maxLength={200} required={complaint} className={controlClass} />
            </label>
            <label className="block text-sm">
              Hạn bên ngoài (giờ Việt Nam)
              <input
                name="externalDueAt"
                type="datetime-local"
                required={complaint}
                className={controlClass}
              />
            </label>
            <label className="block text-sm">
              Căn cứ hạn bên ngoài
              <textarea
                name="externalRuleBasis"
                maxLength={1000}
                required={complaint}
                className={controlClass}
              />
            </label>
          </details>
          <label className="block text-sm">
            Mốc kích hoạt nghĩa vụ khắc phục
            <select
              className={controlClass}
              value={trigger ?? ''}
              onChange={(event) =>
                setTrigger((event.target.value as Incident['remediationTrigger']) || null)
              }
            >
              <option value="">Không thiết lập nghĩa vụ khắc phục</option>
              {Object.entries(triggers).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {trigger && (
            <p className="text-sm">
              Hệ thống hiện hỗ trợ hạn khắc phục 48 giờ kể từ mốc được xác minh.
            </p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="blockingResume" />
            Chặn khôi phục dịch vụ đến khi giải quyết sự cố
          </label>
        </fieldset>
        <ErrorText error={validation ?? mutation.error} />
        <Button type="submit" size="sm" isLoading={mutation.isPending} disabled={files.length === 0}>
          Ghi nhận sự cố
        </Button>
      </form>
    </div>
  );
}

function CreateIncidentPanel({
  initialContract,
  onCreated,
}: {
  initialContract: string;
  onCreated: (record: Incident) => void;
}) {
  const { user } = useAuth();
  const pages = usePages();
  const [selection, setSelection] = useState(isId(initialContract) ? initialContract : '');
  const [id, setId] = useState(selection);
  const contracts = useQuery({
    queryKey: ['incident-intake-contracts', user?.id, pages.cursor],
    queryFn: () => contractApi.list(pages.cursor ? { cursor: pages.cursor } : undefined),
    enabled: !id,
    retry: false,
  });
  const contract = useQuery({
    queryKey: ['incident-intake-contract', id],
    queryFn: () => contractApi.getById(id),
    enabled: isId(id),
    retry: false,
  });
  const selected = contract.data;
  const eligible = selected?.currentVersion && selected.assignedMakerId === user?.id;
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <h2 className="text-lg font-semibold">Tiếp nhận sự cố hoặc khiếu nại</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setId(selection.trim());
        }}
      >
        <label className="min-w-0 grow text-sm">
          Mã hợp đồng nguồn
          <input
            value={selection}
            required
            className={controlClass}
            onChange={(event) => setSelection(event.target.value)}
          />
        </label>
        <Button
          type="submit"
          size="sm"
          disabled={!isId(selection.trim())}
          isLoading={contract.isFetching}
        >
          Tra hợp đồng
        </Button>
        {id && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setId('');
              setSelection('');
            }}
          >
            Chọn từ danh sách
          </Button>
        )}
      </form>
      {!id && (
        <>
          <ErrorText error={contracts.error} />
          {contracts.isLoading && <p role="status">Đang tải hợp đồng…</p>}
          {contracts.data?.items
            .filter((record) => record.currentVersion && record.assignedMakerId === user?.id)
            .map((record) => (
              <Button
                key={record.id}
                type="button"
                size="sm"
                variant="outline"
                className="mr-2 mb-2 max-w-full break-all"
                onClick={() => {
                  setSelection(record.id);
                  setId(record.id);
                }}
              >
                {record.id}
              </Button>
            ))}
          {contracts.data &&
            !contracts.data.items.some(
              (record) => record.currentVersion && record.assignedMakerId === user?.id
            ) && (
              <p className="text-sm text-slate-500">
                Trang này chưa có hợp đồng được giao có phiên bản hiệu lực hoặc lịch sử thực.
              </p>
            )}
          <CursorPager
            pages={pages}
            next={contracts.data?.nextCursor}
            busy={contracts.isFetching}
            local={false}
          />
        </>
      )}
      <ErrorText error={contract.error} />
      {id && contract.isLoading && <p role="status">Đang đọc hợp đồng…</p>}
      {selected && !eligible && (
        <p role="alert">
          Cần hợp đồng có phiên bản hiệu lực hoặc lịch sử thực và đang được giao cho bạn.
        </p>
      )}
      {selected && eligible && (
        <IncidentIntake key={selected.id} contract={selected} onCreated={onCreated} />
      )}
    </section>
  );
}

function IncidentFields({
  action,
  record,
  files,
  actorId,
}: {
  action: string;
  record: Incident;
  files: StoredFile[];
  actorId?: string;
}) {
  const independent = eligibleFiles(files, actorId);
  switch (action) {
    case 'VERIFY':
      return (
        <>
          <TextField name="reason" label="Căn cứ xác minh" />
          {record.remediationTrigger === 'NOTICE_RECEIVED' && (
            <label className="block text-sm">
              Mốc thực nhận thông báo (giờ Việt Nam)
              <input
                type="datetime-local"
                name="triggerAt"
                step="1"
                required
                className={controlClass}
              />
            </label>
          )}
          {record.remediationTrigger === 'VERIFICATION_CONFIRMED' && (
            <p className="text-sm">Máy chủ sẽ ghi thời điểm xác minh làm mốc khắc phục.</p>
          )}
          <FilePicker
            field="trigger"
            label="Chứng cứ tiếp nhận hoặc mốc kích hoạt do người khác cung cấp"
            files={independent}
            initial={record.receiptEvidenceFileIds}
          />
        </>
      );
    case 'SUBMIT_RESOLUTION':
      return (
        <>
          <TextField name="summary" label="Kết quả và phương án xử lý" />
          <FilePicker
            field="evidence"
            label="Chứng cứ xử lý"
            files={eligibleFiles(files)}
            initial={record.resolutionEvidenceFileIds}
          />
        </>
      );
    case 'RESOLVE':
      return (
        <>
          <TextField name="reason" label="Căn cứ xác nhận kết quả" />
          <FilePicker
            field="evidence"
            label="Chứng cứ xác nhận do người khác cung cấp"
            files={independent}
            initial={record.resolutionEvidenceFileIds}
          />
          {record.kind === 'PAYMENT_COMPLAINT_REFERENCE' ? (
            <ReceiptFields
              prefix="external"
              title="Xác nhận bên ngoài về khiếu nại"
              files={independent}
            />
          ) : (
            <OptionalIncidentReceipt files={independent} />
          )}
        </>
      );
    case 'CLOSE':
      return <TextField name="reason" label="Lý do đóng sự cố" />;
    default:
      return null;
  }
}

function OptionalIncidentReceipt({ files }: { files: StoredFile[] }) {
  const [include, setInclude] = useState(false);
  return (
    <div>
      <label className="flex gap-2 text-sm">
        <input
          type="checkbox"
          name="includeExternal"
          checked={include}
          onChange={(event) => setInclude(event.target.checked)}
        />{' '}
        Ghi nhận thêm xác nhận bên ngoài
      </label>
      {include && <ReceiptFields prefix="external" title="Xác nhận bên ngoài" files={files} />}
    </div>
  );
}

function incidentCommand(record: Incident, action: string, form: FormData): Record<string, unknown> {
  switch (action) {
    case 'VERIFY':
      return {
        action,
        reason: requireText(form, 'reason', 'căn cứ xác minh'),
        triggerAt:
          record.remediationTrigger === 'NOTICE_RECEIVED'
            ? dateInput(formText(form, 'triggerAt'))
            : null,
        triggerEvidenceFileIds: getFileIds(form, 'trigger'),
      };
    case 'SUBMIT_RESOLUTION':
      return {
        action,
        summary: requireText(form, 'summary', 'phương án xử lý'),
        evidenceFileIds: getFileIds(form, 'evidence'),
      };
    case 'RESOLVE':
      return {
        action,
        reason: requireText(form, 'reason', 'căn cứ xác nhận'),
        evidenceFileIds: getFileIds(form, 'evidence'),
        externalComplaintConfirmation:
          record.kind === 'PAYMENT_COMPLAINT_REFERENCE' || form.get('includeExternal') === 'on'
            ? readReceipt(form, 'external')
            : null,
      };
    case 'CLOSE':
      return { action, reason: requireText(form, 'reason', 'lý do đóng sự cố') };
    default:
      throw new Error('Thao tác sự cố không hợp lệ.');
  }
}

function IncidentDetail({ record }: { record: Incident }) {
  const { user } = useAuth();
  const source = { kind: 'INCIDENT' as const, id: record.id, branchId: record.branchId };
  const evidence = useOperationEvidence(source, record.contractId);
  const canUpload =
    record.state !== 'CLOSED' &&
    !!user &&
    (user.roles.some((role) => ['CHECKER', 'DATA_OFFICER'].includes(role)) ||
      (user.roles.includes('MAKER') && record.allowedActions.includes('SUBMIT_RESOLUTION')));
  return (
    <div className="space-y-4">
      <p className="whitespace-pre-wrap break-words text-sm">{record.summary}</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-semibold">Tiếp nhận</dt>
          <dd>{dateLabel(record.receivedAt)}</dd>
        </div>
        <div>
          <dt className="font-semibold">Hạn bên ngoài</dt>
          <dd>{dateLabel(record.externalDueAt)}</dd>
        </div>
        <div>
          <dt className="font-semibold">Tham chiếu bên ngoài</dt>
          <dd className="break-all">{record.externalReference ?? '—'}</dd>
        </div>
        <div>
          <dt className="font-semibold">Căn cứ hạn</dt>
          <dd className="whitespace-pre-wrap break-words">{record.externalRuleBasis ?? '—'}</dd>
        </div>
        <div>
          <dt className="font-semibold">Kích hoạt khắc phục</dt>
          <dd>
            {record.remediationTrigger
              ? triggers[record.remediationTrigger] + ' · ' + record.durationHours + ' giờ'
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Chặn khôi phục dịch vụ</dt>
          <dd>{record.blockingResume ? 'Có' : 'Không'}</dd>
        </div>
        <div>
          <dt className="font-semibold">Chứng cứ tiếp nhận</dt>
          <dd>
            <FileReferences ids={record.receiptEvidenceFileIds} />
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Chứng cứ giải quyết</dt>
          <dd>
            <FileReferences ids={record.resolutionEvidenceFileIds} />
          </dd>
        </div>
      </dl>
      {record.obligationId && (
        <Link
          className="break-all text-indigo-700 underline dark:text-indigo-300"
          to={'/obligations?contractId=' + record.contractId + '&id=' + record.obligationId}
        >
          Mở nghĩa vụ khắc phục
        </Link>
      )}
      {record.externalComplaintConfirmation && (
        <section className="space-y-2 text-sm">
          <h3 className="font-semibold">Xác nhận bên ngoài về kết quả</h3>
          <ul>
            <ReceiptSummary receipt={record.externalComplaintConfirmation} />
          </ul>
        </section>
      )}
      <EvidenceLibrary {...evidence} source={source} canUpload={canUpload} />
      <CommandPanel
        collection="incidents"
        record={record}
        labels={actions}
        fields={(action) => (
          <IncidentFields action={action} record={record} files={evidence.files} actorId={user?.id} />
        )}
        makeBody={(action, form) => incidentCommand(record, action, form)}
      />
    </div>
  );
}

export function IncidentsPage() {
  const { user } = useAuth();
  return (
    <OperationsPage<Incident>
      collection="incidents"
      title="Sự cố và khiếu nại"
      typeField="kind"
      typeOptions={incidentKinds}
      states={['OPEN', 'VERIFIED', 'REMEDIATION', 'RESOLVED', 'CLOSED']}
      label={(record) => incidentKinds[record.kind]}
      renderSummary={(record) => (
        <small className="mt-1 line-clamp-2 break-words">
          Tiếp nhận {dateLabel(record.receivedAt)} · {record.summary}
        </small>
      )}
      renderDetail={(record) => <IncidentDetail key={record.id} record={record} />}
      create={
        user?.roles.includes('MAKER')
          ? (contractId, onCreated) => (
              <CreateIncidentPanel initialContract={contractId} onCreated={onCreated} />
            )
          : undefined
      }
    />
  );
}
