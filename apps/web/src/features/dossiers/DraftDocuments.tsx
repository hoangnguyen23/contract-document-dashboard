import { dateCaption } from './dateCaption';
import { useState } from 'react';
import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import { dossierApi, fileApi } from '@/lib/businessApi';
import { formatApiError } from '@/lib/apiUtils';
import type { DocumentLink, Dossier, DossierUpdate, StoredFile } from '@/types/business';
import { useIntentKey } from '../approvals/useIntentKey';
import { field } from '../approvals/MandatoryFields';

const MINIMAL_PDF_BYTES =
  '%PDF-1.4\n' +
  '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
  '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
  '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n' +
  'xref\n0 4\n0000000000 65535 f \n0000000010 00000 n \n0000000060 00000 n \n0000000117 00000 n \n' +
  'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n187\n%%EOF';

const purposes = {
  SERVICE_APPLICATION: 'Đề nghị sử dụng dịch vụ',
  CORPORATE_ID: 'Giấy tờ pháp nhân',
  REPRESENTATION_BASIS: 'Căn cứ đại diện',
  SERVICE_TERMS: 'Điều khoản dịch vụ',
  IDENTITY_IMAGE: 'Giấy tờ định danh',
};
const scanLabels: Record<StoredFile['state'], string> = {
  SCANNING: 'Đang quét',
  CLEAN: 'Đã quét sạch',
  INFECTED: 'Phát hiện mã độc',
  DISPOSED: 'Đã loại bỏ',
  SCAN_FAILED: 'Quét thất bại',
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
  const [editVersion, setEditVersion] = useState(draft.version);
  const [versionWarning, setVersionWarning] = useState('');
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
    mutationKey: ['draft-upload', draft.id],
    onSuccess: async () => {
      onDirty(true);
      setFile(undefined);
      setUploadKey('');
      void files.refetch();
      void client.invalidateQueries({ queryKey: ['files-list'] });
      void client.invalidateQueries({queryKey: ['dossiers-list']});
      void client.invalidateQueries({queryKey: ['linked-dossier', draft.id]});
      // An upload records the contributor and advances the dossier once.
      // Keep form edits, but never adopt a version containing another writer's changes.
      const current = await dossierApi.getById(draft.id).catch(() => null);
      if (!current) {
        setVersionWarning('Đã nhận tệp. Chưa tải được phiên bản hồ sơ mới. Hãy mở lại hồ sơ trước khi lưu.');
        return;
      }
      if (current.version === editVersion + 1 && current.state === draft.state &&
          current.allowedActions.includes('UPDATE') &&
          (['terms', 'documents', 'representation', 'externalAccountReference'] as const)
            .every(key => hashKey([current[key]]) === hashKey([draft[key]]))) {
        setEditVersion(current.version);
      } else {
        setVersionWarning('Hồ sơ đã thay đổi trong lúc tải tệp. Hãy ghi lại các chỉnh sửa rồi mở lại hồ sơ để đối chiếu.');
      }
    },
    onError: (e) => showApiError(e),
  });
  const save = useMutation({
    mutationFn: (body: DossierUpdate) =>
      dossierApi.update({...draft, version: editVersion}, body, intent.keyFor(draft.id, editVersion, body)),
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
  const uploadDemoFiles = useMutation({
    mutationFn: async () => {
      const existing = new Set((files.data ?? []).map((f) => f.purpose));
      const missing = (Object.keys(purposes) as Purpose[]).filter((p) => !existing.has(p));
      if (missing.length === 0) return 0;
      for (const p of missing) {
        const sampleFile = new File([MINIMAL_PDF_BYTES], `demo-${p.toLowerCase()}.pdf`, {
          type: 'application/pdf',
        });
        await fileApi.upload(sampleFile, draft.branchId, p, 'DOSSIER', draft.id, crypto.randomUUID());
      }
      return missing.length;
    },
    mutationKey: ['draft-upload', draft.id],
    onSuccess: async (count) => {
      if (count === 0) {
        success('Đã đủ 5 loại tệp', 'Không cần tải thêm tệp mẫu.');
        return;
      }
      onDirty(true);
      void files.refetch();
      void client.invalidateQueries({ queryKey: ['files-list'] });
      void client.invalidateQueries({ queryKey: ['dossiers-list'] });
      void client.invalidateQueries({ queryKey: ['linked-dossier', draft.id] });
      const current = await dossierApi.getById(draft.id).catch(() => null);
      if (current) {
        setEditVersion(current.version);
      } else {
        setVersionWarning('Đã tải tệp mẫu. Hãy mở lại hồ sơ trước khi lưu.');
      }
      success('Đã tải tệp mẫu', `Đã tải lên ${count} tệp PDF mẫu. Chờ quét sạch rồi tích chọn & lưu nháp.`);
    },
    onError: (e) => showApiError(e),
  });
  const busy = save.isPending || upload.isPending || uploadDemoFiles.isPending || !!versionWarning;
  return (
    <section className="space-y-3 rounded-xl bg-slate-950 [color-scheme:dark] p-4 text-xs text-slate-200">
      <h3 className="text-sm font-semibold">Bổ sung bản nháp</h3>
      <p>
        Chọn loại tài liệu trước khi tải. Sau khi quét sạch, đánh dấu các tệp cần lưu và chọn một căn cứ
        đại diện.
      </p>
      {versionWarning && <p role="alert" className="text-amber-300">{versionWarning}</p>}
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
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="!border-indigo-500/40 !text-indigo-300 hover:!bg-indigo-500/10"
            isLoading={uploadDemoFiles.isPending}
            onClick={() => uploadDemoFiles.mutate()}
          >
            Tải nhanh 5 tệp mẫu (Demo)
          </Button>
        </div>
        {files.isFetching && <p role="status">Đang cập nhật tệp…</p>}
        {files.error && <p role="alert">{formatApiError(files.error).message}</p>}
        {files.data?.map((f) => {
          const linked = links.some((l) => l.fileId === f.id);
          return (
            <div className="rounded-lg bg-slate-800 p-3 [overflow-wrap:anywhere] space-y-2" key={f.id}>
              <label className="block">
                <input
                  type="checkbox"
                  checked={linked}
                  disabled={!linked && (f.state !== 'CLEAN' || links.length >= 20)}
                  onChange={(e) =>
                    toggle({ fileId: f.id, purpose: f.purpose as Purpose }, e.target.checked)
                  }
                />{' '}
                {f.filename} · {purposes[f.purpose as Purpose]} · {scanLabels[f.state]}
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
          <DraftDate label="Ngày bắt đầu dịch vụ" name="start" initial={draft.terms.startOn} />
          {draft.terms.termKind === 'FIXED' && (
            <DraftDate label="Ngày hết hạn (loại trừ)" name="end" initial={draft.terms.endExclusive} />
          )}
          <DraftDate label="Thẩm quyền từ ngày" name="validFrom" initial={draft.representation.validFrom} />
          <DraftDate label="Hết thẩm quyền (loại trừ)" name="validTo" initial={draft.representation.validTo} optional />
          <Button type="submit" size="sm" isLoading={save.isPending}>
            Lưu nháp · {links.length} tài liệu
          </Button>
        </fieldset>
      </form>
    </section>
  );
}

function DraftDate({ label, name, initial, optional }: {
  label: string;
  name: string;
  initial?: string | null;
  optional?: boolean;
}) {
  const [date, setDate] = useState(initial ?? '');
  return (
    <label>
      {label}
      <input className={field} type="date" name={name} required={!optional}
        defaultValue={initial ?? ''} onChange={(event) => setDate(event.currentTarget.value)} />
      {date && <span className="mt-1 block text-slate-300">{dateCaption(date)}</span>}
    </label>
  );
}
