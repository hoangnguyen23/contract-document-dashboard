import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { archiveApi } from '@/lib/archiveApi';
import { auditActionLabels, formatDateTime } from '@/lib/format';
import type { AuditVerification } from '@/types/archive';

const ANCHOR_KEY = 'archive.auditAnchor';

interface Anchor { anchorNo: number; anchorHash: string; at: string }

function readAnchor(): Anchor | undefined {
  try {
    const raw = localStorage.getItem(ANCHOR_KEY);
    return raw ? (JSON.parse(raw) as Anchor) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Admin check that the audit log is unchanged. The newest entry of each intact check is remembered in this browser and
 * sent back next time, so removing the newest entries is caught too.
 */
export function IntegrityCard() {
  const client = useQueryClient();
  const [anchor, setAnchor] = useState(readAnchor);
  const verify = useMutation({
    mutationFn: () => archiveApi.verifyAudit(anchor && { anchorNo: anchor.anchorNo, anchorHash: anchor.anchorHash }),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: ['audit'] });
      if (result.intact && result.lastChainNo != null && result.lastHash) {
        const next = { anchorNo: result.lastChainNo, anchorHash: result.lastHash, at: result.checkedAt };
        try { localStorage.setItem(ANCHOR_KEY, JSON.stringify(next)); } catch { /* private mode */ }
        setAnchor(next);
      }
    },
  });

  return (
    <Card className="mb-4">
      <div className="p-4 flex flex-wrap items-start gap-4">
        <div className="flex-1 min-w-[16rem]">
          <h2 className="font-semibold text-slate-900 dark:text-white">Toàn vẹn nhật ký</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Mỗi dòng nhật ký chứa mã băm của chính nó và của dòng trước, nên sửa hay xóa bất kỳ dòng nào đều bị phát hiện.
          </p>
          {verify.data && <Result result={verify.data} />}
          {verify.isError && <p className="mt-2 text-sm text-rose-600">Không kiểm tra được lúc này, hãy thử lại.</p>}
        </div>
        <Button variant="outline" onClick={() => verify.mutate()} isLoading={verify.isPending}>Kiểm tra toàn vẹn</Button>
      </div>
    </Card>
  );
}

function Result({ result }: { result: AuditVerification }) {
  const ok = result.intact;
  return (
    <div role="status" className={'mt-3 rounded-lg border p-3 text-sm ' + (ok
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
      : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300')}>
      <p className="flex items-center gap-2 font-semibold">
        {ok ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
        {ok ? `Nhật ký toàn vẹn: ${result.entries.toLocaleString('vi-VN')} dòng, không dòng nào bị sửa hay xóa.`
          : 'Phát hiện nhật ký bị can thiệp.'}
      </p>
      {result.firstBreak && (
        <p className="mt-1">
          Từ dòng số {result.firstBreak.chainNo} ({auditActionLabels[result.firstBreak.action] ?? result.firstBreak.action},{' '}
          {formatDateTime(result.firstBreak.at)}): {result.firstBreak.reason}
        </p>
      )}
      {result.anchorMatches === false && (
        <p className="mt-1">Dòng cuối của lần kiểm tra trước không còn như cũ: các dòng mới nhất có thể đã bị xóa hoặc ghi lại.</p>
      )}
      {result.lastHash && (
        <p className="mt-1 text-xs opacity-80">
          Dòng cuối số {result.lastChainNo}, mã băm <span className="font-mono break-all">{result.lastHash}</span>.
          {result.anchorMatches && ' Khớp với lần kiểm tra trước.'}
        </p>
      )}
    </div>
  );
}
