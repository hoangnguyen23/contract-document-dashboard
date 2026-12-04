import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fileApi } from '@/lib/businessApi';
import { approvalApi } from '@/lib/governanceApi';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/ui/Button';
import type {
  Round,
  RoundSnapshot,
  EvidenceCheck,
  RoundCommandVerifyEvidence,
} from '@/types/governance';
import { useIntentKey } from './useIntentKey';
import { field, MandatoryFields } from './MandatoryFields';
import { collectChecks, sourceFiles, type Assessment } from './assessment';

function EvidenceFile({ id }: { id: string }) {
  const { showApiError } = useToast();
  const file = useQuery({
    queryKey: ['review-file', id],
    queryFn: () => fileApi.getById(id),
    retry: false,
  });
  const f = file.data;
  if (!f) return <p>{file.isError ? 'Không đọc được thông tin tệp.' : 'Đang đọc thông tin tệp…'}</p>;
  const full = f.allowedActions.includes('DOWNLOAD_FULL');
  return (
    <div className="space-y-1 break-all">
      <p>
        {f.filename} · {f.state} · {f.sizeBytes} byte
      </p>
      <p className="font-mono text-slate-400">SHA-256 {f.sha256}</p>
      {(full || f.allowedActions.includes('DOWNLOAD_REDACTED')) && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() =>
            void fileApi
              .download(id, f.filename, full ? 'FULL' : 'REDACTED')
              .catch((e) => showApiError(e))
          }
        >
          {full ? 'Tải bản đầy đủ' : 'Tải bản che thông tin'}
        </Button>
      )}
    </div>
  );
}

