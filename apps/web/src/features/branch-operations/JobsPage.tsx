import { useSearchParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePages } from '@/hooks/usePages';
import { CursorPager } from '@/components/common/CursorPager';
import { ActionButton } from '@/components/common/ActionGuard';
import { useToast } from '@/context/ToastContext';
import { useIntentKey } from '../approvals/useIntentKey';
import { Field, Options, QueryState, SourceLink, panelStyle } from './OperationFields';
import {
  displayTime,
  getResource,
  isUuid,
  listResources,
  writeResource,
  type Versioned,
} from './operations';

const statuses = {
  QUEUED: 'Đang xếp hàng',
  RUNNING: 'Đang xử lý',
  SUCCEEDED: 'Hoàn tất',
  FAILED: 'Thất bại',
  CANCELLED: 'Đã hủy',
};
const kinds = {
  FILE_SCAN: 'Quét tệp',
  ARTIFACT_PDF: 'Tạo PDF',
  NOTICE_DISPATCH: 'Chuyển phát',
  DATA_DISPOSITION: 'Xử lý dữ liệu',
  EFFECTIVITY: 'Áp dụng hiệu lực',
};
const sources = {
  FILE: 'Tệp',
  CONTRACT: 'Hợp đồng',
  CHANGE: 'Phụ lục',
  NOTICE: 'Thông báo',
  DATA_REQUEST: 'Yêu cầu dữ liệu',
};
interface Job extends Versioned {
  kind: keyof typeof kinds;
  state: keyof typeof statuses;
  parentKind: keyof typeof sources;
  parentId: string;
  attempts: number;
  lastErrorCode: string | null;
  nextAttemptAt: string | null;
  resultFileId: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

function JobDetails({ job }: { job: Job }) {
  const { success, showApiError } = useToast();
  const cache = useQueryClient();
  const intent = useIntentKey();
  const retry = useMutation({
    mutationFn: (reason: string) => {
      const body = { action: 'RETRY', reason };
      return writeResource<Job>(
        'post',
        '/jobs/' + job.id + '/commands',
        body,
        intent.keyFor(job.id, job.version, body),
        job.version
      );
    },
    onSuccess: (next) => {
      cache.setQueryData(['branch-job', job.id], next);
      void cache.invalidateQueries({ queryKey: ['branch-jobs'] });
      success('Đã ghi nhận yêu cầu chạy lại', 'Theo dõi lần xử lý tiếp theo ở mục trạng thái.');
    },
    onError: (error) => showApiError(error),
  });
  return (
    <section className={panelStyle}>
      <h2 className="text-lg font-semibold">
        {kinds[job.kind]} · {statuses[job.state]}
      </h2>
      <dl className="grid gap-3 break-all sm:grid-cols-2">
        <div>
          <dt>Công việc</dt>
          <dd>
            {job.id} · v{job.version}
          </dd>
        </div>
        <div>
          <dt>{sources[job.parentKind]}</dt>
          <dd>
            <SourceLink kind={job.parentKind} id={job.parentId} />
          </dd>
        </div>
        <div>
          <dt>Số lần chạy</dt>
          <dd>{job.attempts}</dd>
        </div>
        <div>
          <dt>Lỗi lần gần nhất</dt>
          <dd>{job.lastErrorCode ?? '—'}</dd>
        </div>
        <div>
          <dt>Bắt đầu</dt>
          <dd>{displayTime(job.startedAt)}</dd>
        </div>
        <div>
          <dt>Hoàn tất</dt>
          <dd>{displayTime(job.completedAt)}</dd>
        </div>
        <div>
          <dt>Lần thử tiếp theo</dt>
          <dd>{displayTime(job.nextAttemptAt)}</dd>
        </div>
        {job.resultFileId && (
          <div>
            <dt>Tệp kết quả</dt>
            <dd>
              <SourceLink kind="FILE" id={job.resultFileId} />
            </dd>
          </div>
        )}
      </dl>
      {job.allowedActions.includes('RETRY') && (
        <form
          key={job.version}
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
            if (reason && !retry.isPending) retry.mutate(reason);
          }}
        >
          <Field label="Lý do chạy lại" name="reason" maxLength={1000} required />
          <ActionButton
            type="submit"
            action="RETRY"
            allowedActions={job.allowedActions}
            isLoading={retry.isPending}
          >
            Đưa vào hàng đợi
          </ActionButton>
        </form>
      )}
      {job.blockedActions.map((item) => (
        <p key={item.action}>{item.reason}</p>
      ))}
    </section>
  );
}

export function JobsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('id') ?? '';
  const state = params.get('state') ?? '';
  const parentKind = params.get('parentKind') ?? '';
  const parentId = params.get('parentId') ?? '';
  const pages = usePages();
  const list = useQuery({
    queryKey: ['branch-jobs', state, parentKind, parentId, pages.cursor],
    queryFn: ({ signal }) =>
      listResources<Job>(
        '/jobs',
        {
          state: state || undefined,
          parentKind: parentKind || undefined,
          parentId: parentId || undefined,
          cursor: pages.cursor,
        },
        signal
      ),
    retry: false,
  });
  const detail = useQuery({
    queryKey: ['branch-job', id],
    enabled: isUuid(id),
    queryFn: ({ signal }) => getResource<Job>('/jobs/' + id, signal),
    retry: false,
    refetchInterval: (query) =>
      query.state.data && ['QUEUED', 'RUNNING'].includes(query.state.data.state) ? 4000 : false,
  });
  return (
    <div className="space-y-4 text-sm">
      <h1 className="text-2xl font-semibold">Công việc nền</h1>
      <form
        className={panelStyle}
        key={[state, parentKind, parentId].join(':')}
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const next = new URLSearchParams(params);
          for (const name of ['state', 'parentKind', 'parentId']) {
            const value = String(form.get(name) ?? '').trim();
            if (value) next.set(name, value);
            else next.delete(name);
          }
          pages.first();
          setParams(next);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Options label="Trạng thái" name="state" values={statuses} defaultValue={state} allowEmpty />
          <Options
            label="Loại hồ sơ"
            name="parentKind"
            values={sources}
            defaultValue={parentKind}
            allowEmpty
          />
          <Field label="Mã hồ sơ nguồn" name="parentId" defaultValue={parentId} />
        </div>
        <button className="rounded bg-indigo-700 px-3 py-2 text-white" type="submit">
          Lọc công việc
        </button>
      </form>
      {id &&
        (isUuid(id) ? (
          <QueryState query={detail}>
            {detail.data && <JobDetails key={id} job={detail.data} />}
          </QueryState>
        ) : (
          <p role="alert">Mã công việc không hợp lệ.</p>
        ))}
      <QueryState query={list}>
        {list.data && (
          <section className={panelStyle}>
            {list.data.items.length === 0 && <p>Chưa có công việc phù hợp.</p>}
            <ul className="divide-y divide-slate-200 dark:divide-slate-700">
              {list.data.items.map((job) => (
                <li key={job.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <Link
                    className="text-indigo-700 underline dark:text-indigo-300"
                    to={'?' + new URLSearchParams({ ...Object.fromEntries(params), id: job.id })}
                  >
                    {kinds[job.kind]} · {statuses[job.state]}
                  </Link>
                  <span>
                    {sources[job.parentKind]} · {job.parentId.slice(0, 8)} · {job.attempts} lần
                  </span>
                </li>
              ))}
            </ul>
            <CursorPager
              pages={pages}
              next={list.data.nextCursor}
              busy={list.isFetching}
              local={false}
            />
          </section>
        )}
      </QueryState>
    </div>
  );
}
