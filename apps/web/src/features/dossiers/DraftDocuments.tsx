import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import { dossierApi, fileApi } from '@/lib/businessApi';
import { formatApiError } from '@/lib/apiUtils';
import type { DocumentLink, Dossier, DossierUpdate, StoredFile } from '@/types/business';
import { useIntentKey } from '../approvals/useIntentKey';
import { field } from '../approvals/MandatoryFields';

const purposes = {
  SERVICE_APPLICATION: 'Đề nghị sử dụng dịch vụ',
  CORPORATE_ID: 'Giấy tờ pháp nhân',
  REPRESENTATION_BASIS: 'Căn cứ đại diện',
  SERVICE_TERMS: 'Điều khoản dịch vụ',
  IDENTITY_IMAGE: 'Giấy tờ định danh',
};
type Purpose = keyof typeof purposes;
async function filesFor(id: string, signal: AbortSignal) {
  const files: StoredFile[] = [];
  let cursor: string | null = null;
  do {
    const page = await fileApi.list({
      targetKind: 'DOSSIER',
      targetId: id,
      limit: '100',
      ...(cursor && { cursor }),
    });
    files.push(
      ...page.items.filter(
        (file) =>
          file.targetId === id && file.targetKind === 'DOSSIER' && Object.hasOwn(purposes, file.purpose)
      )
    );
    cursor = page.nextCursor;
  } while (cursor && !signal.aborted);
  return files;
}

