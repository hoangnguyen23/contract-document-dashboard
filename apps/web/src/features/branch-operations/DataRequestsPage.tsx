import { useSourceFiles } from './useSourceFiles';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import { usePages } from '@/hooks/usePages';
import { CursorPager } from '@/components/common/CursorPager';
import type { Contact, Relationship, StoredFile } from '@/types/business';
import { useIntentKey } from '../approvals/useIntentKey';
import { Field, Options, QueryState, SourceLink, linkStyle, panelStyle } from './OperationFields';
import { CleanFileSelection, SourceFiles } from './SourceFiles';
import {
  displayTime,
  getResource,
  isUuid,
  listResources,
  writeResource,
  type Versioned,
} from './operations';

const requestTypes = {
  ACCESS: 'Cung cấp bản sao đã che',
  CORRECTION: 'Chỉnh metadata hiện tại',
  ERASURE: 'Xem xét xử lý dữ liệu',
};
const states = {
  OPEN: 'Mới tiếp nhận',
  IN_REVIEW: 'Đang thẩm tra',
  DECIDED: 'Đã quyết định',
  EXECUTED: 'Đã thực hiện',
  REJECTED: 'Đã từ chối',
};
const commands = {
  START_REVIEW: 'Tiếp nhận thẩm tra',
  DECIDE: 'Ghi quyết định',
  REJECT: 'Từ chối yêu cầu',
  EXECUTE: 'Thực hiện quyết định đã duyệt',
  PLACE_HOLD: 'Đặt lệnh giữ',
  RELEASE_HOLD: 'Giải tỏa lệnh giữ',
};
type Action = keyof typeof commands;
interface ManifestRecord {
  action: string;
  recordId: string;
  recordClass: string;
  expectedRecordVersion: number;
  correction: Contact | null;
  replacementFileId: string | null;
  holdId: string | null;
  reason: string;
}
interface DataRequest extends Versioned {
  branchId: string;
  purpose: string;
  subjectReference: string;
  requestType: keyof typeof requestTypes;
  state: keyof typeof states;
  recordIds: string[];
  decision: string | null;
  decisionBasis: string | null;
  decisionBy: string | null;
  jobId: string | null;
  manifest: {
    hash: string;
    version: number;
    purpose: string;
    basis: string;
    records: ManifestRecord[];
  } | null;
  holds: {
    id: string;
    recordIds: string[];
    reason: string;
    placedBy: string;
    placedAt: string;
    releasedBy: string | null;
    releasedAt: string | null;
  }[];
}

type ResolvedRecord =
  { kind: 'FILE'; value: StoredFile } | { kind: 'RELATIONSHIP'; value: Relationship };

async function readRecord(id: string, signal: AbortSignal): Promise<ResolvedRecord> {
  try {
    return { kind: 'FILE', value: await getResource<StoredFile>('/files/' + id, signal) };
  } catch (error) {
    if ((error as { status?: number })?.status !== 404) throw error;
    return {
      kind: 'RELATIONSHIP',
      value: await getResource<Relationship>('/relationships/' + id, signal),
    };
  }
}

function canonical(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value.normalize('NFC'));
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(record)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonical(record[key]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value);
}

