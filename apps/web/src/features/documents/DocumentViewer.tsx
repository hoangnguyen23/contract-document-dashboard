import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Columns2, Cpu, Download, FileText, History, Pencil, ScanText, Trash2, Upload } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { daysUntil, formatDate, formatDateTime, formatSize, ocrLabels, scanLabels, scanVariant } from '@/lib/format';
import type { AiResult, AiSuggestion, DocumentMetadata } from '@/types/archive';
import { applyAi, confirmedDetails, displayValue, emptyDetails, type CommonHint, type CommonKey, type Details } from './aiFields';
import { AiStatusNote, CommonHints, DetailsEditor, SourceText, useExtractionFields } from './AiPanel';
import { DocumentFields, normalizeMetadata } from './DocumentFields';
import { checkFile, FilePicker } from './UploadDialog';
import { FilePreview, FindBar, TextPanel, VersionCompare } from './DocumentPanels';
import { SignaturePanel } from './SignaturePanel';
import { HistoryPanel } from './HistoryPanel';
import { ReviewPanel } from './ReviewPanel';
import { UsagesList } from '@/features/dossiers/LinkedDocumentsCard';
import { usePermission } from '@/hooks/usePermission';
import { queryWords } from '@/lib/text';
import { AnnotationOverlay, AnnotationsCard, useAnnotations, type Rect } from './Annotations';

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={'inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 -mb-px ' + (active
        ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>
      {children}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="text-sm text-slate-800 dark:text-slate-200 mt-0.5 break-words">{children}</dd>
    </div>
  );
}

export function ExpiryBadge({ expiresOn }: { expiresOn: string | null }) {
  const days = daysUntil(expiresOn);
  if (days == null) return null;
  if (days < 0) return <Badge variant="rose">Đã hết hạn</Badge>;
  if (days <= 30) return <Badge variant="amber">Còn {days} ngày</Badge>;
  return null;
}

