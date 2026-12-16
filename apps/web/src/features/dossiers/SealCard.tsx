import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSignature, ShieldAlert, ShieldCheck, Stamp } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import type { SealVerification } from '@/types/archive';

const fileStatus = { OK: 'Khớp', CHANGED: 'Đã bị thay đổi', MISSING: 'Không đọc được' } as const;

/** The digital seal made when the dossier was archived, and a check that every sealed file is unchanged. */
export function SealCard({ dossierId, canSeal }: { dossierId: string; canSeal: boolean }) {
  const queryClient = useQueryClient();
  const { success, showApiError } = useToast();
  const info = useQuery({ queryKey: ['seal', dossierId], queryFn: () => archiveApi.dossierSeal(dossierId) });
  const [result, setResult] = useState<SealVerification | null>(null);
  const verify = useMutation({
    mutationFn: () => archiveApi.verifySeal(dossierId),
    onSuccess: (r) => { setResult(r); void queryClient.invalidateQueries({ queryKey: ['seal', dossierId] }); },
    onError: (error) => showApiError(error),
  });
  const seal = useMutation({
    mutationFn: () => archiveApi.sealDossier(dossierId),
    onSuccess: () => { success('Đã niêm phong hồ sơ'); void queryClient.invalidateQueries({ queryKey: ['seal', dossierId] }); },
    onError: (error) => showApiError(error),
  });
  const s = info.data;
  if (!s) return null;

  return (
    <Card>
      <CardHeader>
        <h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Stamp className="w-4 h-4 text-indigo-500" /> Niêm phong số</h2>
        <p className="text-xs text-slate-500 mt-0.5">Khi lưu trữ, hệ thống ghi mã băm của từng tệp vào biên bản và ký số biên bản bằng dấu niêm phong.</p>
      </CardHeader>
      <div className="px-5 py-4 space-y-3 text-sm">
        {!s.sealed ? (
          <>
            <p className="text-slate-600 dark:text-slate-300">Hồ sơ này được lưu trữ trước khi có niêm phong số.</p>
            {canSeal && <Button size="sm" isLoading={seal.isPending} onClick={() => seal.mutate()}><Stamp className="w-3.5 h-3.5" /> Niêm phong ngay</Button>}
          </>
        ) : (
          <>
            <dl className="space-y-1 text-xs">
              <div><dt className="inline text-slate-500">Niêm phong lúc: </dt><dd className="inline font-semibold">{formatDateTime(s.sealedAt)}</dd></div>
              {s.sealedByName && <div><dt className="inline text-slate-500">Người lưu trữ: </dt><dd className="inline font-semibold">{s.sealedByName}</dd></div>}
              <div><dt className="inline text-slate-500">Số tệp: </dt><dd className="inline font-semibold">{s.documentCount}</dd></div>
              <div className="break-all"><dt className="inline text-slate-500">Mã băm bản kê: </dt><dd className="inline font-mono text-[11px]">{s.manifestSha256}</dd></div>
              {s.lastVerifiedAt && (
                <div><dt className="inline text-slate-500">Lần kiểm tra gần nhất: </dt>
                  <dd className={`inline font-semibold ${s.lastVerifiedOk ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {formatDateTime(s.lastVerifiedAt)} · {s.lastVerifiedOk ? 'nguyên vẹn' : 'có sai lệch'}
                  </dd></div>
              )}
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" isLoading={verify.isPending} onClick={() => verify.mutate()}><ShieldCheck className="w-3.5 h-3.5" /> Kiểm tra niêm phong</Button>
              <DownloadLink href={`/api/v1/dossiers/${dossierId}/seal/record.pdf`}><FileSignature className="w-3.5 h-3.5" /> Biên bản (PDF ký số)</DownloadLink>
            </div>
            {result && <VerificationResult result={result} />}
          </>
        )}
      </div>
    </Card>
  );
}

function VerificationResult({ result }: { result: SealVerification }) {
  return (
    <div className={`rounded-lg border p-3 ${result.valid
      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30'
      : 'border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30'}`}>
      <p className="flex items-center gap-2 font-semibold">
        {result.valid
          ? <><ShieldCheck className="w-4 h-4 text-emerald-600" /> Niêm phong còn nguyên vẹn</>
          : <><ShieldAlert className="w-4 h-4 text-rose-600" /> Niêm phong không còn nguyên vẹn</>}
      </p>
      {result.problems.length > 0 && (
        <ul className="mt-1.5 list-disc pl-5 text-xs text-rose-700 dark:text-rose-300 space-y-0.5">
          {result.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <ul className="mt-2 space-y-1 text-xs">
        {result.files.map((f) => (
          <li key={f.sha256 + f.documentId} className="flex items-center justify-between gap-2">
            <span className="truncate">{f.title} <span className="text-slate-400">(v{f.versionNo})</span></span>
            <span className={f.status === 'OK' ? 'text-emerald-600' : 'text-rose-600 font-semibold'}>{fileStatus[f.status]}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-slate-500">
        Chữ ký số: {result.signatureStatus === 'VALID' ? 'hợp lệ' : result.signatureStatus} · Nhật ký lưu trữ: {result.auditEntryIntact ? 'khớp' : 'đã bị sửa'} · Kiểm tra lúc {formatDateTime(result.checkedAt)}
      </p>
    </div>
  );
}
