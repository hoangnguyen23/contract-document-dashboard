import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import { fileApi } from '@/lib/businessApi';
import type { StoredFile } from '@/types/business';
import { useSourceFiles } from './useSourceFiles';
import { QueryState, SourceLink } from './OperationFields';

type Purpose = Parameters<typeof fileApi.upload>[2];

export function SourceFiles({
  kind,
  id,
  branchId,
  purpose,
  uploadAllowed,
}: {
  kind: string;
  id: string;
  branchId: string;
  purpose: Purpose;
  uploadAllowed: boolean;
}) {
  const files = useSourceFiles(kind, id);
  const { showApiError, success } = useToast();
  const [pick, setPick] = useState<{ file: File; key: string }>();
  const upload = useMutation({
    mutationFn: (selection: NonNullable<typeof pick>) =>
      fileApi.upload(selection.file, branchId, purpose, kind, id, selection.key),
    onSuccess: () => {
      setPick(undefined);
      void files.refetch();
      success('Đã tiếp nhận tệp', 'Chờ quét sạch trước khi dùng tệp làm căn cứ.');
    },
    onError: (error) => showApiError(error),
  });
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Tài liệu của hồ sơ</h3>
      {uploadAllowed && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            key={upload.data?.id ?? 'upload'}
            type="file"
            aria-label="Tệp bằng chứng"
            accept=".pdf,.jpg,.jpeg,.png"
            disabled={upload.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              setPick(file ? { file, key: crypto.randomUUID() } : undefined);
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={!pick}
            isLoading={upload.isPending}
            onClick={() => pick && upload.mutate(pick)}
          >
            Tải lên để quét
          </Button>
        </div>
      )}
      <QueryState query={files}>
        {files.data?.length ? (
          <ul className="space-y-1">
            {files.data.map((file) => (
              <li key={file.id}>
                <SourceLink kind="FILE" id={file.id}>
                  {file.filename}
                </SourceLink>{' '}
                · {file.state}
                {file.allowedActions.some(
                  (action) => action === 'DOWNLOAD_FULL' || action === 'DOWNLOAD_REDACTED'
                ) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void fileApi
                        .download(
                          file.id,
                          file.filename,
                          file.allowedActions.includes('DOWNLOAD_FULL') ? 'FULL' : 'REDACTED'
                        )
                        .catch(showApiError)
                    }
                  >
                    Tải xuống
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </QueryState>
    </div>
  );
}

export function CleanFileSelection({
  files,
  name = 'fileIds',
  single = false,
  label = 'Chọn bằng chứng đã quét sạch',
}: {
  files: StoredFile[] | undefined;
  name?: string;
  single?: boolean;
  label?: string;
}) {
  const clean =
    files?.filter(
      (file) =>
        file.state === 'CLEAN' &&
        file.origin === 'UPLOADED' &&
        file.allowedActions.includes('DOWNLOAD_FULL')
    ) ?? [];
  if (!clean.length) return <p>Chưa có tệp sạch có thể đọc đầy đủ.</p>;
  return (
    <fieldset className="space-y-1">
      <legend className="font-medium">{label}</legend>
      {clean.map((file) => (
        <label className="flex gap-2 break-all" key={file.id}>
          <input type={single ? 'radio' : 'checkbox'} name={name} value={file.id} required={single} />
          {file.filename} · {file.id.slice(0, 8)}
        </label>
      ))}
    </fieldset>
  );
}
