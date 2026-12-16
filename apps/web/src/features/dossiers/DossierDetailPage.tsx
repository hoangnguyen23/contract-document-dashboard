import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Check, CheckCircle2, History, Pencil, QrCode, RotateCcw, Upload } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button, cn } from '@/components/ui/Button';
import { buttonBase, buttonSizes, buttonVariants } from '@/components/ui/styles';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { EmptyState, isNotFound, LoadError, LoadingRows, PageHeader } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { archiveApi } from '@/lib/archiveApi';
import { auditActionLabels, dossierStatusLabels, dossierStatusVariant, formatDateTime } from '@/lib/format';
import type { DossierStatus } from '@/types/archive';
import { DocumentTable } from '@/features/documents/DocumentTable';
import { DocumentGrid, ViewToggle, useDocumentView } from '@/features/documents/DocumentGrid';
import { DocumentViewer } from '@/features/documents/DocumentViewer';
import { UploadDialog } from '@/features/documents/UploadDialog';
import { DossierForm } from './DossierForm';
import { ChecklistCard } from './ChecklistCard';
import { ConsistencyCard, useConsistency } from './ConsistencyCard';
import { LinkedDocumentsCard } from './LinkedDocumentsCard';
import { SealCard } from './SealCard';
import { PaperCard } from '@/features/paper/PaperCard';
import { RetentionCard } from '@/features/retention/RetentionCard';
import { Viewers } from '@/components/ui/Viewers';
import { usePresence } from '@/context/LiveContext';
import { TimeMachine } from './TimeMachine';

const steps: DossierStatus[] = ['IN_PROGRESS', 'COMPLETE', 'ARCHIVED'];

