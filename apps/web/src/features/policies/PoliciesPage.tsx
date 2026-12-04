import { useSearchParams } from 'react-router-dom';
import { PolicySimulation } from './PolicySimulation';
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePermission } from '@/hooks/usePermission';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/ui/Button';
import { formatApiError } from '@/lib/apiUtils';
import { useIntentKey } from '../approvals/useIntentKey';
import {
  actions,
  states,
  listPolicies,
  getPolicy,
  sendPolicy,
  type Config,
  type Policy,
  type Intent,
  type Action,
} from './policy';

const input = 'block w-full mt-1 p-2 border border-slate-400 rounded-lg bg-white dark:bg-slate-900';
const panel =
  'rounded-xl border border-slate-200 bg-white p-4 space-y-4 dark:bg-slate-900 dark:border-slate-700';
const documents = {
  SERVICE_APPLICATION: 'Đề nghị dịch vụ',
  CORPORATE_ID: 'Giấy tờ pháp nhân',
  REPRESENTATION_BASIS: 'Căn cứ đại diện',
  SERVICE_TERMS: 'Điều khoản dịch vụ',
  IDENTITY_IMAGE: 'Ảnh định danh',
};
const terms = { FIXED: 'Có thời hạn', OPEN_ENDED: 'Không xác định thời hạn' };
const fees = { minFeeVnd: 'Phí tối thiểu', referenceFeeVnd: 'Phí tham chiếu', maxFeeVnd: 'Phí tối đa' };
const days = {
  minFixedTermDays: 'Kỳ hạn ngắn nhất',
  maxFixedTermDays: 'Kỳ hạn dài nhất',
  reviewDueWorkingDays: 'Số ngày làm việc để duyệt',
};
const required = ['SERVICE_APPLICATION', 'CORPORATE_ID', 'REPRESENTATION_BASIS'];
const initial: Config = {
  minFeeVnd: '500',
  referenceFeeVnd: '1000',
  maxFeeVnd: '5000',
  minFixedTermDays: 30,
  maxFixedTermDays: 1095,
  reviewDueWorkingDays: 3,
  allowedTermKinds: Object.keys(terms),
  requiredDocumentPurposes: required,
};

