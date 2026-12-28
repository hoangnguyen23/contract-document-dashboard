import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, ChevronRight, Cpu, Play, ShieldX, Square, XCircle } from 'lucide-react';
import { PageHeader, LoadError } from '@/components/ui/Page';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import type { Evaluation, EvaluationDocument, EvaluationScore } from '@/types/archive';
import { useExtractionStatus } from '@/features/documents/AiPanel';

const known = (s: EvaluationScore) => s.correct + s.wrong + s.missed;
const pct = (s: EvaluationScore) => (known(s) ? Math.round((s.correct * 1000) / known(s)) / 10 : null);
const pctText = (s: EvaluationScore) => (pct(s) == null ? '—' : `${pct(s)!.toLocaleString('vi-VN')}%`);
const statusLabels = { RUNNING: 'Đang chạy', DONE: 'Đã xong', FAILED: 'Lỗi', CANCELLED: 'Đã dừng' } as const;

/** A headline number with its explanation. */
function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="p-4">
      <p className="eyebrow">{label}</p>
      <p className="mt-1 text-[28px] leading-none font-semibold tabular-nums text-slate-900 dark:text-white">{value}</p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 text-pretty">{hint}</p>
    </Card>
  );
}

/** One thin bar: the share of documents with a saved value that the side read correctly. */
function Meter({ score, tone, label }: { score: EvaluationScore; tone: 'rule' | 'ai' | 'combined'; label: string }) {
  const value = pct(score);
  return (
    <div className="flex items-center gap-2" title={`${label}: đúng ${score.correct}, sai ${score.wrong}, bỏ trống ${score.missed}, thừa ${score.extra}`}>
      <div className="h-2 w-24 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        {value != null && <div className={'h-full rounded-full ' + (tone === 'combined' ? 'bg-emerald-500' : tone === 'ai' ? 'bg-indigo-500' : 'bg-slate-400 dark:bg-slate-500')} style={{ width: `${value}%` }} />}
      </div>
      <span className="w-12 text-right tabular-nums text-sm text-slate-800 dark:text-slate-200">{pctText(score)}</span>
    </div>
  );
}

