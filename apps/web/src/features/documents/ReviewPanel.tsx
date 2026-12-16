import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, RotateCcw, Undo2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { formatDateTime } from '@/lib/format';
import type { DocumentSummary, ReviewStatus } from '@/types/archive';

export const reviewLabels: Record<ReviewStatus, string> = { PENDING: 'Chưa rà soát', ACCEPTED: 'Đạt', REJECTED: 'Bị trả lại' };

/** Small badge for lists: only shown once a supervisor has looked at the document. */
export function ReviewBadge({ doc, className }: { doc: Pick<DocumentSummary, 'reviewStatus' | 'reviewNote'>; className?: string }) {
  if (doc.reviewStatus === 'ACCEPTED') return <Badge className={className} variant="emerald">Đạt</Badge>;
  if (doc.reviewStatus === 'REJECTED') return <Badge className={className} variant="rose" title={doc.reviewNote ?? undefined}>Bị trả lại</Badge>;
  if (doc.reviewNote) return <Badge className={className} variant="amber" title={doc.reviewNote}>Đã sửa, chờ rà soát</Badge>;
  return null;
}

/** The supervisor's verdict on a document, and the reason when it was sent back. */
export function ReviewPanel({ doc, editable }: { doc: DocumentSummary; editable: boolean }) {
  const client = useQueryClient();
  const { canReview } = usePermission();
  const { success, showApiError } = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const review = useMutation({
    mutationFn: (status: ReviewStatus) => archiveApi.reviewDocument(doc.id, status, status === 'REJECTED' ? note : ''),
    onSuccess: (d) => {
      success('Đã lưu kết quả rà soát', reviewLabels[d.document.reviewStatus]);
      setRejecting(false);
      setNote('');
      void client.invalidateQueries({ queryKey: ['document', doc.id] });
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['dossier'] });
      void client.invalidateQueries({ queryKey: ['checklist'] });
    },
    onError: (error) => showApiError(error),
  });
  const tone = doc.reviewStatus === 'REJECTED' ? 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30'
    : doc.reviewStatus === 'ACCEPTED' ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30'
      : 'border-slate-200 dark:border-slate-800';
  if (!canReview && doc.reviewStatus === 'PENDING' && !doc.reviewNote) return null;
  return (
    <div className={`rounded-xl border p-3 space-y-2 text-xs ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wider text-slate-500">Rà soát</span>
        <Badge variant={doc.reviewStatus === 'REJECTED' ? 'rose' : doc.reviewStatus === 'ACCEPTED' ? 'emerald' : 'slate'}>{reviewLabels[doc.reviewStatus]}</Badge>
      </div>
      {doc.reviewNote && (
        <p className={doc.reviewStatus === 'REJECTED' ? 'text-rose-800 dark:text-rose-200' : 'text-slate-600 dark:text-slate-300'}>
          {doc.reviewStatus === 'REJECTED' ? 'Lý do: ' : 'Lần trước bị trả lại: '}{doc.reviewNote}
        </p>
      )}
      {doc.reviewedAt && <p className="text-slate-500">{doc.reviewedByName} · {formatDateTime(doc.reviewedAt)}</p>}
      {canReview && editable && !rejecting && (
        <div className="flex flex-wrap gap-2 pt-1">
          {doc.reviewStatus !== 'ACCEPTED' && <Button size="sm" isLoading={review.isPending} onClick={() => review.mutate('ACCEPTED')}><CheckCircle2 className="w-3.5 h-3.5" /> Đạt</Button>}
          {doc.reviewStatus !== 'REJECTED' && <Button size="sm" variant="outline" onClick={() => setRejecting(true)}><Undo2 className="w-3.5 h-3.5" /> Trả lại</Button>}
          {doc.reviewStatus !== 'PENDING' && <Button size="sm" variant="ghost" isLoading={review.isPending} onClick={() => review.mutate('PENDING')}><RotateCcw className="w-3.5 h-3.5" /> Bỏ kết quả</Button>}
        </div>
      )}
      {rejecting && (
        <div className="space-y-2 pt-1">
          <Textarea label="Lý do trả lại" value={note} maxLength={500} placeholder="VD: Ảnh mờ, chụp lại trang 2" onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setRejecting(false)}>Hủy</Button>
            <Button size="sm" variant="danger" disabled={!note.trim()} isLoading={review.isPending} onClick={() => review.mutate('REJECTED')}>Trả lại cho nhân viên</Button>
          </div>
        </div>
      )}
    </div>
  );
}