function PolicyForm({
  policy,
  onSaved,
  onDirty,
  dirty,
}: {
  policy: Policy | null;
  onSaved: (p: Policy) => void;
  onDirty: (v: boolean) => void;
  dirty: boolean;
}) {
  const { showApiError } = useToast();
  const intent = useIntentKey();
  const [error, setError] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const config = policy?.config ?? initial;
  const report = policy?.regressionReport;
  const canEdit = !policy || policy.allowedActions.includes('UPDATE');
  const mutation = useMutation({
    mutationFn: sendPolicy,
    onSuccess: onSaved,
    onError: (e) => showApiError(e),
  });
  function send(body: Intent['body']) {
    if (mutation.isPending) return;
    setError('');
    mutation.mutate({ policy, body, key: intent.keyFor(policy?.id, policy?.version, body) });
  }
  function saveConfig(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit) return;
    const values = new FormData(e.currentTarget);
    const get = (key: string) => String(values.get(key) ?? '').trim();
    const next = {
      minFeeVnd: get('minFeeVnd'),
      referenceFeeVnd: get('referenceFeeVnd'),
      maxFeeVnd: get('maxFeeVnd'),
      minFixedTermDays: Number(get('minFixedTermDays')),
      maxFixedTermDays: Number(get('maxFixedTermDays')),
      reviewDueWorkingDays: Number(get('reviewDueWorkingDays')),
      allowedTermKinds: values.getAll('term').map(String),
      requiredDocumentPurposes: [...required, ...values.getAll('document').map(String)],
    };
    if (
      !next.allowedTermKinds.length ||
      next.minFixedTermDays > next.maxFixedTermDays ||
      Number(next.minFeeVnd) > Number(next.referenceFeeVnd) ||
      Number(next.referenceFeeVnd) > Number(next.maxFeeVnd)
    ) {
      setError(
        'Chọn ít nhất một loại kỳ hạn. Kiểm tra thứ tự phí tối thiểu, tham chiếu, tối đa và giới hạn số ngày.'
      );
      return;
    }
    send({ config: next });
  }
  function decide(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!policy || !action || dirty || !policy.allowedActions.includes(action)) return;
    const values = new FormData(e.currentTarget);
    const expectedScheduleVersion = policy.scheduleVersion;
    if (action === 'RUN_REGRESSION') return send({ action, corpusVersion: 'POLICY-CORPUS-1' });
    if (action === 'REQUEST_PUBLICATION') {
      if (!report?.passed || report.configHash !== policy.configHash)
        return setError('Cần báo cáo đạt khớp với cấu hình đã lưu.');
      return send({
        action,
        effectiveFrom: String(values.get('from')),
        expectedScheduleVersion,
        regressionConfigHash: report.configHash,
      });
    }
    const reason = String(values.get('reason') ?? '').trim();
    if (!reason) return setError('Nhập lý do quyết định.');
    send(
      action === 'APPROVE_PUBLICATION'
        ? { action, reason, expectedScheduleVersion }
        : { action, reason }
    );
  }
  return (
    <section className={panel}>
      <h2 className="text-lg font-semibold">
        {policy ? states[policy.state] + ' · v' + policy.version : 'Soạn chính sách mới'}
      </h2>
      {policy ? (
        <div className="space-y-1 break-all text-xs">
          <p>
            Mã {policy.id} · Lịch v{policy.scheduleVersion}
          </p>
          <p>
            Từ {policy.effectiveFrom ?? 'chưa ấn định'} · Đến trước{' '}
            {policy.effectiveTo ?? 'chưa ấn định'}
          </p>
          <p>SHA-256 {policy.configHash}</p>
          <p>Người đóng góp {policy.contributorIds.join(', ')}</p>
        </div>
      ) : (
        <p>Các giá trị gợi ý lấy từ cấu hình mẫu P1. Hãy rà soát trước khi lưu.</p>
      )}
      <form
        onSubmit={saveConfig}
        onChange={() => {
          onDirty(true);
          setAction(null);
          setError('');
        }}
      >
        <fieldset disabled={!canEdit || mutation.isPending} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {Object.entries(fees).map(([key, label]) => (
              <label key={key}>
                {label} (VND)
                <input
                  required
                  inputMode="numeric"
                  className={input}
                  name={key}
                  pattern="0|[1-9][0-9]{0,9}"
                  defaultValue={config[key as keyof typeof fees]}
                />
              </label>
            ))}
            {Object.entries(days).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  required
                  type="number"
                  className={input}
                  name={key}
                  min={1}
                  max={key === 'reviewDueWorkingDays' ? 10 : 3650}
                  defaultValue={config[key as keyof typeof days]}
                />
              </label>
            ))}
          </div>
          <p>
            Phí trong giới hạn và dưới mức tham chiếu cần L1 và L2. Từ mức tham chiếu đến tối đa cần L1.
            Phí ngoài giới hạn bị chặn.
          </p>
          <fieldset className="flex flex-wrap gap-3">
            <legend className="font-semibold">Loại kỳ hạn</legend>
            {Object.entries(terms).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  name="term"
                  value={key}
                  defaultChecked={config.allowedTermKinds.includes(key)}
                />{' '}
                {label}
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap gap-3">
            <legend className="font-semibold">Tài liệu bắt buộc</legend>
            {Object.entries(documents).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  name="document"
                  value={key}
                  disabled={required.includes(key)}
                  defaultChecked={config.requiredDocumentPurposes.includes(key)}
                />{' '}
                {label}
              </label>
            ))}
          </fieldset>
          {canEdit && (
            <Button type="submit" disabled={!!policy && !dirty} size="sm">
              Lưu bản nháp
            </Button>
          )}
        </fieldset>
      </form>
      {dirty && (
        <p role="status">
          Có thay đổi chưa lưu. Lưu cấu hình sẽ làm mất hiệu lực báo cáo kiểm tra trước.
        </p>
      )}
      {report && (
        <details open={!report.passed}>
          <summary className="cursor-pointer font-semibold">
            {report.corpusVersion} ·{' '}
            {report.passed && report.configHash === policy?.configHash ? 'Đạt' : 'Cần rà soát'} ·{' '}
            {report.results.length} tình huống
          </summary>
          <p className="break-all text-xs">
            {report.generatedAt} · {report.configHash}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  <th>Tình huống</th>
                  <th>Dự kiến</th>
                  <th>Thực tế</th>
                  <th>Kết quả</th>
                </tr>
              </thead>
              <tbody>
                {report.results.map((r) => (
                  <tr key={r.scenarioId}>
                    <td>{r.scenarioId}</td>
                    <td>{r.expectedRoute}</td>
                    <td>{r.actualRoute}</td>
                    <td>{r.passed ? 'Đạt' : 'Lệch'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {policy?.blockedActions.map((b) => (
        <p key={b.action} className="text-amber-700 dark:text-amber-300">
          {actions[b.action as Action] ?? b.action} · {b.reason}
        </p>
      ))}
      <div className="flex gap-2 flex-wrap">
        {(Object.keys(actions) as Action[])
          .filter((a) => policy?.allowedActions.includes(a))
          .map((a) => (
            <Button
              size="sm"
              key={a}
              variant={a === 'REJECT_PUBLICATION' ? 'danger' : 'secondary'}
              disabled={dirty || mutation.isPending}
              onClick={() => {
                setError('');
                setAction(a);
              }}
            >
              {actions[a]}
            </Button>
          ))}
      </div>
      {action && policy && (
        <form key={action} onSubmit={decide} className="space-y-3 border-t pt-3">
          <p className="font-semibold">
            {actions[action]} · v{policy.version} · {policy.configHash.slice(0, 12)}
          </p>
          {action === 'REQUEST_PUBLICATION' ? (
            <label className="block">
              Ngày hiệu lực từ ngày mai theo giờ Việt Nam
              <input type="date" required name="from" className={input} />
            </label>
          ) : action === 'RUN_REGRESSION' ? (
            <p>Chạy bộ quy tắc của máy chủ và lưu kết quả vào bản nháp.</p>
          ) : (
            <label className="block">
              Lý do
              <textarea name="reason" className={input} maxLength={1000} required />
            </label>
          )}
          {action === 'APPROVE_PUBLICATION' && (
            <p>
              Chính sách sẽ được lên lịch từ 00 giờ ngày {policy.effectiveFrom} theo giờ Việt Nam. Sau
              khi duyệt, lịch này không thể sửa trực tiếp.
            </p>
          )}
          <Button type="submit" isLoading={mutation.isPending}>
            Xác nhận
          </Button>
        </form>
      )}
      {policy?.allowedActions.includes('SIMULATE') && <PolicySimulation policy={policy}/>}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}

export function PoliciesPage() {
  const { isPolicyAuthor, isPolicyReviewer } = usePermission();
  const allowed = isPolicyAuthor || isPolicyReviewer;
  const [state, setState] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [id, setId] = useState(params.get('id') ?? '');
  const [dirty, setDirty] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const client = useQueryClient();
  const { success } = useToast();
  const list = useQuery({
    queryKey: ['policies', cursor, state],
    queryFn: ({ signal }) => listPolicies(cursor, state, signal),
    enabled: allowed,
  });
  const detail = useQuery({
    queryKey: ['policy', id, epoch],
    queryFn: ({ signal }) => getPolicy(id, signal),
    enabled: allowed && !!id && id !== 'new',
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnReconnect: false,
  });
  function select(next: string) {
    if (dirty && !window.confirm('Bỏ các thay đổi cấu hình chưa lưu?')) return;
    setDirty(false);
    setId(next);
    setEpoch((v) => v + 1);
  }
  if (!allowed) return <p>Chỉ người soạn và người duyệt chính sách có quyền truy cập.</p>;
  return (
    <div className="mx-auto max-w-7xl space-y-4 text-sm text-slate-800 dark:text-slate-100">
      <h1 className="text-2xl font-semibold">Chính sách xét duyệt</h1>
      <p>
        Để nộp hồ sơ đầu tiên, người soạn lưu nháp, kiểm tra quy tắc và gửi duyệt. Người duyệt độc lập
        lên lịch. Chờ chính sách có hiệu lực trước khi nộp.
      </p>
      <div className="grid gap-4 xl:grid-cols-[20rem_minmax(0,1fr)] items-start">
        <aside className={panel}>
          {isPolicyAuthor && (
            <Button size="sm" onClick={() => select('new')}>
              Tạo chính sách
            </Button>
          )}
          <label className="block">
            Trạng thái
            <select
              className={input}
              value={state}
              onChange={(e) => {
                setCursor(null);
                setState(e.target.value);
              }}
            >
              <option value="">Tất cả</option>
              {Object.entries(states).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setCursor(null);
              void list.refetch();
              if (id) select(id);
            }}
          >
            Tải lại từ đầu
          </Button>
          {list.isFetching && <p role="status">Đang tải…</p>}
          {list.error && <p role="alert">{formatApiError(list.error).message}</p>}
          {!list.error && list.data?.items.length === 0 && (
            <p>Chưa có chính sách trong danh sách này.</p>
          )}
          {list.data?.items.map((p) => (
            <button
              key={p.id}
              onClick={() => select(p.id)}
              aria-pressed={id === p.id}
              className="block w-full rounded-lg border p-3 text-left aria-pressed:border-indigo-500"
            >
              <strong>
                {states[p.state]} · v{p.version}
              </strong>
              <br />
              {p.effectiveFrom ?? 'Chưa có lịch'} · {p.id.slice(0, 8)}
            </button>
          ))}
          {list.data?.nextCursor && (
            <Button size="sm" onClick={() => setCursor(list.data!.nextCursor)}>
              Trang tiếp
            </Button>
          )}
        </aside>
        {!id ? (
          <p>Chọn chính sách để xem cấu hình và báo cáo.</p>
        ) : id !== 'new' && !detail.data ? (
          <p role="status">
            {detail.error ? formatApiError(detail.error).message : 'Đang tải cấu hình…'}
          </p>
        ) : (
          <PolicyForm
            key={id + ':' + epoch}
            policy={id === 'new' ? null : detail.data!}
            dirty={dirty}
            onDirty={setDirty}
            onSaved={(p) => {
              setDirty(false);
              setId(p.id);
              setEpoch((v) => v + 1);
              setCursor(null);
              void client.invalidateQueries({ queryKey: ['policies'] });
              success('Đã ghi nhận chính sách', states[p.state]);
            }}
          />
        )}
      </div>
    </div>
  );
}
