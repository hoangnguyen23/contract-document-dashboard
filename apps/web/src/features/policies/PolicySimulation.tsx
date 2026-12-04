import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { apiClient } from '@/lib/api';
import { formatApiError } from '@/lib/apiUtils';
import { Field, Options, panelStyle } from '../branch-operations/OperationFields';
import { displayTime, isUuid, vietnamTime } from '../branch-operations/operations';
import type { Policy } from './policy';

type Result = {
  evaluation: null | {
    route: string;
    factsHash: string;
    evaluatedAt: string;
    configHash: string;
    results: {
      ruleId: string;
      result: string;
      message: string;
      sourceKind: string;
      sourceVersion: string;
      expected?: unknown;
      actual?: unknown;
    }[];
  };
  regressionReport: Policy['regressionReport'];
};
const purposes = [
  'SERVICE_APPLICATION',
  'CORPORATE_ID',
  'REPRESENTATION_BASIS',
  'SERVICE_TERMS',
  'IDENTITY_IMAGE',
];
const checkNames = ['AUTHORITY_CURRENT', 'LEGAL_CONDITION', 'SERVICE_READINESS'];
const outcomes = { PASS: 'Đạt', BLOCK: 'Không đạt', REVIEW_REQUIRED: 'Cần xem lại' };