async function manifestHash(value: unknown) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function CreateRequest({
  onCreated,
  initialRecord,
}: {
  onCreated: (request: DataRequest) => void;
  initialRecord: string;
}) {
  const { user } = useAuth();
  const { showApiError } = useToast();
  const intent = useIntentKey();
  const [items, setItems] = useState<ResolvedRecord[]>([]);
  const [lookupId, setLookupId] = useState(initialRecord);
  const [resolvedId, setResolvedId] = useState('');
  const lookup = useQuery({
    queryKey: ['privacy-record', resolvedId],
    enabled: isUuid(resolvedId),
    queryFn: ({ signal }) => readRecord(resolvedId, signal),
    retry: false,
  });
  const create = useMutation({
    mutationFn: (body: unknown) =>
      writeResource<DataRequest>('post', '/data-requests', body, intent.keyFor(body)),
    onSuccess: onCreated,
    onError: (error) => showApiError(error),
  });
  return (
    <section className={panelStyle}>
      <h2 className="text-lg font-semibold">Tiếp nhận yêu cầu dữ liệu</h2>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (isUuid(lookupId)) setResolvedId(lookupId);
        }}
      >
        <Field
          label="Mã tệp hoặc quan hệ khách hàng"
          value={lookupId}
          required
          onChange={(event) => setLookupId(event.target.value.trim())}
          name="recordLookup"
        />
        <Button type="submit" size="sm" disabled={!isUuid(lookupId)}>
          Tra cứu
        </Button>
      </form>
      {resolvedId && (
        <QueryState query={lookup}>
          {lookup.data && (
            <div className="space-y-2">
              <SourceLink kind={lookup.data.kind} id={resolvedId}>
                {lookup.data.kind === 'FILE'
                  ? lookup.data.value.filename
                  : lookup.data.value.confirmedContact.personName}
              </SourceLink>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={
                  items.some((item) => item.value.id === resolvedId) ||
                  items.length >= 100 ||
                  (items.length > 0 && items[0].value.branchId !== lookup.data.value.branchId)
                }
                onClick={() => {
                  if (lookup.data) setItems((prev) => [...prev, lookup.data!]);
                }}
              >
                Thêm bản ghi
              </Button>
              {items.length > 0 && items[0].value.branchId !== lookup.data.value.branchId && (
                <p>Mỗi yêu cầu chỉ chứa bản ghi thuộc cùng chi nhánh.</p>
              )}
            </div>
          )}
        </QueryState>
      )}
      <ul className="space-y-1">
        {items.map((record) => (
          <li key={record.value.id}>
            <SourceLink kind={record.kind} id={record.value.id}>
              {record.kind === 'FILE'
                ? record.value.filename
                : record.value.confirmedContact.personName}
            </SourceLink>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setItems(items.filter((item) => item.value.id !== record.value.id))}
            >
              Bỏ chọn
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!items.length || create.isPending) return;
          const form = new FormData(event.currentTarget);
          const branchId = items[0].value.branchId;
          if (!user?.branchIds.includes(branchId)) return;
          create.mutate({
            branchId,
            recordIds: items.map((item) => item.value.id),
            requestType: form.get('requestType'),
            subjectReference: String(form.get('subjectReference') ?? '').trim(),
            purpose: String(form.get('purpose') ?? '').trim(),
          });
        }}
      >
        <Options label="Loại yêu cầu" name="requestType" values={requestTypes} />
        <Field label="Mã tham chiếu chủ thể" name="subjectReference" maxLength={200} required />
        <Field label="Mục đích xử lý" name="purpose" maxLength={500} required />
        <Button type="submit" size="sm" disabled={!items.length} isLoading={create.isPending}>
          Tiếp nhận
        </Button>
      </form>
    </section>
  );
}

function recordClass(file: StoredFile) {
  if (file.purpose === 'IDENTITY_IMAGE') return 'DEMO_ID_COPY';
  return [
    'SERVICE_APPLICATION',
    'CORPORATE_ID',
    'REPRESENTATION_BASIS',
    'SERVICE_TERMS',
    'SIGNING_COPY',
  ].includes(file.purpose)
    ? 'DEMO_AGREEMENT'
    : 'DEMO_OPERATION';
}