export default function DossierDetailPage() {
  const { id = '' } = useParams();
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const { canReview, canViewAudit, canWriteBranch } = usePermission();
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [params, setParams] = useSearchParams();
  const open = params.get('doc');
  // The open document is part of the address, so a link from “Việc của tôi” or Ctrl+K lands on it.
  const setOpen = (doc: string | null) => setParams((p) => { const next = new URLSearchParams(p); if (doc) next.set('doc', doc); else next.delete('doc'); return next; }, { replace: !doc });
  const [traveling, setTraveling] = useState(false);
  const viewers = usePresence(id, open);
  const [view, setView] = useDocumentView();
  const dossier = useQuery({ queryKey: ['dossier', id], queryFn: () => archiveApi.dossier(id) });
  const documents = useQuery({
    queryKey: ['documents', { dossierId: id }],
    queryFn: () => archiveApi.documents({ dossierId: id, size: 100, sort: 'title' }),
    refetchInterval: (query) => (query.state.data?.items.some((d) => d.scanStatus === 'PENDING' || d.ocrStatus === 'PENDING') ? 3000 : false),
  });
  const history = useQuery({
    queryKey: ['audit', 'DOSSIER', id],
    queryFn: () => archiveApi.auditLogs({ targetType: 'DOSSIER', targetId: id, size: 10 }),
    enabled: canViewAudit,
  });
  const changeStatus = useMutation({
    mutationFn: (status: DossierStatus) => archiveApi.changeDossierStatus(id, status),
    onSuccess: (d) => {
      success('Đã cập nhật trạng thái', dossierStatusLabels[d.status]);
      void client.invalidateQueries({ queryKey: ['dossier', id] });
      void client.invalidateQueries({ queryKey: ['dossiers'] });
      void client.invalidateQueries({ queryKey: ['documents'] });
      void client.invalidateQueries({ queryKey: ['audit', 'DOSSIER', id] });
    },
    onError: (error) => showApiError(error),
  });

  const version = `${dossier.data?.updatedAt}-${documents.dataUpdatedAt}`;
  const consistency = useConsistency(id, version);
  const seriousFindings = consistency.data?.findings.filter((f) => f.severity === 'ERROR').length ?? 0;

  if (dossier.isLoading) return <LoadingRows />;
  if (dossier.isError && !isNotFound(dossier.error)) return <LoadError error={dossier.error} onRetry={() => void dossier.refetch()} />;
  if (!dossier.data) return <EmptyState title="Không tìm thấy hồ sơ" hint="Hồ sơ không tồn tại hoặc thuộc chi nhánh khác." />;
  const d = dossier.data;
  const borrowed = !canWriteBranch(d.branchId);
  const editable = d.status === 'IN_PROGRESS' && !borrowed;
  const legal = d.kind === 'LEGAL';

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <Link to="/dossiers" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 transition-colors"><ArrowLeft className="w-4 h-4" /> Danh sách hồ sơ</Link>
      {borrowed && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          Bạn đang xem hồ sơ của chi nhánh {d.branchCode} bằng quyền xem tạm thời: chỉ đọc, mọi lượt mở tài liệu đều được ghi nhật ký.
        </div>
      )}
      {d.status === 'DISPOSED' && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          Hồ sơ đã hết thời hạn lưu trữ và đã được tiêu hủy: tệp tài liệu không còn. Thông tin mô tả, nhật ký và biên bản tiêu hủy được giữ lại.
        </div>
      )}
      {legal && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 px-4 py-3 text-sm text-indigo-800 dark:text-indigo-200">
          Đây là hồ sơ pháp lý dùng chung của {d.customerName}: ĐKKD, điều lệ, giấy tờ người đại diện… lưu một lần ở đây và được liên kết vào các hồ sơ nghiệp vụ.
          Hồ sơ này luôn mở để cập nhật; khi thêm phiên bản mới, các hồ sơ đang dùng sẽ thấy nhắc “có bản mới”.
        </div>
      )}
      <PageHeader title={d.title} description={`${d.code} · ${d.branchName}`} actions={
        <>
          <Viewers viewers={viewers} />
          <Button variant="outline" onClick={() => setTraveling(true)}><History className="w-4 h-4" /> Cỗ máy thời gian</Button>
          {d.status !== 'ARCHIVED' && d.status !== 'DISPOSED' && !borrowed && <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /> Sửa</Button>}
          <Link to={`/dossiers/${d.id}/cover`} className={cn(buttonBase, buttonVariants.outline, buttonSizes.md)}><QrCode className="w-4 h-4" /> In bìa có mã QR</Link>
          {d.documentCount + d.linkedCount > 0 && !borrowed && <DownloadLink href={`/api/v1/dossiers/${d.id}/export.zip`}>Tải cả hồ sơ (ZIP)</DownloadLink>}
          {editable && <Button onClick={() => setUploading(true)}><Upload className="w-4 h-4" /> Tải lên tài liệu</Button>}
        </>
      } />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6 min-w-0">
          <Card>
            <CardHeader className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-slate-900 dark:text-white">Tài liệu trong hồ sơ ({d.documentCount})</h2>
              {d.documentCount > 0 && <ViewToggle view={view} onChange={setView} />}
            </CardHeader>
            {documents.isLoading ? <LoadingRows /> : documents.isError ? <LoadError error={documents.error} onRetry={() => void documents.refetch()} /> : documents.data?.items.length
              ? view === 'grid'
                ? <DocumentGrid items={documents.data.items} onOpen={setOpen} showContext={false} />
                : <DocumentTable items={documents.data.items} onOpen={setOpen} showContext={false} />
              : <EmptyState title="Hồ sơ chưa có tài liệu" hint={editable ? 'Bấm "Tải lên tài liệu" để thêm.' : undefined} />}
          </Card>
          {!legal && d.status !== 'DISPOSED' && <LinkedDocumentsCard dossier={d} onOpen={setOpen} readOnly={borrowed} />}
          {d.documentCount + d.linkedCount > 0 && <ConsistencyCard dossierId={d.id} version={version} documents={documents.data?.items ?? []} onOpen={setOpen} />}
        </div>

        <div className="space-y-6">
          {d.status !== 'DISPOSED' && <ChecklistCard dossierId={d.id} version={version} />}
          {!legal && d.status !== 'DISPOSED' && <PaperCard dossierId={d.id} branchId={d.branchId} editable={!borrowed} />}
          {(d.status === 'ARCHIVED' || d.status === 'DISPOSED') && <RetentionCard dossierId={d.id} branchWritable={!borrowed} />}
          {d.status === 'ARCHIVED' && <SealCard dossierId={d.id} canSeal={canReview && !borrowed} />}
          {!legal && <Card>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="eyebrow">Trạng thái</span>
                <Badge variant={dossierStatusVariant[d.status]}>{dossierStatusLabels[d.status]}</Badge>
              </div>
              <ol className="flex items-start">
                {steps.map((s, i) => {
                  const at = steps.indexOf(d.status);
                  const done = at > i, current = at === i;
                  return (
                    <li key={s} className="relative flex-1 flex flex-col items-center gap-1.5 text-center">
                      {i > 0 && <span aria-hidden className={`absolute top-[11px] h-0.5 rounded-full ${at >= i ? 'bg-indigo-500' : 'bg-slate-200 dark:bg-slate-700'}`} style={{ left: 'calc(-50% + 1rem)', right: 'calc(50% + 1rem)' }} />}
                      <span className={`relative z-10 grid place-items-center w-6 h-6 rounded-full text-[11px] font-semibold ring-4 ring-white dark:ring-slate-900 ${done ? 'bg-indigo-500 text-white' : current ? 'bg-indigo-600 text-white shadow-[0_0_0_3px_rgb(56_107_243/0.25)]' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}`}>
                        {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : i + 1}
                      </span>
                      <span className={`text-[11.5px] ${current ? 'font-semibold text-slate-900 dark:text-white' : done ? 'text-slate-600 dark:text-slate-300' : 'text-slate-400 dark:text-slate-500'}`}>{dossierStatusLabels[s]}</span>
                    </li>
                  );
                })}
              </ol>
              {canReview && !borrowed ? (
                <div className="flex flex-col gap-2">
                  {d.status === 'IN_PROGRESS' && seriousFindings > 0 && (
                    <p className="text-xs text-rose-700 dark:text-rose-300">Đối chiếu chéo còn {seriousFindings} điểm nghiêm trọng. Hãy xem trước khi xác nhận.</p>
                  )}
                  {d.status === 'IN_PROGRESS' && (
                    <Button isLoading={changeStatus.isPending} onClick={() => changeStatus.mutate('COMPLETE')}><CheckCircle2 className="w-4 h-4" /> Xác nhận hồ sơ đã đủ</Button>
                  )}
                  {d.status === 'COMPLETE' && (
                    <>
                      <Button isLoading={changeStatus.isPending} onClick={() => changeStatus.mutate('ARCHIVED')}><Archive className="w-4 h-4" /> Chuyển vào lưu trữ</Button>
                      <Button variant="outline" isLoading={changeStatus.isPending} onClick={() => changeStatus.mutate('IN_PROGRESS')}><RotateCcw className="w-4 h-4" /> Mở lại để bổ sung</Button>
                    </>
                  )}
                  {d.status === 'ARCHIVED' && <p className="text-xs text-slate-500">Hồ sơ đã lưu trữ, chỉ xem và tra cứu.</p>}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {d.status === 'IN_PROGRESS' ? 'Khi đủ tài liệu, kiểm soát viên sẽ xác nhận hồ sơ.' : 'Hồ sơ đã chốt, chỉ kiểm soát viên được mở lại.'}
                </p>
              )}
            </CardContent>
          </Card>}

          <Card>
            <CardContent>
              <dl className="space-y-3 text-sm">
                {d.typeName && <div><dt className="eyebrow">Loại hồ sơ</dt><dd className="text-slate-700 dark:text-slate-300">{d.typeName}</dd></div>}
                <div><dt className="eyebrow">Khách hàng</dt>
                  <dd><Link className="text-indigo-600 dark:text-indigo-400 hover:underline" to={`/customers/${d.customerId}`}>{d.customerName}</Link><span className="block text-xs text-slate-500">MST {d.customerTaxCode}</span></dd></div>
                {d.note && <div><dt className="eyebrow">Ghi chú</dt><dd className="text-slate-700 dark:text-slate-300">{d.note}</dd></div>}
                <div><dt className="eyebrow">Tạo bởi</dt><dd className="text-slate-700 dark:text-slate-300">{d.createdByName ?? '—'} · {formatDateTime(d.createdAt)}</dd></div>
                {d.completedAt && <div><dt className="eyebrow">Xác nhận đủ</dt><dd className="text-slate-700 dark:text-slate-300">{d.completedByName} · {formatDateTime(d.completedAt)}</dd></div>}
                {d.archivedAt && <div><dt className="eyebrow">Lưu trữ</dt><dd className="text-slate-700 dark:text-slate-300">{d.archivedByName} · {formatDateTime(d.archivedAt)}</dd></div>}
              </dl>
            </CardContent>
          </Card>

          {canViewAudit && history.data && history.data.items.length > 0 && (
            <Card>
              <CardHeader><h3 className="text-sm font-semibold text-slate-900 dark:text-white">Lịch sử hồ sơ</h3></CardHeader>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.data.items.map((e) => (
                  <li key={e.id} className="px-5 py-2.5 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{auditActionLabels[e.action] ?? e.action}</span>
                    {e.detail && <span className="text-slate-600 dark:text-slate-400"> · {e.detail}</span>}
                    <span className="block text-slate-500">{e.username} · {formatDateTime(e.at)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <UploadDialog dossierId={d.id} open={uploading} onClose={() => setUploading(false)} />
      <DossierForm open={editing} dossier={d} onClose={() => setEditing(false)} />
      <DocumentViewer documentId={open} onClose={() => setOpen(null)} />
      <TimeMachine dossierId={d.id} open={traveling} onClose={() => setTraveling(false)} />
    </div>
  );
}
