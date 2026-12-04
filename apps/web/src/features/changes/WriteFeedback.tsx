import { Button } from '@/components/ui/Button';
import type { useWriteOperation } from './contractOperations';

export function WriteFeedback({
  write,
  validation,
  refresh,
}: {
  write: ReturnType<typeof useWriteOperation>;
  validation?: string;
  refresh: () => Promise<unknown>;
}) {
  return (
    <div className="space-y-2" aria-live="polite">
      {(validation || write.error) && (
        <p role="alert" className="text-rose-700 dark:text-rose-300">
          {validation || write.error}
        </p>
      )}
      {write.busy && <p role="status">Đang ghi quyết định…</p>}
      {write.uncertain && (
        <Button type="button" disabled={write.busy} onClick={() => void write.retry()}>
          Gửi lại cùng yêu cầu
        </Button>
      )}
      {write.stale && (
        <div className="space-y-2">
          <p>Phiên bản đã đổi. Tải lại và kiểm tra nguồn trước khi gửi lại.</p>
          <Button type="button" variant="outline" onClick={() => void refresh().then(write.reset)}>
            Tải bản mới nhất
          </Button>
        </div>
      )}
    </div>
  );
}