function RecordDecision({
  record,
  requestType,
  documents,
}: {
  record: ResolvedRecord;
  requestType: DataRequest['requestType'];
  documents: StoredFile[];
}) {
  const [included, setIncluded] = useState(false);
  const id = record.value.id;
  const [operation, setOperation] = useState(
    requestType === 'CORRECTION'
      ? 'CORRECT_CURRENT_METADATA'
      : requestType === 'ACCESS'
        ? 'PROVIDE_REDACTED_COPY'
        : 'REDACT'
  );
  const compatible =
    requestType === 'CORRECTION' ? record.kind === 'RELATIONSHIP' : record.kind === 'FILE';
  return (
    <div className={panelStyle}>
      <label className="flex gap-2">
        <input
          type="checkbox"
          value={id}
          name="included"
          checked={included}
          disabled={!compatible}
          onChange={(event) => setIncluded(event.target.checked)}
        />
        {record.kind === 'FILE' ? record.value.filename : record.value.confirmedContact.personName} · v
        {record.value.version}
      </label>
      <SourceLink kind={record.kind} id={id} />
      {included && (
        <>
          <input type="hidden" name={id + '-action'} value={operation} />
          {requestType === 'ERASURE' && (
            <label className="block">
              Hình thức xử lý
              <select
                className="ml-2"
                value={operation}
                onChange={(event) => setOperation(event.target.value)}
              >
                <option value="REDACT">Che dữ liệu</option>
                <option value="DELETE_BYTES">Xóa byte theo quyết định</option>
              </select>
            </label>
          )}
          <Field name={id + '-reason'} label="Căn cứ cho bản ghi này" required maxLength={1000} />
          {record.kind === 'RELATIONSHIP' && (
            <>
              <p>
                Dùng đúng liên hệ đã xác minh qua yêu cầu sửa liên hệ.{' '}
                <Link className={linkStyle} to="/customers?section=contact-requests">
                  Mở yêu cầu liên hệ
                </Link>
              </p>
              <p>
                {record.value.confirmedContact.personName} · {record.value.confirmedContact.roleLabel}
              </p>
              <p>
                {record.value.confirmedContact.email} · {record.value.confirmedContact.phone}
              </p>
            </>
          )}
          {(operation === 'REDACT' || operation === 'PROVIDE_REDACTED_COPY') && (
            <CleanFileSelection
              files={documents}
              name={id + '-replacement'}
              single
              label="Bản sao đã che được rà soát"
            />
          )}
        </>
      )}
    </div>
  );
}

