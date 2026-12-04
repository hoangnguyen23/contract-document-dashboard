import type { Assessment, Code, SourceFile } from './assessment';
import type { MandatoryCheck } from '@/types/business';

export const field =
  'block mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-slate-100';
const labels = {
  AUTHORITY_CURRENT: 'Thẩm quyền hiện tại',
  LEGAL_CONDITION: 'Điều kiện pháp lý',
  SERVICE_READINESS: 'Sẵn sàng cung cấp dịch vụ',
};
export function MandatoryFields({
  value,
  onChange,
  sources,
  required,
}: {
  value: Assessment;
  onChange: (value: Assessment) => void;
  sources: SourceFile[];
  required: Code[];
}) {
  return (
    <div className="space-y-3 text-xs text-slate-200">
      <p>
        Đánh giá từng điều kiện áp dụng, ghi căn cứ và chọn chứng từ liên quan nếu có. Cần ít nhất một
        điều kiện. Dấu * chỉ điều kiện phải đánh giá lại.
      </p>
      {(Object.keys(labels) as Code[]).map((code) => {
        const current = value[code];
        function edit(patch: Partial<MandatoryCheck>) {
          if (!current && !patch.result) return;
          onChange({
            ...value,
            [code]: {
              code,
              result: current?.result ?? patch.result!,
              basis: current?.basis ?? '',
              evidenceFileIds: current?.evidenceFileIds ?? [],
              ...patch,
              checkedAt: new Date().toISOString(),
            },
          });
        }
        return (
          <fieldset key={code} className="space-y-2 rounded-xl border border-slate-700 p-3">
            <legend>
              {labels[code]} {required.includes(code) && '*'}
            </legend>
            <select
              className={field}
              aria-label={labels[code]}
              value={current?.result ?? ''}
              onChange={(event) => {
                if (event.target.value)
                  edit({ result: event.target.value as MandatoryCheck['result'] });
                else {
                  const next = { ...value };
                  delete next[code];
                  onChange(next);
                }
              }}
            >
              <option value="">Chưa chọn kết quả</option>
              <option value="PASS">Đạt</option>
              <option value="BLOCK">Không đạt</option>
              <option value="REVIEW_REQUIRED">Cần rà soát</option>
            </select>
            {current && (
              <>
                <label className="block">
                  Căn cứ đánh giá
                  <textarea
                    className={field}
                    maxLength={1000}
                    value={current.basis}
                    onChange={(e) => edit({ basis: e.target.value })}
                  />
                </label>
                {sources.map(({ fileId, purpose }) => (
                  <label key={fileId} className="block break-all">
                    <input
                      type="checkbox"
                      checked={current.evidenceFileIds.includes(fileId)}
                      onChange={(e) =>
                        edit({
                          evidenceFileIds: e.target.checked
                            ? [...current.evidenceFileIds, fileId]
                            : current.evidenceFileIds.filter((id) => id !== fileId),
                        })
                      }
                    />{' '}
                    {purpose} · {fileId}
                  </label>
                ))}
              </>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