export function PolicySimulation({ policy }: { policy: Policy }) {
  const [mode, setMode] = useState<'FACTS' | 'REGRESSION'>('FACTS');
  const [simulationSourceId] = useState(() => crypto.randomUUID());
  const [term, setTerm] = useState('FIXED');
  const [error, setError] = useState('');
  const run = useMutation({
    mutationFn: async (body: unknown) =>
      (await apiClient.post<Result>('/api/v1/policies/' + policy.id + '/simulation', body)).data,
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (run.isPending) return;
    setError('');
    if (mode === 'REGRESSION') {
      run.mutate({ mode, corpusVersion: 'POLICY-CORPUS-1' });
      return;
    }
    const fields = new FormData(event.currentTarget);
    const get = (name: string) => String(fields.get(name) ?? '').trim();
    const contributorIds = get('contributors')
      .split(/[\s,]+/)
      .filter(Boolean);
    const candidateL1Id = get('candidateL1Id') || null;
    const candidateL2Id = get('candidateL2Id') || null;
    if (
      contributorIds.length < 1 ||
      contributorIds.length > 20 ||
      [...contributorIds, candidateL1Id, candidateL2Id].some((id) => id && !isUuid(id)) ||
      new Set(contributorIds).size !== contributorIds.length
    ) {
      setError('Nhập từ 1 đến 20 mã người đóng góp khác nhau. Mỗi mã nhập vào phải là UUID hợp lệ.');
      return;
    }
    const sourceFileId = fields.has('authorityFile') ? simulationSourceId : null;
    const checkedAt = vietnamTime(get('checkedAt'));
    if (checkedAt && !sourceFileId) {
      setError('Cần giả lập nguồn thẩm quyền để giả lập việc xác minh.');
      return;
    }
    const mandatoryChecks = checkNames
      .filter((code) => get(code))
      .map((code) => ({
        code,
        result: get(code),
        basis: get(code + 'Basis'),
        checkedAt: vietnamTime(get(code + 'When')),
        evidenceFileIds: [],
      }));
    if (mandatoryChecks.some((item) => !item.basis || !item.checkedAt)) {
      setError('Thêm căn cứ và thời điểm cho mỗi đánh giá được nhập.');
      return;
    }
    const pricingMode = get('pricingMode');
    run.mutate({
      mode,
      facts: {
        terms: {
          currency: 'VND',
          feeVnd: get('feeVnd'),
          feePayer: get('feePayer'),
          pricingMode,
          termKind: term,
          startOn: get('startOn'),
          endExclusive: term === 'FIXED' ? get('endExclusive') : null,
          clauseVersion: pricingMode === 'STANDARD_TARIFF' ? 'TARIFF-ACK-7D-1' : 'NEGOTIATED-VA-1',
        },
        representation: {
          basisType: get('basisType'),
          personName: get('personName'),
          title: get('title'),
          scopeText: get('scopeText'),
          validFrom: get('validFrom'),
          validTo: get('validTo') || null,
          issuerReference: get('issuerReference'),
          sourceFileId,
          checkedAt,
          checkEvidenceFileId: checkedAt ? sourceFileId : null,
          knownRevocationAt: vietnamTime(get('revocation')),
        },
        documents: purposes
          .filter((purpose) => fields.has(purpose))
          .map((purpose) => ({
            purpose,
            clean: fields.has(purpose + 'Clean'),
            humanVerified: fields.has(purpose + 'Verified'),
          })),
        contributorIds,
        candidateL1Id,
        candidateL2Id,
        mandatoryChecks,
      },
    });
  }
  return (
    <details className={panelStyle}>
      <summary className="font-semibold">Mô phỏng chính sách</summary>
      <p>Dùng giả định do bạn nhập để xem tuyến xét duyệt. Kết quả mô phỏng chỉ để đối chiếu.</p>
      <form onSubmit={submit} className="space-y-3">
        <label>
          Chế độ{' '}
          <select
            value={mode}
            className="rounded border"
            onChange={(event) => {
              setMode(event.target.value as typeof mode);
              run.reset();
              setError('');
            }}
          >
            <option value="FACTS">Giả lập một hồ sơ</option>
            <option value="REGRESSION">Chạy bộ tình huống chuẩn</option>
          </select>
        </label>
        {mode === 'FACTS' && (
          <fieldset disabled={run.isPending} className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Phí VND"
              name="feeVnd"
              required
              pattern="0|[1-9][0-9]{0,9}"
              defaultValue={policy.config.referenceFeeVnd}
            />
            <Options
              label="Bên trả phí"
              name="feePayer"
              values={{ BENEFICIARY: 'Bên thụ hưởng', UNAGREED: 'Chưa thống nhất' }}
              defaultValue="BENEFICIARY"
            />
            <Options
              label="Biểu phí"
              name="pricingMode"
              values={{ NEGOTIATED_FIXED: 'Phí thỏa thuận', STANDARD_TARIFF: 'Biểu phí chuẩn' }}
              defaultValue="NEGOTIATED_FIXED"
            />
            <label>
              Kỳ hạn{' '}
              <select
                value={term}
                className="rounded border"
                onChange={(event) => setTerm(event.target.value)}
              >
                <option value="FIXED">Có thời hạn</option>
                <option value="OPEN_ENDED">Mở</option>
              </select>
            </label>
            <Field label="Ngày bắt đầu" name="startOn" type="date" required />
            {term === 'FIXED' && (
              <Field label="Ngày hết hạn, loại trừ" name="endExclusive" type="date" required />
            )}
            <Options
              label="Căn cứ đại diện"
              name="basisType"
              values={{ LEGAL_REPRESENTATIVE: 'Đại diện pháp luật', POWER_OF_ATTORNEY: 'Ủy quyền' }}
              defaultValue="LEGAL_REPRESENTATIVE"
            />
            <Field label="Người đại diện giả định" name="personName" maxLength={120} required />
            <Field label="Chức danh" name="title" maxLength={120} required />
            <Field label="Phạm vi đại diện" name="scopeText" maxLength={1000} required />
            <Field label="Mã căn cứ đại diện" name="issuerReference" maxLength={200} required />
            <Field label="Thẩm quyền từ ngày" name="validFrom" type="date" required />
            <Field label="Hết thẩm quyền" name="validTo" type="date" />
            <label>
              <input type="checkbox" name="authorityFile" /> Có tài liệu đại diện giả định
            </label>
            <Field label="Giờ đã xác minh (Việt Nam)" name="checkedAt" type="datetime-local" step={1} />
            <Field
              label="Giờ biết thông tin thu hồi (Việt Nam)"
              name="revocation"
              type="datetime-local"
              step={1}
            />
            <Field label="Mã người duyệt L1" name="candidateL1Id" />
            <Field label="Mã người duyệt L2" name="candidateL2Id" />
            <Field label="Mã người đóng góp, cách nhau bằng dấu phẩy" name="contributors" required />
            <fieldset className="space-y-2 sm:col-span-2">
              <legend className="font-semibold">Giả định tài liệu</legend>
              {purposes.map((purpose) => (
                <div className="flex flex-wrap gap-3" key={purpose}>
                  <label>
                    <input type="checkbox" name={purpose} /> {purpose}
                  </label>
                  <label>
                    <input type="checkbox" name={purpose + 'Clean'} /> Đã quét sạch
                  </label>
                  <label>
                    <input type="checkbox" name={purpose + 'Verified'} /> Đã xác minh
                  </label>
                </div>
              ))}
            </fieldset>
            {checkNames.map((code) => (
              <fieldset className="space-y-2 sm:col-span-2" key={code}>
                <Options label={code} name={code} values={outcomes} allowEmpty />
                <Field label="Căn cứ giả định" name={code + 'Basis'} maxLength={1000} />
                <Field
                  label="Giờ đánh giá (Việt Nam)"
                  name={code + 'When'}
                  type="datetime-local"
                  step={1}
                />
              </fieldset>
            ))}
          </fieldset>
        )}
        <Button type="submit" size="sm" isLoading={run.isPending}>
          Chạy mô phỏng
        </Button>
      </form>
      {(error || run.error) && <p role="alert">{error || formatApiError(run.error).message}</p>}
      {run.data?.evaluation && (
        <div className="space-y-2">
          <h3 className="font-semibold">
            Tuyến duyệt {run.data.evaluation.route} · {displayTime(run.data.evaluation.evaluatedAt)}
          </h3>
          <p className="break-all">Hash dữ liệu {run.data.evaluation.factsHash}</p>
          <ul className="space-y-2">
            {run.data.evaluation.results.map((rule) => (
              <li key={rule.ruleId}>
                <strong>
                  {rule.ruleId} · {rule.result}
                </strong>
                <p>
                  {rule.message} · {rule.sourceKind} {rule.sourceVersion}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {run.data?.regressionReport && (
        <div className="space-y-2">
          <strong>
            {run.data.regressionReport.corpusVersion} ·{' '}
            {run.data.regressionReport.passed ? 'Đạt' : 'Có sai khác'}
          </strong>
          <ul>
            {run.data.regressionReport.results.map((item) => (
              <li key={item.scenarioId}>
                {item.scenarioId} · Dự kiến {item.expectedRoute} · Kết quả {item.actualRoute}
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