export function DraftDocuments({
  draft,
  onSaved,
  onDirty,
}: {
  draft: Dossier;
  onSaved: (next: Dossier) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const [links, setLinks] = useState(draft.documents);
  const [source, setSource] = useState(draft.representation.sourceFileId);
  const [purpose, setPurpose] = useState<Purpose>('SERVICE_APPLICATION');
  const [file, setFile] = useState<File>();
  const [uploadKey, setUploadKey] = useState('');
  const intent = useIntentKey();
  const files = useQuery({
    queryKey: ['draft-files', draft.id],
    queryFn: ({ signal }) => filesFor(draft.id, signal),
    staleTime: 0,
    retry: false,
    refetchInterval: (q) => (q.state.data?.some((f) => f.state === 'SCANNING') ? 3500 : false),
  });
  const upload = useMutation({
    mutationFn: () => fileApi.upload(file!, draft.branchId, purpose, 'DOSSIER', draft.id, uploadKey),
    onSuccess: (receipt) => {
      setFile(undefined);
      setUploadKey('');
      void files.refetch();
      void client.invalidateQueries({ queryKey: ['files-list'] });
      success(
        'Đã nhận tệp',
        receipt.filename + ' · ' + receipt.state + '. Chỉ gắn vào hồ sơ sau khi quét sạch.'
      );
    },
    onError: (e) => showApiError(e),
  });
  const save = useMutation({
    mutationFn: (body: DossierUpdate) =>
      dossierApi.update(draft, body, intent.keyFor(draft.id, draft.version, body)),
    onSuccess: (next) => {
      onSaved(next);
      success('Đã lưu hồ sơ', 'Phiên bản ' + next.version);
    },
    onError: (e) => showApiError(e),
  });
  function toggle(link: DocumentLink, checked: boolean) {
    setLinks(checked ? [...links, link] : links.filter((x) => x.fileId !== link.fileId));
    if (!checked && link.fileId === source) setSource(null);
    onDirty(true);
  }
  const busy = save.isPending || upload.isPending;
  return (
    <section className="space-y-3 rounded-xl bg-slate-950 p-4 text-xs text-slate-200">
      <h3 className="text-sm font-semibold">Bổ sung bản nháp</h3>
      <p>
        Chọn loại tài liệu trước khi tải. Sau khi quét sạch, đánh dấu các tệp cần lưu và chọn một căn cứ
        đại diện.
      </p>
      <fieldset disabled={busy} className="space-y-3">
        <label className="block">
          Loại tài liệu
          <select
            className={field}
            value={purpose}
            onChange={(e) => {
              setPurpose(e.target.value as Purpose);
              setUploadKey(crypto.randomUUID());
            }}
          >
            {Object.entries(purposes).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <input
          key={upload.data?.id ?? 'new'}
          type="file"
          aria-label="Chọn tệp hồ sơ"
          accept=".pdf,.png,.jpg,.jpeg"
          className="block max-w-full"
          onChange={(e) => {
            setFile(e.target.files?.[0]);
            setUploadKey(crypto.randomUUID());
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!file}
            isLoading={upload.isPending}
            onClick={() => upload.mutate()}
          >
            Tải lên để quét
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => void files.refetch()}>
            Cập nhật danh sách
          </Button>
        </div>
        {files.isFetching && <p role="status">Đang cập nhật tệp…</p>}
        {files.error && <p role="alert">{formatApiError(files.error).message}</p>}
        {files.data?.map((f) => {
          const linked = links.some((l) => l.fileId === f.id);
          return (
            <div className="rounded-lg bg-slate-800 p-3 break-all space-y-2" key={f.id}>
              <label className="block">
                <input
                  type="checkbox"
                  checked={linked}
                  disabled={!linked && (f.state !== 'CLEAN' || links.length >= 20)}
                  onChange={(e) =>
                    toggle({ fileId: f.id, purpose: f.purpose as Purpose }, e.target.checked)
                  }
                />{' '}
                {f.filename} · {purposes[f.purpose as Purpose]} · {f.state}
              </label>
              {linked && f.purpose === 'REPRESENTATION_BASIS' && (
                <label className="block">
                  <input
                    type="radio"
                    name="source"
                    checked={source === f.id}
                    onChange={() => {
                      setSource(f.id);
                      onDirty(true);
                    }}
                  />{' '}
                  Dùng làm nguồn thẩm quyền
                </label>
              )}
            </div>
          );
        })}
      </fieldset>
      <form
        onChange={() => onDirty(true)}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const fields = new FormData(event.currentTarget);
          const get = (name: string) => String(fields.get(name) ?? '').trim();
          const representation = {
            ...draft.representation,
            sourceFileId: source,
            validFrom: get('validFrom'),
            validTo: get('validTo') || null,
          };
          if (
            source !== draft.representation.sourceFileId ||
            representation.validFrom !== draft.representation.validFrom ||
            representation.validTo !== draft.representation.validTo
          ) {
            representation.checkedAt = null;
            representation.checkEvidenceFileId = null;
          }
          save.mutate({
            externalAccountReference: draft.externalAccountReference,
            representation,
            documents: links,
            terms: {
              ...draft.terms,
              startOn: get('start'),
              endExclusive: get('end') || null,
              feeVnd: get('fee'),
              feePayer: get('payer') as Dossier['terms']['feePayer'],
            },
          });
        }}
      >
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <label>
            Phí (VND)
            <input
              className={field}
              name="fee"
              required
              inputMode="numeric"
              pattern="0|[1-9][0-9]{0,9}"
              defaultValue={draft.terms.feeVnd}
            />
          </label>
          <label>
            Bên trả phí
            <select className={field} name="payer" defaultValue={draft.terms.feePayer}>
              <option value="BENEFICIARY">Bên thụ hưởng</option>
              <option value="UNAGREED">Chưa thống nhất</option>
            </select>
          </label>
          <label>
            Ngày bắt đầu dịch vụ
            <input
              className={field}
              type="date"
              name="start"
              required
              defaultValue={draft.terms.startOn}
            />
          </label>
          {draft.terms.termKind === 'FIXED' && (
            <label>
              Ngày hết hạn (loại trừ)
              <input
                className={field}
                type="date"
                name="end"
                required
                defaultValue={draft.terms.endExclusive ?? ''}
              />
            </label>
          )}
          <label>
            Thẩm quyền từ ngày
            <input
              className={field}
              type="date"
              name="validFrom"
              required
              defaultValue={draft.representation.validFrom}
            />
          </label>
          <label>
            Hết thẩm quyền (loại trừ)
            <input
              className={field}
              type="date"
              name="validTo"
              defaultValue={draft.representation.validTo ?? ''}
            />
          </label>
          <Button type="submit" size="sm" isLoading={save.isPending}>
            Lưu nháp · {links.length} tài liệu
          </Button>
        </fieldset>
      </form>
    </section>
  );
}