export function ReviewEvidence({
  round,
  snapshot,
  onSaved,
}: {
  round: Round;
  snapshot: RoundSnapshot;
  onSaved: (r: Round) => void;
}) {
  const { showApiError } = useToast();
  const intent = useIntentKey();
  const [conditions, setConditions] = useState<Assessment>({});
  const save = useMutation({
    mutationFn: (body: RoundCommandVerifyEvidence) =>
      approvalApi.command(round, body, intent.keyFor(round.id, round.version, body)),
    onSuccess: onSaved,
    onError: (e) => showApiError(e),
  });
  if (snapshot.targetKind !== round.targetKind || snapshot.revision.id !== round.revisionId) {
    return <p role="alert">Bản chốt không khớp vòng duyệt. Tải lại trước khi tiếp tục.</p>;
  }
  const sources =
    snapshot.targetKind === 'CONTROL_REQUEST'
      ? snapshot.revision.evidenceFileIds.map((fileId) => ({ fileId, purpose: 'Bằng chứng kiểm soát' }))
      : sourceFiles(snapshot.revision);
  const requiredCodes = round.mandatoryChecks.map(check => check.code);
  if (round.targetKind === 'CONTROL_REQUEST') {
    for (const code of ['AUTHORITY_CURRENT', 'LEGAL_CONDITION'] as const) {
      if (!requiredCodes.includes(code)) requiredCodes.push(code);
    }
  }
  const canVerify = round.allowedActions.includes('VERIFY_EVIDENCE');
  return (
    <form
      className="space-y-3 text-slate-200"
      onSubmit={(e) => {
        e.preventDefault();
        if (save.isPending || !canVerify) return;
        const form = new FormData(e.currentTarget);
        const get = (name: string) => String(form.get(name) ?? '').trim();
        const mandatoryChecks = collectChecks(
          conditions,
          requiredCodes,
          sources
        );
        const checks = sources
          .filter((f) => get(f.fileId))
          .map(({ fileId }) => ({
            fileId,
            result: get(fileId) as EvidenceCheck['result'],
            basis: get('basis' + fileId),
            reason: get('reason' + fileId),
            checkedAt: get('time' + fileId),
          }));
        if (
          !mandatoryChecks ||
          !checks.length ||
          checks.length > 20 ||
          checks.some((c) => !c.reason || !c.basis || !c.checkedAt)
        ) {
          showApiError(
            new Error(
              'Điền kết quả, lý do và căn cứ cho 1–20 tệp đã đánh giá và các điều kiện áp dụng.'
            )
          );
          return;
        }
        save.mutate({
          action: 'VERIFY_EVIDENCE',
          authorityChecked: form.has('authority'),
          checks,
          mandatoryChecks,
        });
      }}
    >
      {snapshot.targetKind === 'CONTROL_REQUEST' ? (
        <p>
          {snapshot.revision.kind} · {snapshot.revision.effectOn} · {snapshot.revision.reason}
        </p>
      ) : (
        <p>
          Đại diện {snapshot.revision.representation.personName} ·{' '}
          {snapshot.revision.representation.title} · {snapshot.revision.representation.scopeText} ·{' '}
          {snapshot.revision.representation.validFrom} đến trước{' '}
          {snapshot.revision.representation.validTo ?? 'ngày chưa xác định'}
        </p>
      )}
      {snapshot.targetKind === 'CHANGE' && (
        <p>
          Thay đổi từ {snapshot.revision.effectiveOn} · {snapshot.revision.reason} · Phí mới{' '}
          {snapshot.revision.consolidatedTerms.feeVnd} VND
        </p>
      )}
      <details>
        <summary>Toàn bộ bản chốt</summary>
        <pre className="whitespace-pre-wrap break-all">
          {JSON.stringify(snapshot.revision, null, 2)}
        </pre>
      </details>
      {round.mandatoryChecks.map((c) => (
        <p key={c.code} className="break-words">
          {c.code} · {c.result} · {c.basis}
        </p>
      ))}
      <fieldset disabled={save.isPending} className="space-y-3">
        {sources.map(({ fileId, purpose }) => {
          const previous = round.evidenceChecks.find((c) => c.fileId === fileId);
          return (
            <fieldset
              key={fileId}
              className="space-y-2 rounded-xl border border-slate-700 p-3"
              onChange={(e) => {
                const time = e.currentTarget.querySelector<HTMLInputElement>('input[type=hidden]');
                if (time) time.value = new Date().toISOString();
              }}
            >
              <legend className="break-all">
                {purpose} · {fileId}
              </legend>
              <EvidenceFile id={fileId} />
              {previous && (
                <p>
                  Đã ghi nhận {previous.result} · {previous.reason} · {previous.basis}
                </p>
              )}
              {canVerify && (
                <>
                  <input type="hidden" name={'time' + fileId} />
                  <label className="block">
                    Kết quả kiểm tra
                    <select className={field} name={fileId} defaultValue="">
                      <option value="">Chưa đánh giá</option>
                      <option value="PASS">Đạt</option>
                      <option value="FAIL">Không đạt</option>
                      <option value="NEEDS_CLARIFICATION">Cần làm rõ</option>
                    </select>
                  </label>
                  <label className="block">
                    Căn cứ
                    <input className={field} name={'basis' + fileId} maxLength={500} />
                  </label>
                  <label className="block">
                    Nhận xét
                    <input className={field} name={'reason' + fileId} maxLength={1000} />
                  </label>
                </>
              )}
            </fieldset>
          );
        })}
        {canVerify && (
          <>
            <MandatoryFields
              value={conditions}
              onChange={setConditions}
              sources={sources}
              required={requiredCodes}
            />
            <label className="block">
              <input type="checkbox" name="authority" /> Tôi đã kiểm tra thẩm quyền.
            </label>
            <p>
              Lần lưu mới thay thế đánh giá hiện tại của vòng này. Tệp chưa chọn kết quả sẽ không được
              tính là đã xác minh.
            </p>
            <Button type="submit" size="sm" isLoading={save.isPending}>
              Ghi nhận đánh giá
            </Button>
          </>
        )}
      </fieldset>
    </form>
  );
}
