import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, FileSignature, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { archiveApi } from '@/lib/archiveApi';
import { formatDate, formatDateTime } from '@/lib/format';
import type { DocumentSummary, DocumentVersion, PdfSignature } from '@/types/archive';

const statusText: Record<PdfSignature['status'], string> = {
  VALID: 'Chữ ký hợp lệ, tệp không bị sửa sau khi ký',
  MODIFIED_AFTER: 'Chữ ký hợp lệ, nhưng tệp được bổ sung sau khi ký',
  INVALID: 'Chữ ký không còn khớp: nội dung đã bị sửa sau khi ký',
  UNREADABLE: 'Không đọc được chữ ký này',
};

/** The digital signatures in a PDF version, shown above the preview. Nothing is shown for unsigned files. */
export function SignaturePanel({ doc, version }: { doc: DocumentSummary; version: DocumentVersion }) {
  const enabled = version.contentType === 'application/pdf' && (version.scanStatus === 'CLEAN' || version.scanStatus === 'SKIPPED');
  const list = useQuery({
    queryKey: ['signatures', doc.id, version.versionNo],
    queryFn: () => archiveApi.signatures(doc.id, version.versionNo),
    enabled,
    staleTime: Infinity,
  });
  const [open, setOpen] = useState(false);
  if (!enabled || !list.data?.length) return null;
  const worst = list.data.some((s) => s.status === 'INVALID') ? 'bad'
    : list.data.every((s) => s.status === 'VALID') ? 'good' : 'warn';
  const tone = { good: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
    warn: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
    bad: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300' }[worst];
  const Icon = worst === 'good' ? ShieldCheck : worst === 'bad' ? ShieldAlert : ShieldQuestion;
  const first = list.data[0];

  return (
    <div className={'rounded-xl border text-sm ' + tone}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2 text-left">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="font-semibold">
          {list.data.length === 1 ? `Ký số bởi ${first.signerName ?? 'không rõ'}` : `${list.data.length} chữ ký số`}
        </span>
        <span className="truncate">· {list.data.length === 1 ? statusText[first.status] : worst === 'good' ? 'tất cả hợp lệ' : 'có chữ ký cần xem lại'}</span>
        <ChevronDown className={'w-4 h-4 ml-auto shrink-0 transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3">
          {list.data.map((s, i) => <SignatureFacts key={i} signature={s} />)}
          <p className="text-xs opacity-80">
            Hệ thống kiểm tra chữ ký còn khớp với nội dung và chứng thư còn hạn lúc ký. Việc nhà cung cấp chứng thư có được
            cấp phép hay không chưa được đối chiếu; hãy xem tên nhà cung cấp ở trên.
          </p>
        </div>
      )}
    </div>
  );
}

function SignatureFacts({ signature: s }: { signature: PdfSignature }) {
  const rows: [string, string | null][] = [
    ['Kết quả', statusText[s.status]],
    ['Người ký', s.signerName],
    ['Tổ chức', s.organization],
    ['Thời điểm ký', s.signedAt && formatDateTime(s.signedAt)],
    ['Lý do / nơi ký', [s.reason, s.location].filter(Boolean).join(' · ') || null],
    ['Nhà cung cấp chứng thư', s.issuer],
    ['Hiệu lực chứng thư', s.certificateFrom && s.certificateTo
      ? `${formatDate(s.certificateFrom)} – ${formatDate(s.certificateTo)}${s.certificateValidAtSigning === false ? ' (đã hết hạn hoặc chưa hiệu lực lúc ký)' : ''}`
      : null],
    ['Số sê-ri', s.serialNumber],
  ];
  return (
    <dl className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg bg-white/60 dark:bg-slate-900/40 p-2">
      <dt className="col-span-2 flex items-center gap-1.5 font-semibold"><FileSignature className="w-3.5 h-3.5" />{s.signerName ?? 'Chữ ký'}</dt>
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="contents"><dt className="opacity-75">{k}</dt><dd className="break-words">{v}</dd></div>
      ))}
    </dl>
  );
}
