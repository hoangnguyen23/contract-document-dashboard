import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { fileApi } from '@/lib/businessApi';
import type { StoredFile } from '@/types/business';
import { useIntentKey } from '../approvals/useIntentKey';
import {
  Field,
  QueryState,
  SourceLink,
  panelStyle,
  linkStyle,
} from '../branch-operations/OperationFields';
import { getResource, isUuid, writeResource } from '../branch-operations/operations';

export function FileDetails({ id, onChange }: { id: string; onChange: () => void }) {
  const { user } = useAuth();
  const { showApiError, success } = useToast();
  const intent = useIntentKey();
  const detail = useQuery({
    queryKey: ['file-detail', id],
    enabled: isUuid(id),
    queryFn: ({ signal }) => getResource<StoredFile>('/files/' + id, signal),
    retry: false,
    refetchInterval: (q) => (q.state.data?.state === 'SCANNING' ? 3500 : false),
  });
  const file = detail.data;
  const canDelete =
    !!file &&
    !!user &&
    file.uploadedBy === user.id &&
    file.origin === 'UPLOADED' &&
    !file.attached &&
    file.state !== 'DISPOSED';
  const mutation = useMutation({
    mutationFn: ({ file, reason, remove }: { file: StoredFile; reason: string; remove: boolean }) => {
      const body = remove ? { reason } : { action: 'RETRY', reason };
      return writeResource(
        remove ? 'delete' : 'post',
        '/files/' + file.id + (remove ? '' : '/commands'),
        body,
        intent.keyFor(file.id, file.version, remove, body),
        file.version
      );
    },
    onSuccess: (_data, { remove }) => {
      onChange();
      success(remove ? 'Đã xóa tệp rời' : 'Đã đưa tệp vào hàng đợi quét');
      if (!remove) void detail.refetch();
    },
    onError: (error) => showApiError(error),
  });
  if (!isUuid(id)) return <p role="alert">Mã tài liệu không hợp lệ.</p>;
  return (
    <QueryState query={detail}>
      {file && (
        <section className={panelStyle}>
          <h2 className="font-semibold">
            {file.filename} · {file.state}
          </h2>
          <p className="break-all">
            Mục đích {file.purpose} · Phiên bản {file.version} · SHA-256 {file.sha256}
          </p>
          <div className="flex flex-wrap gap-3">
            {file.targetKind && file.targetId && (
              <SourceLink kind={file.targetKind} id={file.targetId}>
                Mở hồ sơ nguồn
              </SourceLink>
            )}
            {file.scanJobId && (
              <Link className={linkStyle} to={'/jobs?id=' + file.scanJobId}>
                Theo dõi quét
              </Link>
            )}
            {user?.roles.includes('MAKER') && (
              <Link className={linkStyle} to={'/data-requests?recordId=' + file.id}>
                Tiếp nhận yêu cầu dữ liệu
              </Link>
            )}
          </div>
          {file.allowedActions
            .filter((a) => a === 'DOWNLOAD_FULL' || a === 'DOWNLOAD_REDACTED')
            .map((a) => (
              <Button
                key={a}
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void fileApi
                    .download(file.id, file.filename, a === 'DOWNLOAD_FULL' ? 'FULL' : 'REDACTED')
                    .catch(showApiError)
                }
              >
                {a === 'DOWNLOAD_FULL' ? 'Tải bản đầy đủ' : 'Tải bản đã che'}
              </Button>
            ))}
          {file.blockedActions.map((action) => (
            <p key={action.action}>{action.reason}</p>
          ))}
          {(canDelete || file.allowedActions.includes('RETRY')) && (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (mutation.isPending) return;
                const fields = new FormData(event.currentTarget);
                const reason = String(fields.get('reason') ?? '').trim();
                const submitter = (event.nativeEvent as SubmitEvent).submitter;
                if (!(submitter instanceof HTMLButtonElement)) return;
                const remove = submitter.value === 'delete';
                if (
                  !reason ||
                  (remove
                    ? !canDelete || !fields.has('confirmDelete')
                    : !file.allowedActions.includes('RETRY'))
                )
                  return;
                mutation.mutate({ file, reason, remove });
              }}
            >
              <Field label="Lý do thao tác" name="reason" required maxLength={1000} />
              <div className="flex flex-wrap items-center gap-2">
                {file.allowedActions.includes('RETRY') && (
                  <Button
                    type="submit"
                    name="operation"
                    value="retry"
                    size="sm"
                    isLoading={mutation.isPending}
                  >
                    Quét lại tệp
                  </Button>
                )}
                {canDelete && (
                  <>
                    <label>
                      <input type="checkbox" name="confirmDelete" /> Xác nhận loại bỏ tệp chưa gắn hồ sơ
                    </label>
                    <Button
                      type="submit"
                      name="operation"
                      value="delete"
                      size="sm"
                      variant="danger"
                      isLoading={mutation.isPending}
                    >
                      Xóa tệp rời
                    </Button>
                  </>
                )}
              </div>
            </form>
          )}
        </section>
      )}
    </QueryState>
  );
}