/** Full view of one document: preview, details, version history and edit actions. */
export function DocumentViewer({ documentId, onClose, highlight = '' }: { documentId: string | null; onClose: () => void; highlight?: string }) {
  const client = useQueryClient();
  const { canViewAudit, canWriteBranch, canReview } = usePermission();
  const { success, showApiError } = useToast();
  const [versionNo, setVersionNo] = useState<number | null>(null);
  const [mode, setMode] = useState<'view' | 'edit' | 'version' | 'delete'>('view');
  const [meta, setMeta] = useState<DocumentMetadata | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'file' | 'text' | 'compare' | 'history'>('file');
  const [find, setFind] = useState(highlight);
  const [marks, setMarks] = useState<HTMLElement[]>([]);
  const words = useMemo(() => queryWords(find), [find]);
  const [details, setDetails] = useState<Details>(emptyDetails);
  const [ai, setAi] = useState<{ text: string; result: AiResult } | null>(null);
  const [hints, setHints] = useState<Partial<Record<CommonKey, CommonHint>>>({});
  const [active, setActive] = useState<AiSuggestion | null>(null);
  const extractionFields = useExtractionFields();
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => archiveApi.document(documentId!),
    enabled: !!documentId,
    refetchInterval: (query) => (query.state.data?.versions.some((v) => v.scanStatus === 'PENDING' || v.ocrStatus === 'PENDING') ? 3000 : false),
  });

  useEffect(() => { setVersionNo(null); setMode('view'); setErrors({}); setTab('file'); setFind(highlight); setMarks([]); setAi(null); setDrawing(false); setDraft(null); setSelected(null); }, [documentId, highlight]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['documents'] });
    void client.invalidateQueries({ queryKey: ['document', documentId] });
    void client.invalidateQueries({ queryKey: ['dossier'] });
  };
  const onError = (error: unknown) => { setErrors(fieldErrors(error)); showApiError(error); };

  const save = useMutation({
    mutationFn: () => archiveApi.updateDocument(documentId!, normalizeMetadata({ ...meta!, details: confirmedDetails(details) })),
    onSuccess: () => { success('Đã lưu thông tin tài liệu'); setMode('view'); refresh(); },
    onError,
  });
  const addVersion = useMutation({
    mutationFn: () => archiveApi.uploadVersion(documentId!, file!),
    onSuccess: () => { success('Đã thêm phiên bản mới'); setMode('view'); setFile(null); setVersionNo(null); refresh(); },
    onError,
  });
  const readAi = useMutation({
    mutationFn: () => archiveApi.aiExtractDocument(documentId!),
    onSuccess: (answer) => {
      setAi(answer);
      setActive(null);
      if (!answer.result.available || !meta) return;
      const applied = applyAi(meta, details, answer.result);
      setMeta(applied.meta);
      setDetails(applied.details);
      setHints(applied.hints);
    },
    onError: showApiError,
  });
  const remove = useMutation({
    mutationFn: () => archiveApi.deleteDocument(documentId!),
    onSuccess: () => { success('Đã xóa tài liệu'); refresh(); onClose(); },
    onError,
  });

  const data = detail.data;
  const doc = data?.document;
  const version = data?.versions.find((v) => v.versionNo === (versionNo ?? doc?.currentVersion)) ?? data?.versions[0];
  const editable = doc?.dossierStatus === 'IN_PROGRESS' && canWriteBranch(doc?.branchId);
  const notes = useAnnotations(documentId, version?.versionNo);
  const canNote = !!doc && doc.dossierStatus !== 'DISPOSED' && canWriteBranch(doc.branchId);
  const overlay = (page: number) => (
    <AnnotationOverlay page={page} notes={notes.data ?? []} drawing={drawing} draft={draft} selected={selected}
      onDraw={(rect) => setDraft(rect)} onSelect={setSelected} />
  );

  return (
    <Modal open={!!documentId} onClose={onClose} title={doc?.title ?? 'Tài liệu'} size="xl">
      {detail.isLoading && <p className="text-sm text-slate-500">Đang tải tài liệu…</p>}
      {detail.error && <p className="text-sm text-rose-600">Không tải được tài liệu.</p>}
      {doc && version && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-3 min-w-0">
            <div role="tablist" className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
              <Tab active={tab === 'file'} onClick={() => { setTab('file'); setMarks([]); }}><FileText className="w-4 h-4" /> Xem tệp</Tab>
              <Tab active={tab === 'text'} onClick={() => { setTab('text'); setMarks([]); }}><ScanText className="w-4 h-4" /> Nội dung chữ</Tab>
              {canViewAudit && canWriteBranch(doc.branchId) && <Tab active={tab === 'history'} onClick={() => setTab('history')}><History className="w-4 h-4" /> Lịch sử</Tab>}
              {data.versions.length > 1 && <Tab active={tab === 'compare'} onClick={() => setTab('compare')}><Columns2 className="w-4 h-4" /> So sánh phiên bản</Tab>}
            </div>
            {(tab === 'file' || tab === 'text') && (
              <FindBar value={find} onChange={setFind} marks={marks}
                note={tab === 'file' && version.contentType !== 'application/pdf' && words.length
                  ? 'Ảnh không có lớp chữ để tô sáng; xem tab Nội dung chữ để thấy chữ máy đã đọc được.' : undefined} />
            )}
            {tab === 'file' && <SignaturePanel doc={doc} version={version} />}
            {tab === 'file' && <FilePreview doc={doc} version={version} words={words} onMatches={setMarks} overlay={overlay} />}
            {tab === 'text' && <TextPanel doc={doc} version={version} words={words} onMatches={setMarks} />}
            {tab === 'history' && <HistoryPanel documentId={doc.id} />}
            {tab === 'compare' && <VersionCompare key={doc.id} doc={doc} versions={data.versions} />}
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{version.originalName} · {formatSize(version.sizeBytes)}</span>
              <Badge variant={scanVariant[version.scanStatus]}>{scanLabels[version.scanStatus]}</Badge>
              {ocrLabels[version.ocrStatus] && <Badge variant={version.ocrStatus === 'FAILED' ? 'slate' : 'amber'}>{ocrLabels[version.ocrStatus]}</Badge>}
              {version.hasText && <Badge variant="sky">Có nội dung để tìm kiếm</Badge>}
              {(version.scanStatus === 'CLEAN' || version.scanStatus === 'SKIPPED') && (
                <span className="ml-auto inline-flex flex-wrap items-center gap-3">
                  {canViewAudit && (
                    <a href={archiveApi.contentUrl(doc.id, version.versionNo, true, true)} title="Tệp đúng như lưu trữ, không đóng dấu tên người xem. Lượt tải được ghi nhật ký."
                      className="inline-flex items-center gap-1.5 text-slate-500 hover:text-indigo-600 hover:underline">Bản gốc</a>
                  )}
                  <a href={archiveApi.contentUrl(doc.id, version.versionNo, true)} title="Tệp tải về được in mờ tên bạn, chi nhánh, thời điểm và địa chỉ IP."
                    className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                    <Download className="w-4 h-4" /> Tải xuống
                  </a>
                </span>
              )}
            </div>
          </div>

          <div className="space-y-5">
            <ReviewPanel doc={doc} editable={editable} />
            {tab === 'file' && (version.scanStatus === 'CLEAN' || version.scanStatus === 'SKIPPED') && (
              <AnnotationsCard documentId={doc.id} versionNo={version.versionNo} notes={notes.data ?? []} canWrite={canNote} isSupervisor={canReview}
                drawing={drawing} setDrawing={setDrawing} draft={draft} setDraft={setDraft} selected={selected} setSelected={setSelected} />
            )}
            <UsagesList documentId={doc.id} onNavigate={onClose} />
            {mode === 'edit' && meta ? (
              <div className="space-y-4">
                <DocumentFields value={meta} onChange={setMeta} errors={errors}
                  onFocusField={(key) => setActive(ai?.result.fields.find((s) => s.key === key) ?? null)} />
                {version.hasText && (
                  <div className="space-y-2">
                    <Button size="sm" variant="outline" isLoading={readAi.isPending} onClick={() => readAi.mutate()}>
                      <Cpu /> {ai ? 'Đọc lại bằng AI' : 'Gợi ý thông tin bằng AI'}
                    </Button>
                    {readAi.isPending && <AiStatusNote run={{ status: 'reading', typeCode: meta.typeCode }} />}
                    {ai && !readAi.isPending && <AiStatusNote run={{ status: ai.result.available ? 'done' : 'off', typeCode: meta.typeCode, result: ai.result, message: ai.result.message ?? undefined }} />}
                    <CommonHints hints={hints} onLocate={setActive}
                      onUse={(key, value) => { setMeta({ ...meta, [key]: value }); setHints({ ...hints, [key]: { ...hints[key]!, kind: 'agree' } }); }}
                      onKeep={(key) => { const next = { ...hints }; delete next[key]; setHints(next); }} />
                  </div>
                )}
                <DetailsEditor fields={extractionFields.data?.byType[meta.typeCode] ?? []} details={details} onChange={setDetails}
                  suggestions={ai?.result.fields ?? []} rejected={ai?.result.rejected ?? []} onLocate={setActive} />
                {ai?.result.available && <SourceText text={ai.text} suggestions={ai.result.fields} active={active} className="max-h-72" />}
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => setMode('view')}>Hủy</Button>
                  <Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button>
                </div>
              </div>
            ) : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div className="col-span-2"><Field label="Loại tài liệu">{doc.typeName}</Field></div>
                <Field label="Số hiệu">{doc.documentNumber || '—'}</Field>
                <Field label="Phiên bản">{doc.currentVersion}</Field>
                <Field label="Ngày ban hành">{formatDate(doc.issuedOn)}</Field>
                <Field label="Ngày hết hạn"><span className="flex flex-wrap gap-1.5 items-center">{formatDate(doc.expiresOn)} <ExpiryBadge expiresOn={doc.expiresOn} /></span></Field>
                <div className="col-span-2"><Field label="Khách hàng"><Link className="text-indigo-600 dark:text-indigo-400 hover:underline" to={`/customers/${doc.customerId}`} onClick={onClose}>{doc.customerName}</Link> · MST {doc.customerTaxCode}</Field></div>
                <div className="col-span-2"><Field label="Hồ sơ"><Link className="text-indigo-600 dark:text-indigo-400 hover:underline" to={`/dossiers/${doc.dossierId}`} onClick={onClose}>{doc.dossierCode}</Link> · {doc.dossierTitle}</Field></div>
                {(extractionFields.data?.byType[doc.typeCode] ?? []).filter((f) => data.details?.[f.key]).map((f) => (
                  <div key={f.key} className={f.key === 'scope' || f.key === 'collateral' || f.key === 'address' || f.key === 'term' || f.key === 'borrower' || f.key === 'companyName' || f.key === 'beneficiary' ? 'col-span-2' : ''}>
                    <Field label={f.label}>{displayValue(f.kind, data.details[f.key])}</Field>
                  </div>
                ))}
                {doc.tags.length > 0 && <div className="col-span-2"><Field label="Thẻ"><span className="flex flex-wrap gap-1">{doc.tags.map((t) => <Badge key={t} variant="indigo">{t}</Badge>)}</span></Field></div>}
                {doc.note && <div className="col-span-2"><Field label="Ghi chú">{doc.note}</Field></div>}
                <div className="col-span-2"><Field label="Tạo bởi">{doc.createdByName ?? '—'} · {formatDateTime(doc.createdAt)}</Field></div>
              </dl>
            )}

            {mode === 'version' && (
              <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                <FilePicker file={file} onChange={setFile} error={errors.file} />
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => setMode('view')}>Hủy</Button>
                  <Button isLoading={addVersion.isPending} onClick={() => {
                    const error = checkFile(file);
                    if (error) setErrors({ file: error }); else addVersion.mutate();
                  }}>Tải lên phiên bản</Button>
                </div>
              </div>
            )}

            {mode === 'delete' && (
              <div className="space-y-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
                <p>Xóa tài liệu khỏi hồ sơ? Tài liệu sẽ không còn hiện trong danh sách và tra cứu, nhưng vẫn được giữ lại trong nhật ký.</p>
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => setMode('view')}>Không xóa</Button>
                  <Button variant="danger" isLoading={remove.isPending} onClick={() => remove.mutate()}>Xóa tài liệu</Button>
                </div>
              </div>
            )}

            {mode === 'view' && editable && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => {
                  setMeta({ typeCode: doc.typeCode, title: doc.title, documentNumber: doc.documentNumber ?? '', issuedOn: doc.issuedOn ?? '',
                    expiresOn: doc.expiresOn ?? '', tags: doc.tags, note: doc.note ?? '' });
                  const fields = extractionFields.data?.byType[doc.typeCode] ?? [];
                  setDetails({ values: Object.fromEntries(fields.filter((f) => data.details?.[f.key]).map((f) => [f.key, displayValue(f.kind, data.details[f.key]).replace(/ đồng$/, '')])),
                    states: Object.fromEntries(fields.filter((f) => data.details?.[f.key]).map((f) => [f.key, 'confirmed' as const])) });
                  setAi(null); setHints({}); setActive(null);
                  setErrors({}); setMode('edit');
                }}><Pencil className="w-3.5 h-3.5" /> Sửa thông tin</Button>
                <Button size="sm" variant="outline" onClick={() => { setFile(null); setErrors({}); setMode('version'); }}><Upload className="w-3.5 h-3.5" /> Phiên bản mới</Button>
                <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => setMode('delete')}><Trash2 className="w-3.5 h-3.5" /> Xóa</Button>
              </div>
            )}
            {mode === 'view' && !editable && (
              <p className="text-xs text-slate-500 dark:text-slate-400">Hồ sơ đã chốt nên tài liệu chỉ xem được. Kiểm soát viên có thể mở lại hồ sơ để chỉnh sửa.</p>
            )}

            <div>
              <h3 className="eyebrow flex items-center gap-2 mb-2"><History className="w-4 h-4" /> Lịch sử phiên bản</h3>
              <ul className="space-y-1.5">
                {data.versions.map((v) => (
                  <li key={v.id}>
                    <button type="button" onClick={() => setVersionNo(v.versionNo)}
                      className={`w-full text-left rounded-lg px-3 py-2 text-xs border ${v.versionNo === version.versionNo ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">Phiên bản {v.versionNo}</span>
                      {v.versionNo === doc.currentVersion && <span className="ml-1.5 text-indigo-600 dark:text-indigo-400">(hiện hành)</span>}
                      <span className="block text-slate-500 truncate">{v.originalName}</span>
                      <span className="block text-slate-500">{v.uploadedByName ?? '—'} · {formatDateTime(v.uploadedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