const Mark = ({ ok, value }: { ok: boolean | null; value: string | null }) => (
  <span className="inline-flex items-start gap-1 break-words">
    {value == null ? <span className="text-slate-400">—</span>
      : ok ? <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600" aria-label="đúng" />
        : <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-rose-600" aria-label="sai" />}
    {value}
  </span>
);

function DocumentRow({ doc, combined }: { doc: EvaluationDocument; combined: boolean }) {
  const [open, setOpen] = useState(false);
  const aiRight = doc.fields.filter((f) => f.aiOk).length, ruleRight = doc.fields.filter((f) => f.ruleOk).length;
  const combinedRight = doc.fields.filter((f) => f.combinedOk).length;
  const withTruth = doc.fields.filter((f) => f.truth != null).length;
  return (
    <Fragment>
      <tr className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer" onClick={() => setOpen(!open)}>
        <td className="py-2 pl-3 pr-2">{open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
        <td className="py-2 pr-3"><span className="font-medium text-slate-800 dark:text-slate-200">{doc.title}</span><span className="block text-xs text-slate-500">{doc.dossierCode} · {doc.typeName}</span></td>
        <td className="py-2 pr-3 tabular-nums">{ruleRight}/{withTruth}</td>
        <td className="py-2 pr-3 tabular-nums">{aiRight}/{withTruth}</td>
        {combined && <td className="py-2 pr-3 tabular-nums font-medium">{combinedRight}/{withTruth}</td>}
        <td className="py-2 pr-3 tabular-nums text-slate-500">{doc.aiAvailable ? `${(doc.millis / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây` : doc.aiMessage ?? 'AI không chạy'}</td>
      </tr>
      {open && (
        <tr><td colSpan={combined ? 6 : 5} className="px-3 pb-3">
          <table className="w-full text-xs">
            <thead className="text-slate-500"><tr><th className="text-left font-medium py-1 pr-3">Trường</th><th className="text-left font-medium pr-3">Đáp án (đã lưu)</th><th className="text-left font-medium pr-3">Quy tắc</th><th className="text-left font-medium pr-3">AI</th>{combined && <th className="text-left font-medium pr-3">Kết hợp (gợi ý)</th>}</tr></thead>
            <tbody>
              {doc.fields.map((f) => (
                <tr key={f.key} className="border-t border-slate-100 dark:border-slate-800 align-top">
                  <td className="py-1 pr-3 text-slate-600 dark:text-slate-400">{f.label}</td>
                  <td className="py-1 pr-3 text-slate-800 dark:text-slate-200">{f.truth ?? <span className="text-slate-400">không lưu</span>}</td>
                  <td className="py-1 pr-3">{f.ruleOk === null && f.rule == null && !['documentNumber', 'issuedOn', 'expiresOn', 'taxCode', 'companyName', 'representative', 'charterCapital', 'address', 'grantor', 'grantee'].includes(f.key)
                    ? <span className="text-slate-400">không có quy tắc</span> : <Mark ok={f.truth == null ? false : f.ruleOk} value={f.rule} />}</td>
                  <td className="py-1 pr-3">
                    <Mark ok={f.truth == null ? false : f.aiOk} value={f.ai} />
                    {f.aiRejected && <span className="block text-amber-700 dark:text-amber-400"><ShieldX className="inline w-3 h-3" /> Đã chặn “{f.aiRejected}”: {f.aiRejectedReason}</span>}
                  </td>
                  {combined && <td className="py-1 pr-3"><Mark ok={f.truth == null ? false : f.combinedOk} value={f.combined} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </td></tr>
      )}
    </Fragment>
  );
}

function Results({ e }: { e: Evaluation }) {
  return (
    <div className="space-y-6">
      <div className={`grid gap-4 sm:grid-cols-2 ${e.combined ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
        {e.combined && <Tile label="Gợi ý đúng (AI kết hợp quy tắc)" value={pctText(e.combined)} hint={`${e.combined.correct} trên ${known(e.combined)} giá trị đã lưu; đây là giá trị người dùng thấy.`} />}
        <Tile label="Riêng AI điền đúng" value={pctText(e.ai)} hint={`${e.ai.correct} trên ${known(e.ai)} giá trị đã lưu, mọi trường.`} />
        <Tile label="Quy tắc cũ điền đúng" value={pctText(e.rule)} hint={`${e.rule.correct} trên ${known(e.rule)} giá trị; trường quy tắc không đọc được tính là bỏ trống.`} />
        <Tile label="Chỉ trên trường quy tắc đọc được" value={`${pctText(e.aiOnRuleFields)} / ${pctText(e.ruleOnRuleFields)}`} hint="AI / quy tắc, trên số hiệu, ngày, mã số thuế, tên, người đại diện, vốn, địa chỉ." />
        <Tile label="Giá trị AI bịa bị chặn" value={String(e.blockedWrong)} hint={`Không có trong chữ gốc hoặc sai định dạng nên bị bỏ${e.blockedRight ? `; có ${e.blockedRight} giá trị đúng bị bỏ nhầm (kiểm tra chặt quá)` : ''}. Thời gian trung bình ${(e.averageMillis / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây/tài liệu.`} />
      </div>

      <Card className="overflow-x-auto">
        <div className="flex flex-wrap items-center gap-4 px-4 pt-4 text-xs text-slate-600 dark:text-slate-400">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mr-auto">Theo từng trường</h2>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-full bg-slate-400" /> Quy tắc cũ</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-full bg-indigo-500" /> AI</span>
          {e.combined && <span className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-full bg-emerald-500" /> Kết hợp</span>}
        </div>
        <table className="w-full text-sm mt-2">
          <thead className="text-xs text-slate-500"><tr>
            <th className="text-left font-medium px-4 py-2">Trường</th><th className="text-left font-medium pr-3">Có đáp án</th>
            <th className="text-left font-medium pr-3">Quy tắc đúng</th><th className="text-left font-medium pr-3">AI đúng</th>
            {e.combined && <th className="text-left font-medium pr-3">Kết hợp đúng</th>}
            <th className="text-left font-medium pr-3">AI sai / bỏ trống</th><th className="text-left font-medium pr-4">Bịa bị chặn</th>
          </tr></thead>
          <tbody>
            {e.fields.map((f) => (
              <tr key={f.key} className="border-t border-slate-100 dark:border-slate-800">
                <td className="px-4 py-2 text-slate-800 dark:text-slate-200">{f.label}</td>
                <td className="pr-3 tabular-nums">{f.withTruth}</td>
                <td className="pr-3">{f.hasRule ? <Meter score={f.rule} tone="rule" label="Quy tắc" /> : <span className="text-xs text-slate-400">không có quy tắc</span>}</td>
                <td className="pr-3"><Meter score={f.ai} tone="ai" label="AI" /></td>
                {e.combined && <td className="pr-3"><Meter score={f.combined} tone="combined" label="Kết hợp" /></td>}
                <td className="pr-3 tabular-nums text-slate-600 dark:text-slate-400">{f.ai.wrong} / {f.ai.missed}</td>
                <td className="pr-4 tabular-nums">{f.blockedWrong}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
          Tỷ lệ đúng = số tài liệu đọc đúng / số tài liệu có giá trị đã lưu cho trường đó. Thông tin chính chỉ được tính trên tài liệu đã có người xác nhận.
        </p>
      </Card>

      <Card className="overflow-x-auto">
        <h2 className="px-4 pt-4 text-sm font-semibold text-slate-900 dark:text-white">Từng tài liệu ({e.documents.length})</h2>
        <table className="w-full text-sm mt-2">
          <thead className="text-xs text-slate-500"><tr><th className="w-8" /><th className="text-left font-medium py-2 pr-3">Tài liệu</th>
            <th className="text-left font-medium pr-3">Quy tắc đúng</th><th className="text-left font-medium pr-3">AI đúng</th>{e.combined && <th className="text-left font-medium pr-3">Kết hợp đúng</th>}<th className="text-left font-medium pr-3">Thời gian AI</th></tr></thead>
          <tbody>{e.documents.map((d) => <DocumentRow key={d.id} doc={d} combined={!!e.combined} />)}</tbody>
        </table>
      </Card>
    </div>
  );
}

/** Compares the AI with the old rules on the documents in the archive, against the values people saved. */
export default function AiAccuracyPage() {
  const client = useQueryClient();
  const { showApiError } = useToast();
  const status = useExtractionStatus();
  const latest = useQuery({
    queryKey: ['ai-evaluation'],
    queryFn: archiveApi.latestEvaluation,
    refetchInterval: (q) => (q.state.data?.evaluation?.status === 'RUNNING' ? 2000 : false),
  });
  const start = useMutation({ mutationFn: archiveApi.startEvaluation, onSuccess: () => client.invalidateQueries({ queryKey: ['ai-evaluation'] }), onError: showApiError });
  const cancel = useMutation({ mutationFn: (id: string) => archiveApi.cancelEvaluation(id), onSuccess: () => client.invalidateQueries({ queryKey: ['ai-evaluation'] }), onError: (err) => showApiError(err) });
  const e = latest.data?.evaluation;
  const running = e?.status === 'RUNNING';

  return (
    <div>
      <PageHeader title="Độ chính xác của AI"
        description="So sánh tỷ lệ điền đúng của riêng quy tắc, riêng AI (Gemini của Google, gọi qua mạng: chữ của từng tài liệu được gửi tới Google) và của hai bên kết hợp, trên các tài liệu đang lưu. Đáp án là giá trị con người đã lưu: số hiệu, ngày ban hành, ngày hết hạn và thông tin chính đã xác nhận."
        actions={running
          ? <Button variant="outline" onClick={() => cancel.mutate(e.id)} isLoading={cancel.isPending}><Square className="w-4 h-4" /> Dừng</Button>
          : <Button onClick={() => start.mutate()} isLoading={start.isPending} disabled={!status.data?.available}><Play className="w-4 h-4" /> Chạy đánh giá</Button>} />

      <Card className="p-4 mb-6 flex flex-wrap items-center gap-3 text-sm">
        <Cpu className="w-5 h-5 text-indigo-500" />
        <span className="text-slate-700 dark:text-slate-300">Mô hình: <b>{status.data?.model ?? '…'}</b> qua Gemini API của Google</span>
        {status.data && (status.data.available ? <Badge variant="emerald">Đang chạy</Badge> : <Badge variant="amber">Không chạy</Badge>)}
        {status.data?.message && <span className="text-xs text-slate-500">{status.data.message}</span>}
      </Card>

      {latest.error && <LoadError error={latest.error} onRetry={() => void latest.refetch()} />}
      {latest.data && !e && <p className="text-sm text-slate-500">Chưa có lượt đánh giá nào. Bấm “Chạy đánh giá” để bắt đầu; mỗi tài liệu mất vài giây.</p>}
      {e && (
        <div className="space-y-6">
          <div className="space-y-2">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Lượt gần nhất: {formatDateTime(e.startedAt)}{e.startedByName ? ` · ${e.startedByName}` : ''} · mô hình {e.model} ·{' '}
              <Badge variant={e.status === 'DONE' ? 'emerald' : running ? 'indigo' : 'amber'}>{statusLabels[e.status]}</Badge>
              {e.message && <span className="ml-2">{e.message}</span>}
            </p>
            {running && (
              <div role="progressbar" aria-valuemin={0} aria-valuemax={e.total} aria-valuenow={e.done} aria-label="Tiến độ đánh giá" className="space-y-1">
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-indigo-500 transition-[width]" style={{ width: `${(e.done * 100) / Math.max(1, e.total)}%` }} />
                </div>
                <p className="text-xs text-slate-500">Đã đọc {e.done}/{e.total} tài liệu; kết quả cập nhật sau mỗi tài liệu.</p>
              </div>
            )}
          </div>
          {e.documents.length > 0 && <Results e={e} />}
        </div>
      )}
    </div>
  );
}
