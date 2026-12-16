import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, FlaskConical, Link2, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { LoadError, LoadingRows, PageHeader } from '@/components/ui/Page';
import { insightApi } from '@/lib/insightApi';
import { auditActionLabels, formatDateTime } from '@/lib/format';
import { IntegrityCard } from './IntegrityCard';
import { tamper, verifyChain, type Checked } from './chain';

const short = (h: string) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '(khởi đầu)');

/** The audit log as a chain of blocks, re-hashed in this browser, with a sandbox that shows how a quiet edit is caught. */
export default function AuditChainPage() {
  const [before, setBefore] = useState<number | undefined>(undefined);
  const chain = useQuery({ queryKey: ['audit-chain', before], queryFn: () => insightApi.chain(before, 12) });
  const [checked, setChecked] = useState<Checked[] | null>(null);
  const [sandbox, setSandbox] = useState<{ id: number; detail: string; rehash: boolean } | null>(null);

  useEffect(() => {
    if (!chain.data) return;
    const { entries, separator } = chain.data;
    let alive = true;
    void (sandbox ? tamper(entries, separator, sandbox.id, sandbox.detail, sandbox.rehash) : verifyChain(entries, separator))
      .then((c) => { if (alive) setChecked(c); });
    return () => { alive = false; };
  }, [chain.data, sandbox]);

  const broken = checked?.filter((c) => !c.selfOk || !c.linkOk).length ?? 0;
  const pick = (c: Checked) => setSandbox({ id: c.entry.id, detail: `${c.entry.detail} (đã bị sửa lén)`, rehash: false });

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader title="Chuỗi chống sửa nhật ký"
        description="Mỗi dòng nhật ký mang dấu băm SHA-256 của chính nó và của dòng trước, nối thành một chuỗi. Trình duyệt của bạn tự tính lại từng dấu băm, không cần tin máy chủ: chỉ cần sửa một chữ ở bất kỳ dòng nào là chuỗi đứt và hiện màu đỏ." />
      <IntegrityCard />
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2"><Link2 className="w-4 h-4 text-indigo-500" /> {before ? 'Các khối cũ hơn' : '12 khối mới nhất'}</h2>
          <div className="flex items-center gap-2">
            {checked && (broken === 0
              ? <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300" data-testid="chain-ok"><ShieldCheck className="w-4 h-4" /> Trình duyệt đã kiểm: chuỗi nguyên vẹn</span>
              : <span className="inline-flex items-center gap-1.5 text-sm font-medium text-rose-600" data-testid="chain-broken"><ShieldAlert className="w-4 h-4" /> Phát hiện {broken} chỗ đứt</span>)}
            {sandbox && <Button size="sm" variant="outline" onClick={() => setSandbox(null)}><RotateCcw /> Bỏ mô phỏng</Button>}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/60 dark:bg-violet-950/20 p-3.5 text-sm">
            <p className="font-semibold text-violet-900 dark:text-violet-200 flex items-center gap-1.5"><FlaskConical className="w-4 h-4" /> Mô phỏng sửa lén</p>
            <p className="text-violet-800/90 dark:text-violet-200/80 mt-0.5">Bấm “Thử sửa lén” trên một khối để sửa nội dung của nó ngay trong trình duyệt (dữ liệu thật không đổi, cơ sở dữ liệu cũng chặn mọi lệnh sửa). Bật “tính lại dấu băm” để thấy cả kẻ gian khéo hơn cũng bị lộ ở mắt xích kế tiếp.</p>
            {sandbox && (
              <div className="mt-2.5 space-y-2">
                <input value={sandbox.detail} onChange={(e) => setSandbox({ ...sandbox, detail: e.target.value })} aria-label="Nội dung sau khi sửa"
                  className="w-full h-9 rounded-lg border border-violet-300 dark:border-violet-800 bg-white dark:bg-slate-900 px-3 text-sm" />
                <label className="inline-flex items-center gap-2 text-xs text-violet-900 dark:text-violet-200">
                  <input type="checkbox" checked={sandbox.rehash} onChange={(e) => setSandbox({ ...sandbox, rehash: e.target.checked })} /> Kẻ gian tính lại dấu băm của dòng đã sửa
                </label>
              </div>
            )}
          </div>

          {chain.isLoading || !checked ? <LoadingRows /> : chain.isError ? <LoadError error={chain.error} onRetry={() => void chain.refetch()} /> : (
            <ol className="relative space-y-0" data-testid="chain">
              {checked.map((c, i) => {
                const bad = !c.selfOk || !c.linkOk;
                const e = c.entry;
                const edited = sandbox?.id === e.id;
                return (
                  <li key={e.id}>
                    <div className={`rounded-xl border-2 p-3.5 transition-colors ${bad ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/30' : 'border-emerald-200 dark:border-emerald-900/70 bg-white dark:bg-slate-900'}`} data-block={e.chainNo}>
                      <div className="flex flex-wrap items-start gap-3">
                        <span className={`grid place-items-center min-w-[3.25rem] h-8 px-2 rounded-lg text-xs font-bold tabular-nums ${bad ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>#{e.chainNo}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm"><b className="text-slate-900 dark:text-white">{auditActionLabels[e.action] ?? e.action}</b>
                            <span className="text-slate-500"> · {e.username} · {e.branchCode ?? 'Hội sở'} · {formatDateTime(e.at)}</span></p>
                          {(e.detail || edited) && <p className={`text-xs mt-0.5 break-words ${edited ? 'text-rose-700 dark:text-rose-300 font-medium' : 'text-slate-600 dark:text-slate-300'}`}>{e.detail || '—'}</p>}
                          <div className="mt-2 grid gap-1 sm:grid-cols-3 font-mono text-[11px]">
                            <span className="text-slate-500">trước: <span className={c.linkOk ? '' : 'text-rose-600 font-bold'}>{short(e.prevHash)}</span></span>
                            <span className="text-slate-500">lưu: {short(e.hash)}</span>
                            <span className={c.selfOk ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 font-bold'}>tính lại: {short(c.computed)} {c.selfOk ? '✓' : '✗'}</span>
                          </div>
                          {!c.selfOk && <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">Nội dung không còn khớp dấu băm đã lưu: dòng này đã bị sửa.</p>}
                          {!c.linkOk && <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">Mắt xích đứt: dấu băm “trước” không khớp khối #{checked[i + 1]?.entry.chainNo}.</p>}
                        </div>
                        {!sandbox && <Button size="sm" variant="ghost" onClick={() => pick(c)}><FlaskConical /> Thử sửa lén</Button>}
                      </div>
                    </div>
                    {i < checked.length - 1 && (
                      <div className="flex justify-center py-1" aria-hidden>
                        <span className={`w-0.5 h-5 ${checked[i].linkOk ? 'bg-emerald-300 dark:bg-emerald-800' : 'bg-rose-500 [mask:repeating-linear-gradient(#000_0_3px,transparent_3px_6px)]'}`} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {chain.data && chain.data.entries.length > 0 && chain.data.entries[chain.data.entries.length - 1].chainNo > 1 && (
            <div className="flex justify-center gap-2">
              {before && <Button variant="outline" onClick={() => { setSandbox(null); setBefore(undefined); }}>Về khối mới nhất</Button>}
              <Button variant="outline" onClick={() => { setSandbox(null); setBefore(chain.data!.entries[chain.data!.entries.length - 1].chainNo); }}><ChevronDown /> Khối cũ hơn</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