function RequestDetails({
  request,
  afterWrite,
}: {
  request: DataRequest;
  afterWrite: (next: DataRequest) => void;
}) {
  const { user } = useAuth();
  const { showApiError } = useToast();
  const [action, setAction] = useState<Action>();
  const preparing = useRef(false);
  const [decision, setDecision] = useState('');
  const documents = useSourceFiles('DATA_REQUEST', request.id);
  const records = useQueries({
    queries: request.recordIds.map((recordId) => ({
      queryKey: ['privacy-decision-record', request.id, request.version, recordId],
      queryFn: ({ signal }: { signal: AbortSignal }) => readRecord(recordId, signal),
      enabled: action === 'DECIDE',
      retry: false,
    })),
  });
  const intent = useIntentKey();
  const send = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      writeResource<DataRequest>(
        'post',
        '/data-requests/' + request.id + '/commands',
        body,
        intent.keyFor(request.id, request.version, body),
        request.version
      ),
    onSuccess: afterWrite,
    onError: (error) => showApiError(error),
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || send.isPending || preparing.current || !request.allowedActions.includes(action))
      return;
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? '').trim();
    const reason = read('reason');
    if (!reason) return;
    const body: Record<string, unknown> = { action, reason };
    if (action === 'PLACE_HOLD' || action === 'RELEASE_HOLD') {
      const basisFileIds = form.getAll('fileIds').map(String);
      if (basisFileIds.length < 1 || basisFileIds.length > 20)
        throw new Error('Chọn từ 1 đến 20 tệp căn cứ.');
      body.basisFileIds = basisFileIds;
      if (action === 'PLACE_HOLD') {
        const recordIds = form.getAll('holdRecords').map(String);
        if (!recordIds.length) throw new Error('Chọn bản ghi cần đặt lệnh giữ.');
        body.recordIds = recordIds;
      } else body.holdId = read('holdId');
    }
    if (action === 'EXECUTE') {
      if (!request.manifest || !form.has('confirmManifest'))
        throw new Error('Xác nhận danh sách đã được duyệt.');
      body.manifestHash = request.manifest.hash;
      body.manifestVersion = request.manifest.version;
    }
    if (action === 'DECIDE') {
      const basis = read('basis');
      body.basis = basis;
      body.decision = decision;
      body.manifest = null;
      if (decision === 'ALLOW' || decision === 'PARTIAL') {
        if (basis.length > 1000) throw new Error('Căn cứ trong danh sách xử lý tối đa 1000 ký tự.');
        const included = new Set(form.getAll('included').map(String));
        const chosenRecords: ManifestRecord[] = [];
        for (const { data: record } of records) {
          if (!record || !included.has(record.value.id)) continue;
          const id = record.value.id;
          const correction = record.kind === 'RELATIONSHIP' ? record.value.confirmedContact : null;
          const entry: ManifestRecord = {
            action: read(id + '-action'),
            recordId: id,
            recordClass: record.kind === 'FILE' ? recordClass(record.value) : 'DEMO_OPERATION',
            expectedRecordVersion: record.value.version,
            correction,
            replacementFileId: read(id + '-replacement') || null,
            holdId: null,
            reason: read(id + '-reason'),
          };
          if (
            !entry.reason ||
            (['REDACT', 'PROVIDE_REDACTED_COPY'].includes(entry.action) && !entry.replacementFileId)
          )
            throw new Error('Bổ sung căn cứ và bản sao đã che cho bản ghi đã chọn.');
          chosenRecords.push(entry);
        }
        if (
          !chosenRecords.length ||
          (decision === 'ALLOW' && chosenRecords.length !== request.recordIds.length)
        )
          throw new Error(
            'Phê duyệt toàn bộ cần đủ bản ghi. Phê duyệt một phần cần ít nhất một bản ghi.'
          );
        const manifest = { version: 1, purpose: request.purpose, basis, records: chosenRecords };
        preparing.current = true;
        try {
          body.manifest = { ...manifest, hash: await manifestHash(manifest) };
          await send.mutateAsync(body).catch(() => undefined);
        } finally {
          preparing.current = false;
        }
        return;
      }
    }
    send.mutate(body);
  }
  const activeHolds = Object.fromEntries(
    request.holds
      .filter(
        (hold) =>
          !hold.releasedAt &&
          hold.placedBy !== user?.id &&
          hold.recordIds.every((id) => request.recordIds.includes(id))
      )
      .map((hold) => [hold.id, hold.reason + ' · ' + hold.id.slice(0, 8)])
  );
  return (
    <section className={panelStyle}>
      <h2 className="text-lg font-semibold">
        {request.subjectReference} · {states[request.state]}
      </h2>
      <p>
        {requestTypes[request.requestType]} · {request.purpose}
      </p>
      <p>
        Bản ghi {request.recordIds.join(', ')} · v{request.version}
      </p>
      {request.decision && (
        <p>
          Quyết định {request.decision} · {request.decisionBasis} · {request.decisionBy}
        </p>
      )}
      {request.jobId && (
        <Link className={linkStyle} to={'/jobs?id=' + request.jobId}>
          Theo dõi xử lý dữ liệu
        </Link>
      )}
      {request.manifest && (
        <details>
          <summary className="cursor-pointer font-semibold">Danh sách được duyệt</summary>
          <p className="break-all">
            v{request.manifest.version} · SHA-256 {request.manifest.hash}
          </p>
          <ul>
            {request.manifest.records.map((entry) => (
              <li key={entry.recordId}>
                <SourceLink kind={entry.correction ? 'RELATIONSHIP' : 'FILE'} id={entry.recordId} /> ·{' '}
                {entry.action} · {entry.reason}
                {entry.replacementFileId && (
                  <p>
                    Bản sao <SourceLink kind="FILE" id={entry.replacementFileId} />
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {request.holds.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">Lịch sử lệnh giữ</summary>
          <ul>
            {request.holds.map((hold) => (
              <li key={hold.id} className="break-all">
                {hold.reason} · Đặt {displayTime(hold.placedAt)} bởi {hold.placedBy} ·{' '}
                {hold.releasedAt
                  ? 'Giải tỏa ' + displayTime(hold.releasedAt) + ' bởi ' + hold.releasedBy
                  : 'Đang giữ'}
              </li>
            ))}
          </ul>
        </details>
      )}
      <SourceFiles
        kind="DATA_REQUEST"
        id={request.id}
        branchId={request.branchId}
        purpose="DATA_BASIS"
        uploadAllowed={
          !!user?.roles.some((role) => role === 'MAKER' || role === 'DATA_OFFICER') &&
          !['REJECTED', 'EXECUTED'].includes(request.state)
        }
      />
      <div className="flex flex-wrap gap-2">
        {(Object.keys(commands) as Action[])
          .filter((a) => request.allowedActions.includes(a))
          .map((a) => (
            <Button
              type="button"
              key={a}
              variant="outline"
              size="sm"
              disabled={send.isPending}
              onClick={() => {
                setAction(a);
                setDecision('');
              }}
            >
              {commands[a]}
            </Button>
          ))}
      </div>
      {request.blockedActions.map((item) => (
        <p key={item.action}>
          {commands[item.action as Action] ?? item.action} · {item.reason}
        </p>
      ))}
      {action && (
        <form
          key={action}
          className="space-y-3"
          onSubmit={(event) => void submit(event).catch(showApiError)}
        >
          <h3 className="font-semibold">
            {commands[action]} · v{request.version}
          </h3>
          <Field label="Lý do" name="reason" maxLength={1000} required />
          {(action === 'PLACE_HOLD' || action === 'RELEASE_HOLD') && (
            <CleanFileSelection files={documents.data} />
          )}
          {action === 'PLACE_HOLD' && (
            <div>
              {request.recordIds.map((id) => (
                <label key={id} className="block">
                  <input type="checkbox" name="holdRecords" value={id} /> {id}
                </label>
              ))}
            </div>
          )}
          {action === 'RELEASE_HOLD' && (
            <Options name="holdId" label="Lệnh đang giữ" values={activeHolds} />
          )}
          {action === 'EXECUTE' && (
            <label className="block">
              <input type="checkbox" name="confirmManifest" required /> Tôi xác nhận xử lý đúng danh
              sách đã được duyệt.
            </label>
          )}
          {action === 'DECIDE' && (
            <>
              <label className="block">
                Quyết định
                <select
                  className="ml-2 rounded border"
                  value={decision}
                  required
                  onChange={(event) => setDecision(event.target.value)}
                >
                  <option value="">Chọn quyết định</option>
                  <option value="ALLOW">Chấp thuận</option>
                  <option value="PARTIAL">Chấp thuận một phần</option>
                  <option value="DEFER">Hoãn</option>
                  <option value="REFUSE">Từ chối</option>
                </select>
              </label>
              <Field
                label="Căn cứ quyết định"
                name="basis"
                required
                maxLength={decision === 'ALLOW' || decision === 'PARTIAL' ? 1000 : 2000}
              />
              {['ALLOW', 'PARTIAL'].includes(decision) &&
                records.map((query, index) => (
                  <QueryState query={query} key={request.recordIds[index]}>
                    {query.data && (
                      <RecordDecision
                        requestType={request.requestType}
                        record={query.data}
                        documents={documents.data ?? []}
                      />
                    )}
                  </QueryState>
                ))}
            </>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" isLoading={send.isPending}>
              Xác nhận
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setAction(undefined)}>
              Quay lại
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

export function DataRequestsPage() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const { success } = useToast();
  const [params, setParams] = useSearchParams();
  const canCreate = !!user?.roles.some((role) => role === 'MAKER' || role === 'DATA_OFFICER');
  const [creating, setCreating] = useState(params.has('recordId'));
  const id = params.get('id') ?? '';
  const initialRecord = params.get('recordId') ?? '';
  const state = params.get('state') ?? '';
  const type = params.get('requestType') ?? '';
  const pages = usePages();
  const list = useQuery({
    queryKey: ['data-requests', state, type, pages.cursor],
    queryFn: ({ signal }) =>
      listResources<DataRequest>(
        '/data-requests',
        { state: state || undefined, requestType: type || undefined, cursor: pages.cursor },
        signal
      ),
    retry: false,
  });
  const detail = useQuery({
    queryKey: ['data-request', id],
    queryFn: ({ signal }) => getResource<DataRequest>('/data-requests/' + id, signal),
    enabled: isUuid(id),
    retry: false,
    refetchInterval: (q) => (q.state.data?.state === 'DECIDED' && q.state.data.jobId ? 6500 : false),
  });
  function afterWrite(next: DataRequest) {
    cache.setQueryData(['data-request', next.id], next);
    void cache.invalidateQueries({ queryKey: ['data-requests'] });
    void cache.invalidateQueries({ queryKey: ['branch-jobs'] });
    setCreating(false);
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.set('id', next.id);
      updated.delete('recordId');
      return updated;
    });
    success('Đã lưu yêu cầu', states[next.state]);
  }
  return (
    <div className="space-y-4 text-sm">
      <h1 className="text-2xl font-semibold">Yêu cầu dữ liệu</h1>
      {canCreate && (
        <Button type="button" size="sm" onClick={() => setCreating(!creating)}>
          {creating ? 'Đóng biểu mẫu' : 'Tiếp nhận yêu cầu'}
        </Button>
      )}
      {creating && canCreate && <CreateRequest initialRecord={initialRecord} onCreated={afterWrite} />}
      {id &&
        (isUuid(id) ? (
          <QueryState query={detail}>
            {detail.data && (
              <RequestDetails
                key={detail.data.id + ':' + detail.data.version}
                request={detail.data}
                afterWrite={afterWrite}
              />
            )}
          </QueryState>
        ) : (
          <p role="alert">Mã yêu cầu không hợp lệ.</p>
        ))}
      <form
        className={panelStyle}
        key={state + type}
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const next = new URLSearchParams(params);
          for (const name of ['state', 'requestType']) {
            const value = String(form.get(name) ?? '');
            if (value) next.set(name, value);
            else next.delete(name);
          }
          pages.first();
          setParams(next);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Options label="Trạng thái" name="state" values={states} defaultValue={state} allowEmpty />
          <Options
            label="Loại yêu cầu"
            name="requestType"
            values={requestTypes}
            defaultValue={type}
            allowEmpty
          />
        </div>
        <Button type="submit" size="sm">
          Áp dụng bộ lọc
        </Button>
      </form>
      <QueryState query={list}>
        {list.data && (
          <div className={panelStyle}>
            {!list.data.items.length && <p>Chưa có yêu cầu phù hợp.</p>}
            <ul className="space-y-3">
              {list.data.items.map((item) => (
                <li key={item.id}>
                  <Link
                    className={linkStyle}
                    to={'?' + new URLSearchParams({ ...Object.fromEntries(params), id: item.id })}
                  >
                    {item.subjectReference}
                  </Link>
                  {' · '}
                  {requestTypes[item.requestType]} · {states[item.state]}
                </li>
              ))}
            </ul>
            <CursorPager
              pages={pages}
              next={list.data.nextCursor}
              busy={list.isFetching}
              local={false}
            />
          </div>
        )}
      </QueryState>
    </div>
  );
}
