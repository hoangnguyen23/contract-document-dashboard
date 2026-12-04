import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { CursorPager } from '@/components/common/CursorPager';
import { usePages } from '@/hooks/usePages';
import { formatApiError } from '@/lib/apiUtils';
import { useAuth } from '@/context/AuthContext';
import { useIntentKey } from '@/features/approvals/useIntentKey';
import { ErrorText, controlClass, formText } from './OperationEvidence';
import {
  commandWork,
  dateInput,
  getWork,
  isId,
  listWork,
  localFilterDate,
  stateNames,
  uuidPattern,
  type Collection,
  type WorkRecord,
} from './operationsApi';

export function FilterField({
  name,
  label,
  value,
  options,
  type,
  pattern,
}: {
  name: string;
  label: string;
  value?: string;
  options?: Record<string, string>;
  type?: string;
  pattern?: string;
}) {
  return (
    <label className="block min-w-0 text-sm font-medium">
      {label}
      {options ? (
        <select name={name} defaultValue={value ?? ''} className={controlClass}>
          <option value="">Tất cả</option>
          {Object.entries(options).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          defaultValue={value}
          className={controlClass}
          type={type}
          pattern={pattern}
        />
      )}
    </label>
  );
}

export function TextField({ name, label, max = 1000 }: { name: string; label: string; max?: number }) {
  return (
    <label className="block text-sm">
      {label}
      <textarea className={controlClass} name={name} required maxLength={max} />
    </label>
  );
}

export function requireText(form: FormData, name: string, label: string) {
  const value = formText(form, name);
  if (!value) throw new Error('Vui lòng nhập ' + label + '.');
  return value;
}

export function CommandPanel<T extends WorkRecord>({
  collection,
  record,
  labels,
  fields,
  makeBody,
}: {
  collection: Collection;
  record: T;
  labels: Record<string, string>;
  fields: (action: string) => ReactNode;
  makeBody: (action: string, data: FormData) => Record<string, unknown>;
}) {
  const client = useQueryClient();
  const intent = useIntentKey();
  const [selected, setSelected] = useState<{ action: string; record: T }>();
  const [validation, setValidation] = useState<unknown>();
  const mutation = useMutation({
    mutationFn: ({ reviewed, body }: { reviewed: T; body: Record<string, unknown> }) =>
      commandWork(
        collection,
        reviewed,
        body,
        intent.keyFor(collection, reviewed.id, reviewed.version, body)
      ),
    onSuccess: (updated) => {
      intent.clear();
      setSelected(undefined);
      setValidation(undefined);
      client.setQueryData(['branch-work-detail', collection, record.id], updated);
      void client.invalidateQueries({ queryKey: ['branch-work-list'] });
      void client.invalidateQueries({ queryKey: ['branch-work-detail'] });
      void client.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    },
  });
  const stale = !!selected && selected.record.version !== record.version;
  const conflict = !!mutation.error && formatApiError(mutation.error).status === 412;
  const actions = record.allowedActions.filter((action) => Object.hasOwn(labels, action));
  function choose(action: string) {
    if (mutation.isPending) return;
    setValidation(undefined);
    mutation.reset();
    setSelected({ action, record });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || stale || conflict || mutation.isPending || !actions.includes(selected.action))
      return;
    setValidation(undefined);
    try {
      const body = makeBody(selected.action, new FormData(event.currentTarget));
      mutation.mutate({ reviewed: selected.record, body });
    } catch (err) {
      setValidation(err);
    }
  }
  async function reviewUpdated() {
    await client.refetchQueries({
      queryKey: ['branch-work-detail', collection, record.id],
      exact: true,
    });
    setSelected(undefined);
    setValidation(undefined);
    mutation.reset();
    intent.clear();
  }
  return (
    <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
      <h3 className="font-semibold">Xử lý hồ sơ</h3>
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              type="button"
              size="sm"
              disabled={mutation.isPending}
              variant={selected?.action === action ? 'primary' : 'outline'}
              onClick={() => choose(action)}
            >
              {labels[action]}
            </Button>
          ))}
        </div>
      )}
      {actions.length === 0 && (
        <p className="text-sm text-slate-500">Không có thao tác khả dụng ở trạng thái hiện tại.</p>
      )}
      {record.blockedActions.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Lý do thao tác bị khóa</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {record.blockedActions.map((blocked) => (
              <li key={blocked.action}>
                {labels[blocked.action] ?? blocked.action} · {blocked.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!selected && (
        <form
          key={selected.action}
          onSubmit={submit}
          className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-900/75"
        >
          <p className="text-sm font-medium">
            {labels[selected.action]} · Phiên bản đã xem {selected.record.version}
          </p>
          <fieldset disabled={mutation.isPending} className="space-y-3">
            {fields(selected.action)}
          </fieldset>
          <ErrorText error={validation ?? mutation.error} />
          {(stale || conflict) && (
            <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">
              Hồ sơ đã thay đổi. Tải bản mới và xem lại thông tin trước khi tạo quyết định mới.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={stale || conflict || !actions.includes(selected.action)}
              isLoading={mutation.isPending}
            >
              Xác nhận {labels[selected.action].toLocaleLowerCase('vi')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => {
                setSelected(undefined);
                setValidation(undefined);
                mutation.reset();
              }}
            >
              Đóng biểu mẫu
            </Button>
            {(stale || conflict) && (
              <Button type="button" size="sm" variant="outline" onClick={() => void reviewUpdated()}>
                Tải phiên bản mới
              </Button>
            )}
          </div>
        </form>
      )}
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
          Đã ghi nhận thao tác. Trạng thái hiện tại là {stateNames[record.state] ?? record.state}.
        </p>
      )}
    </section>
  );
}

interface OperationsProps<T extends WorkRecord> {
  collection: Collection;
  title: string;
  typeField: 'type' | 'kind';
  typeOptions: Record<string, string>;
  states: string[];
  label: (record: T) => string;
  renderSummary: (record: T) => ReactNode;
  renderDetail: (record: T) => ReactNode;
  create?: (contractId: string, onCreated: (record: WorkRecord) => void) => ReactNode;
}

export function OperationsPage<T extends WorkRecord>(props: OperationsProps<T>) {
  const [params] = useSearchParams();
  const scope = new URLSearchParams(params);
  scope.delete('id');
  scope.sort();
  return <OperationWorkspace key={scope.toString()} {...props} />;
}

function OperationWorkspace<T extends WorkRecord>({
  collection,
  title,
  typeField,
  typeOptions,
  states,
  label,
  renderSummary,
  renderDetail,
  create,
}: OperationsProps<T>) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const id = params.get('id') ?? '';
  const contractId = params.get('contractId') ?? '';
  const names = [
    'contractId',
    'state',
    typeField,
    'branchId',
    ...(collection === 'obligations' ? ['assignedMakerId', 'dueBefore', 'everBreached'] : []),
  ];
  const filters: Record<string, string> = {};
  params.forEach((value, key) => {
    if (names.includes(key) && value) filters[key] = value;
  });
  const pages = usePages();
  const [validation, setValidation] = useState<unknown>();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: ['branch-work-list', collection, user?.id, filters, pages.cursor],
    queryFn: ({ signal }) =>
      listWork<T>(collection, pages.cursor ? { ...filters, cursor: pages.cursor } : filters, signal),
    retry: false,
  });
  const details = useQuery({
    queryKey: ['branch-work-detail', collection, id],
    queryFn: ({ signal }) => getWork<T>(collection, id, signal),
    enabled: isId(id),
    retry: false,
  });
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (id) panelRef.current?.focus();
  }, [id]);
  function setRecord(value?: string) {
    const next = new URLSearchParams(params);
    if (value) next.set('id', value);
    else next.delete('id');
    setAdding(false);
    setParams(next);
  }
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const fields = new FormData(event.currentTarget);
      const next = new URLSearchParams();
      fields.forEach((value, key) => {
        if (typeof value === 'string' && value.trim()) {
          next.set(key, key === 'dueBefore' ? dateInput(value.trim()) : value.trim());
        }
      });
      pages.first();
      setParams(next);
      setValidation(undefined);
    } catch (err) {
      setValidation(err);
    }
  }
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {create && (
          <Button
            type="button"
            size="sm"
            variant={adding ? 'outline' : 'primary'}
            onClick={() => setAdding(!adding)}
          >
            {adding ? 'Đóng tạo sự cố' : 'Ghi nhận sự cố'}
          </Button>
        )}
      </header>
      {adding &&
        create?.(contractId, (record) => {
          setAdding(false);
          setParams({ contractId: record.contractId, id: record.id });
        })}
      <form
        key={JSON.stringify(filters)}
        onSubmit={applyFilters}
        className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <FilterField name="contractId" label="Mã hợp đồng" value={contractId} pattern={uuidPattern} />
          <FilterField
            name="branchId"
            label="Mã chi nhánh"
            value={filters.branchId}
            pattern={uuidPattern}
          />
          <FilterField
            name="state"
            label="Trạng thái"
            value={filters.state}
            options={Object.fromEntries(states.map((state) => [state, stateNames[state] ?? state]))}
          />
          <FilterField name={typeField} label="Loại" value={filters[typeField]} options={typeOptions} />
          {collection === 'obligations' && (
            <>
              <FilterField
                name="assignedMakerId"
                label="Mã người phụ trách"
                value={filters.assignedMakerId}
                pattern={uuidPattern}
              />
              <FilterField
                name="everBreached"
                label="Lịch sử vi phạm"
                value={filters.everBreached}
                options={{ true: 'Đã từng vi phạm', false: 'Chưa vi phạm' }}
              />
              <FilterField
                name="dueBefore"
                label="Hạn trước thời điểm (giờ Việt Nam)"
                type="datetime-local"
                value={localFilterDate(filters.dueBefore)}
              />
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm">
            Lọc
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setValidation(undefined);
              pages.first();
              setParams({});
            }}
          >
            Bỏ bộ lọc
          </Button>
        </div>
        <ErrorText error={validation} />
      </form>
      <div className="grid gap-4 xl:grid-cols-[minmax(300px,0.75fr)_minmax(0,1.25fr)]">
        <section
          aria-label={title}
          className="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Danh sách</h2>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void list.refetch()}
              isLoading={list.isFetching}
            >
              Làm mới
            </Button>
          </div>
          <ErrorText error={list.error} />
          {list.error && pages.page > 1 && (
            <Button size="sm" variant="outline" type="button" onClick={pages.first}>
              Tải trang đầu
            </Button>
          )}
          {list.isLoading && (
            <p role="status" className="text-sm">
              Đang tải danh sách…
            </p>
          )}
          {!list.error && list.data?.items.length === 0 && (
            <p className="text-sm text-slate-500">Không có hồ sơ phù hợp.</p>
          )}
          <ul className="space-y-2">
            {list.data?.items.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  aria-current={record.id === id ? 'true' : undefined}
                  className="block w-full rounded-lg border border-slate-200 p-3 text-left hover:border-indigo-400 aria-current:border-indigo-600 dark:border-slate-700"
                  onClick={() => setRecord(record.id)}
                >
                  <span className="mr-3 inline-block font-semibold">{label(record)}</span>
                  <span className="text-sm text-indigo-700 dark:text-indigo-300">
                    {stateNames[record.state] ?? record.state}
                  </span>
                  <small className="mt-1 block break-all text-slate-500">{record.id}</small>
                  {renderSummary(record)}
                </button>
              </li>
            ))}
          </ul>
          <CursorPager
            pages={pages}
            next={list.data?.nextCursor}
            busy={list.isFetching}
            local={false}
          />
        </section>
        <section
          ref={panelRef}
          tabIndex={-1}
          aria-label="Chi tiết hồ sơ"
          className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
        >
          {!id && <p className="text-sm text-slate-500">Chọn hồ sơ để xem và xử lý.</p>}
          {id && !isId(id) && <p role="alert">Mã hồ sơ trong đường dẫn không hợp lệ.</p>}
          <ErrorText error={details.error} />
          {details.isLoading && <p role="status">Đang tải hồ sơ…</p>}
          {details.data && !details.error && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-lg font-semibold">{label(details.data)}</h2>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void details.refetch()}
                >
                  Cập nhật
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setRecord()}>
                  Đóng chi tiết
                </Button>
              </div>
              <div className="space-y-1 break-all text-sm">
                <p>
                  {stateNames[details.data.state] ?? details.data.state} · Phiên bản{' '}
                  {details.data.version}
                </p>
                <p>Mã hồ sơ {details.data.id}</p>
                <Link
                  className="text-indigo-700 underline dark:text-indigo-300"
                  to={'/contracts?id=' + details.data.contractId}
                >
                  Hợp đồng {details.data.contractId}
                </Link>
              </div>
              {renderDetail(details.data)}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
