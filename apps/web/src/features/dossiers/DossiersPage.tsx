import { dateCaption } from './dateCaption';
import { useSearchParams } from 'react-router-dom';
import { usePermission } from '@/hooks/usePermission';
import { usePages } from '@/hooks/usePages';
import { CursorPager, ListError } from '@/components/common/CursorPager';
import { useIntentKey } from '../approvals/useIntentKey';
import { MandatoryFields } from '../approvals/MandatoryFields';
import { collectChecks, sourceFiles, type Assessment } from '../approvals/assessment';
import { DraftDocuments } from './DraftDocuments';
import type { DossierCommand } from '@/types/business';
import React, { useState } from 'react';
import { useIsMutating, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { dossierApi, relationshipApi, reviewerApi } from '@/lib/businessApi';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ActionButton } from '@/components/common/ActionGuard';
import { useToast } from '@/context/ToastContext';
import { DossierOcr } from '@/features/ocr/DossierOcr';
import {
  FolderGit2,
  Search,
  Filter,
  RefreshCw,
  Plus,
  Send,
  Undo2,
  XCircle,
  Copy,
  ChevronRight,
  AlertTriangle,
  UserCheck,
  Calendar,
  Sparkles,

} from 'lucide-react';
import type {
  Dossier,
  DossierCreate,
  Terms,
  Representation,

  ReviewerOption,
} from '@/types/business';

export const DossiersPage: React.FC = () => {
  const [params] = useSearchParams();
  const state = params.get('state') ?? '';
  const filter = ['DRAFT', 'IN_REVIEW', 'RETURNED', 'APPROVED', 'COMPLETED', 'REJECTED', 'CANCELLED'].includes(state) ? state : 'ALL';
  return <DossierList key={JSON.stringify([filter, params.get('relationshipId')])} statusFilter={filter} />;
};

function DossierList({ statusFilter }: { statusFilter: string }) {
  const queryClient = useQueryClient();
  const { success, showApiError } = useToast();

  const { canCreateDossier } = usePermission();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDossier, setSelectedDossier] = useState<Dossier | null>(null);

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);

  // Action input states
  const [withdrawReason, setWithdrawReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [selectedL1Reviewer, setSelectedL1Reviewer] = useState('');
  const [selectedL2Reviewer, setSelectedL2Reviewer] = useState<string>('');

  // Form states for creation
  const [refCode, setRefCode] = useState('');
  const [selectedRelationshipId, setSelectedRelationshipId] = useState('');
  const [feeVnd, setFeeVnd] = useState('');
  const [feePayer, setFeePayer] = useState<'BENEFICIARY' | 'UNAGREED'>('BENEFICIARY');
  const [pricingMode, setPricingMode] = useState<'NEGOTIATED_FIXED' | 'STANDARD_TARIFF'>('NEGOTIATED_FIXED');
  const [termKind, setTermKind] = useState<'FIXED' | 'OPEN_ENDED'>('FIXED');
  const [startOn, setStartOn] = useState('');
  const [endExclusive, setEndExclusive] = useState('');
  const clauseVersion = pricingMode === 'STANDARD_TARIFF' ? 'TARIFF-ACK-7D-1' : 'NEGOTIATED-VA-1';

  // Representation fields
  const [repBasisType, setRepBasisType] = useState<'LEGAL_REPRESENTATIVE' | 'POWER_OF_ATTORNEY'>('LEGAL_REPRESENTATIVE');
  const [repPersonName, setRepPersonName] = useState('');
  const [repTitle, setRepTitle] = useState('');
  const [repScopeText, setRepScopeText] = useState('');
  const [repValidFrom, setRepValidFrom] = useState('');
  const [repIssuerRef, setRepIssuerRef] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const clearFieldError = (field: string) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Fetch list of dossiers
  const [params, setParams] = useSearchParams();
  const relationshipId = params.get('relationshipId');
  const dossierId = params.get('id') ?? '';
  const pages = usePages();
  const { data, isLoading, refetch, isFetching, error: listError } = useQuery({
    queryKey: ['dossiers-list', relationshipId, statusFilter, pages.cursor],
    queryFn: () => dossierApi.list({
      ...(pages.cursor && { cursor: pages.cursor }),
      ...(relationshipId && { relationshipId }),
      ...(statusFilter !== 'ALL' && { state: statusFilter }),
    }),
  });

  // Fetch relationships for creation dropdown
  const relations = usePages();
  const { data: relData, isLoading: relLoading, error: relError } = useQuery({
    queryKey: ['relationships-dropdown', relations.cursor],
    queryFn: () => relationshipApi.list({ limit: '100', active:'true', ...(relations.cursor && {cursor:relations.cursor}) }),
    enabled: isCreateModalOpen,
  });

  const linkedDossier = useQuery({queryKey:['linked-dossier',dossierId], enabled:/^[a-f0-9-]{36}$/.test(dossierId),
    queryFn:()=>dossierApi.getById(dossierId), retry:false});
  // Fetch Reviewer Options when Submit Modal opens
  const { data: reviewerData, isLoading: reviewerLoading, error: reviewerError } = useQuery({
    queryKey: ['reviewer-options', selectedDossier?.id, selectedDossier?.version],
    queryFn: () => reviewerApi.getOptions('DOSSIER', selectedDossier!.id),
    enabled: isSubmitModalOpen && !!selectedDossier,
  });

  // ─── Mutations ─────────────────────────────────────────────────────────────

  function refreshDossiers() {
    void queryClient.invalidateQueries({ queryKey: ['dossiers-list'] });
    void queryClient.invalidateQueries({ queryKey: ['linked-dossier'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
  }

  const createIntent = useIntentKey();
  const commandIntent = useIntentKey();
  const uploading = useIsMutating({ mutationKey: ['draft-upload', selectedDossier?.id] }) > 0;
  const [unsaved, setUnsaved] = useState(false);
  function closeDraft() {
    if (uploading) return;
    if (unsaved && !window.confirm('Bỏ các thay đổi chưa lưu của bản nháp?')) return;
    setUnsaved(false);
    setSelectedDossier(null);
  }
  const [assessment, setAssessment] = useState<Assessment>({});
  const send = (draft: Dossier, body: DossierCommand) =>
    dossierApi.command(draft, body, commandIntent.keyFor(draft.id, draft.version, body));
  const createMutation = useMutation({
    mutationFn: (dossierData: DossierCreate) => dossierApi.create(dossierData, createIntent.keyFor(dossierData)),
    onSuccess: (newDossier) => {
      refreshDossiers();
      createIntent.clear();
      setSelectedDossier(newDossier);
      setIsCreateModalOpen(false);
      success('Tạo hồ sơ nháp thành công', `Mã hồ sơ: ${newDossier.id.slice(0, 8)}...`);
    },
    onError: (err) => showApiError(err),
  });

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!selectedDossier || !selectedL1Reviewer) {
        throw new Error('Vui lòng chọn Kiểm soát viên thẩm định L1');
      }

      const mandatoryChecks = collectChecks(assessment, selectedDossier.mandatoryChecks.map(c => c.code), sourceFiles(selectedDossier));
      if (!mandatoryChecks) throw new Error('Cần điền kết quả và căn cứ cho từng điều kiện áp dụng.');
      return send(selectedDossier, {
        action: 'SUBMIT',
        l1ReviewerId: selectedL1Reviewer,
        l2ReviewerId: selectedL2Reviewer ? selectedL2Reviewer : null,
        mandatoryChecks,
      });
    },
    onSuccess: () => {
      refreshDossiers();
      void queryClient.invalidateQueries({queryKey:['rounds-list']});
      setIsSubmitModalOpen(false);
      setSelectedDossier(null);
      success('Nộp hồ sơ thành công', 'Hồ sơ đã chuyển sang vòng thẩm định L1/L2');
    },
    onError: (err) => showApiError(err, () => refetch()),
  });

  const withdrawMutation = useMutation({
    mutationFn: () => {
      if (!selectedDossier) throw new Error('Chưa chọn hồ sơ');
      return send(selectedDossier, {action: 'WITHDRAW', reason: withdrawReason.trim()});
    },
    onSuccess: () => {
      refreshDossiers();
      setIsWithdrawModalOpen(false);
      setSelectedDossier(null);
      setWithdrawReason('');
      success('Thu hồi hồ sơ thành công', 'Hồ sơ đã trở về trạng thái DRAFT');
    },
    onError: (err) => showApiError(err, () => refetch()),
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (!selectedDossier) throw new Error('Chưa chọn hồ sơ');
      return send(selectedDossier, {action: 'CANCEL', reason: cancelReason.trim()});
    },
    onSuccess: () => {
      refreshDossiers();
      setIsCancelModalOpen(false);
      setSelectedDossier(null);
      setCancelReason('');
      success('Hủy hồ sơ thành công', 'Hồ sơ đã chuyển sang CANCELLED');
    },
    onError: (err) => showApiError(err, () => refetch()),
  });

  const cloneMutation = useMutation({
    mutationFn: (dossier: Dossier) =>
      send(dossier, {action:'CLONE', relationshipId:dossier.relationshipId, reason:'Nhân bản từ hồ sơ đã kết thúc'}),
    onSuccess: (cloned) => {
      commandIntent.clear();
      refreshDossiers();
      success('Nhân bản hồ sơ thành công', `Hồ sơ DRAFT mới: ${cloned.id.slice(0, 8)}...`);
    },
    onError: (err) => showApiError(err),
  });

  const dossiers = data?.items || [];

  const filteredDossiers = dossiers.filter((d) => {
    const matchSearch =
      d.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      d.externalAccountReference?.toLowerCase().includes(searchTerm.toLowerCase());
    return matchSearch;
  });

  const getStatusBadge = (state: string) => {
    switch (state) {
      case 'DRAFT':
        return <Badge variant="slate">Bản nháp (DRAFT)</Badge>;
      case 'IN_REVIEW':
        return <Badge variant="indigo">Đang thẩm định (IN_REVIEW)</Badge>;
      case 'APPROVED':
        return <Badge variant="emerald">Đã duyệt (APPROVED)</Badge>;
      case 'RETURNED':
        return <Badge variant="amber">Yêu cầu bổ sung (RETURNED)</Badge>;
      case 'REJECTED':
        return <Badge variant="rose">Từ chối (REJECTED)</Badge>;
      case 'COMPLETED':
        return <Badge variant="sky">Hoàn tất (COMPLETED)</Badge>;
      case 'CANCELLED':
        return <Badge variant="slate">Đã hủy (CANCELLED)</Badge>;
      default:
        return <Badge variant="slate">{state}</Badge>;
    }
  };

  const fillDemoDossierData = () => {
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const nextYear = new Date(tomorrow);
    nextYear.setFullYear(tomorrow.getFullYear() + 1);
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    const suffix = Math.floor(1000 + Math.random() * 9000);

    if (!selectedRelationshipId && relData?.items?.length) {
      setSelectedRelationshipId(relData.items[0].id);
    }
    setRefCode(`ACC-DEMO-${suffix}`);
    setFeeVnd('1500');
    setFeePayer('BENEFICIARY');
    setPricingMode('NEGOTIATED_FIXED');
    setTermKind('FIXED');
    setStartOn(toIso(tomorrow));
    setEndExclusive(toIso(nextYear));
    setRepBasisType('LEGAL_REPRESENTATIVE');
    setRepPersonName('Nguyễn Văn An');
    setRepTitle('Tổng Giám đốc');
    setRepScopeText('Ký kết hợp đồng thu hộ, giao dịch tài khoản và phụ lục phát sinh');
    setRepValidFrom(toIso(today));
    setRepIssuerRef(`0101234567-GPKD-${suffix}`);
    setFormErrors({});
  };

  const isValidIsoDate = (val: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };

  const handleCreateDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};

    if (!relData?.items.some(item => item.id === selectedRelationshipId)) {
      errors.relationshipId = 'Vui lòng chọn Quan hệ khách hàng (Relationship).';
    }

    const trimmedRef = refCode.trim();
    if (!trimmedRef || trimmedRef.length > 100) {
      errors.refCode = 'Mã tài khoản thu hộ phải từ 1 đến 100 ký tự.';
    }

    const trimmedFee = feeVnd.trim();
    if (!/^(0|[1-9][0-9]{0,9})$/.test(trimmedFee)) {
      errors.feeVnd = 'Phí dịch vụ (VND) phải là số nguyên không âm, tối đa 10 chữ số (không có số 0 đứng đầu).';
    }

    if (!isValidIsoDate(startOn)) {
      errors.startOn = 'Ngày bắt đầu hiệu lực không hợp lệ (YYYY-MM-DD).';
    }

    if (termKind === 'FIXED') {
      if (!endExclusive || !isValidIsoDate(endExclusive)) {
        errors.endExclusive = 'Ngày hết hạn bắt buộc khi thời hạn là FIXED.';
      } else if (isValidIsoDate(startOn) && endExclusive <= startOn) {
        errors.endExclusive = 'Ngày hết hạn phải sau ngày bắt đầu hiệu lực.';
      }
    }

    const trimmedPerson = repPersonName.trim();
    if (!trimmedPerson || trimmedPerson.length > 120) {
      errors.repPersonName = 'Họ tên người đại diện phải từ 1 đến 120 ký tự.';
    }

    const trimmedTitle = repTitle.trim();
    if (!trimmedTitle || trimmedTitle.length > 120) {
      errors.repTitle = 'Chức danh người đại diện phải từ 1 đến 120 ký tự.';
    }

    const trimmedScope = repScopeText.trim();
    if (!trimmedScope || trimmedScope.length > 1000) {
      errors.repScopeText = 'Phạm vi đại diện phải từ 1 đến 1000 ký tự.';
    }

    if (!isValidIsoDate(repValidFrom)) {
      errors.repValidFrom = 'Ngày hiệu lực đại diện không hợp lệ (YYYY-MM-DD).';
    }

    const trimmedIssuer = repIssuerRef.trim();
    if (!trimmedIssuer || trimmedIssuer.length > 200) {
      errors.repIssuerRef = 'Số văn bản / ĐKKD căn cứ phải từ 1 đến 200 ký tự.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }
    setFormErrors({});

    const terms: Terms = {
      currency: 'VND',
      feeVnd: trimmedFee,
      feePayer,
      pricingMode,
      termKind,
      startOn,
      endExclusive: termKind === 'OPEN_ENDED' ? null : endExclusive,
      clauseVersion,
    };

    const representation: Representation = {
      basisType: repBasisType,
      personName: trimmedPerson,
      title: trimmedTitle,
      scopeText: trimmedScope,
      validFrom: repValidFrom,
      validTo: null,
      issuerReference: trimmedIssuer,
      sourceFileId: null,
      checkedAt: null,
      checkEvidenceFileId: null,
      knownRevocationAt: null,
    };

    const newDossier: DossierCreate = {
      relationshipId: selectedRelationshipId,
      externalAccountReference: trimmedRef,
      linkedFromDossierId: null,
      terms,
      representation,
      documents: [],
    };

    createMutation.mutate(newDossier);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {dossierId && <div className="text-sm">
        {linkedDossier.isLoading && <p role="status">Đang lấy hồ sơ…</p>}
        {linkedDossier.isError && <p role="alert">Không đọc được hồ sơ trong phạm vi hiện tại.</p>}
        {linkedDossier.data && <Button type="button" size="sm" onClick={()=>setSelectedDossier(linkedDossier.data)}>Mở hồ sơ {dossierId.slice(0,8)}</Button>}
      </div>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FolderGit2 className="w-5 h-5 text-indigo-500" />
            <span>Hồ sơ thu hộ doanh nghiệp</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Theo dõi hồ sơ từ bản nháp đến quyết định phê duyệt.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-indigo-400' : ''}`} />
            <span>Làm mới</span>
          </Button>

          {canCreateDossier && <Button
            size="sm"
            onClick={() => {
              setSelectedRelationshipId(relationshipId ?? '');
              setRefCode(''); setFeeVnd(''); setStartOn(''); setEndExclusive('');
              setFeePayer('BENEFICIARY'); setPricingMode('NEGOTIATED_FIXED'); setTermKind('FIXED');
              relations.first();
              setRepBasisType('LEGAL_REPRESENTATIVE');
              setRepPersonName('');
              setRepTitle('');
              setRepScopeText('');
              setRepValidFrom('');
              setRepIssuerRef('');
              setIsCreateModalOpen(true);
            }}
            className="gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Lập hồ sơ mới</span>
          </Button>}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo Mã hồ sơ, Mã đối chiếu..."
            className="w-full pl-9 pr-4 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <select
            value={statusFilter}
            aria-label="Trạng thái hồ sơ"
            onChange={(e) => {
              const next = new URLSearchParams(params);
              if (e.target.value === 'ALL') next.delete('state');
              else next.set('state', e.target.value);
              setParams(next);
            }}
            className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="DRAFT">Bản nháp (DRAFT)</option>
            <option value="IN_REVIEW">Đang thẩm định (IN_REVIEW)</option>
            <option value="RETURNED">Yêu cầu bổ sung (RETURNED)</option>
            <option value="APPROVED">Đã duyệt (APPROVED)</option>
            <option value="COMPLETED">Hoàn tất (COMPLETED)</option>
            <option value="REJECTED">Từ chối (REJECTED)</option>
            <option value="CANCELLED">Đã hủy (CANCELLED)</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="record-table w-full text-left text-xs">
            <thead className="bg-slate-100/75 dark:bg-slate-800/60 uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Mã Hồ sơ</th>
                <th className="py-3 px-4">Mã TK Đối chiếu</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Biểu phí / Kỳ hạn</th>
                <th className="py-3 px-4">Tài liệu</th>
                <th className="py-3 px-4">Ngày lập</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {listError ? <ListError error={listError} /> : isLoading ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-indigo-500" />
                      <span>Đang tải danh sách hồ sơ...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredDossiers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Không có hồ sơ phù hợp</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {searchTerm || statusFilter !== 'ALL' ? 'Thử đổi trạng thái hoặc xóa từ tìm kiếm.' :
                        canCreateDossier ? 'Chọn “Lập hồ sơ mới” để bắt đầu.' : 'Hồ sơ trong phạm vi được cấp sẽ xuất hiện tại đây.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredDossiers.map((d) => (
                  <tr
                    key={d.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td data-label="Mã Hồ sơ" className="py-3.5 px-4 font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                      {d.id.slice(0, 8)}...
                    </td>
                    <td data-label="Mã TK Đối chiếu" className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                      {d.externalAccountReference || '--'}
                    </td>
                    <td data-label="Trạng thái" className="py-3.5 px-4">{getStatusBadge(d.state)}</td>
                    <td data-label="Biểu phí / Kỳ hạn" className="py-3.5 px-4 text-slate-700 dark:text-slate-300">
                      <div className="font-semibold">
                        {parseInt(d.terms.feeVnd, 10).toLocaleString('vi-VN')} VND
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300">{d.terms.pricingMode === 'STANDARD_TARIFF' ? 'Biểu phí chuẩn' : 'Thỏa thuận cố định'} · {d.terms.termKind === 'FIXED' ? 'Có thời hạn' : 'Không kỳ hạn'}</div>
                    </td>
                    <td data-label="Tài liệu" className="py-3.5 px-4">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-100 text-[11px] font-semibold">
                        {d.documents?.length || 0} tệp
                      </span>
                    </td>
                    <td data-label="Ngày lập" className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                      {d.createdAt ? new Date(d.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) : '--'}
                    </td>
                    <td data-label="Thao tác" className="py-3.5 px-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedDossier(d)}
                        className="text-xs gap-1"
                      >
                        <span>Chi tiết</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <CursorPager pages={pages} next={data?.nextCursor} busy={isFetching} />
      </Card>

      {/* ─── Create Modal (B1.3.0 Compliant) ────────────────────────────────── */}
      {isCreateModalOpen && (
        <div className="fixed !m-0 inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Lập hồ sơ thu hộ" className="bg-slate-900 [&_input]:[color-scheme:light] dark:[&_input]:[color-scheme:dark] [&_label]:text-slate-300 border border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FolderGit2 className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">Lập hồ sơ thu hộ</h3>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="!border-indigo-500/40 !text-indigo-300 hover:!bg-indigo-500/10"
                  onClick={fillDemoDossierData}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Điền dữ liệu mẫu</span>
                </Button>
                <Button variant="ghost" size="sm" className="!text-slate-200 hover:!bg-slate-800" onClick={() => setIsCreateModalOpen(false)}>
                  Đóng
                </Button>
              </div>
            </div>

            <form onSubmit={handleCreateDraft} noValidate className="space-y-4 text-xs">
              {/* Relationship dropdown */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Quan hệ khách hàng <span className="text-rose-400">*</span>
                </label>
                {relError ? <p role="alert">Không tải được quan hệ khách hàng.</p> : relLoading ? (
                  <div className="text-xs text-slate-400 py-1.5">Đang tải danh sách quan hệ đối tác...</div>
                ) : !relData?.items?.length ? (
                  <div className="text-xs text-amber-400 py-2 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Không tìm thấy Relationship nào trong phạm vi quản lý.
                  </div>
                ) : (
                  <select
                    value={selectedRelationshipId}
                    onChange={(e) => { setSelectedRelationshipId(e.target.value); clearFieldError('relationshipId'); }}
                    className={`w-full text-xs bg-slate-950 border rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${formErrors.relationshipId ? 'border-rose-500/70 focus:ring-rose-500' : 'border-slate-700'}`}
                  >
                    <option value="">Chọn quan hệ khách hàng</option>
                    {relData.items.map((rel) => (
                      <option key={rel.id} value={rel.id}>
                        {rel.confirmedContact.personName} · {rel.id}
                      </option>
                    ))}
                  </select>
                )}
                {formErrors.relationshipId && (
                  <p className="text-xs text-rose-400 font-medium">{formErrors.relationshipId}</p>
                )}
                <CursorPager pages={{...relations,first:()=>{setSelectedRelationshipId('');relations.first();},back:()=>{setSelectedRelationshipId('');relations.back();},next:t=>{setSelectedRelationshipId('');relations.next(t);}}}
                  next={relData?.nextCursor} busy={relLoading} local={false}/>
              </div>

              <Input
                label="Mã đối chiếu tài khoản khách hàng *"
                placeholder="VD: ACC-CORP-98821"
                value={refCode}
                error={formErrors.refCode}
                onChange={(e) => { setRefCode(e.target.value); clearFieldError('refCode'); }}
              />

              {/* ─── Terms Section ─── */}
              <div className="pt-2 border-t border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-indigo-400 font-bold text-xs uppercase tracking-wider">
                  <Calendar className="w-4 h-4" />
                  <span>Điều khoản dịch vụ</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Mức phí dịch vụ (VND) *"
                    type="number"
                    required value={feeVnd}
                    error={formErrors.feeVnd}
                    onChange={(e) => { setFeeVnd(e.target.value); clearFieldError('feeVnd'); }}
                  />

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Bên chịu phí *
                    </label>
                    <select
                      value={feePayer}
                      onChange={(e) => setFeePayer(e.target.value as 'BENEFICIARY' | 'UNAGREED')}
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200"
                    >
                      <option value="BENEFICIARY">Bên thụ hưởng</option>
                      <option value="UNAGREED">Chưa thỏa thuận</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Chế độ định giá *
                    </label>
                    <select
                      value={pricingMode}
                      onChange={(e) => setPricingMode(e.target.value as 'NEGOTIATED_FIXED' | 'STANDARD_TARIFF')}
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200"
                    >
                      <option value="NEGOTIATED_FIXED">Thỏa thuận cố định</option>
                      <option value="STANDARD_TARIFF">Biểu phí chuẩn</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Loại kỳ hạn *
                    </label>
                    <select
                      value={termKind}
                      onChange={(e) => setTermKind(e.target.value as 'FIXED' | 'OPEN_ENDED')}
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200"
                    >
                      <option value="FIXED">Có thời hạn xác định</option>
                      <option value="OPEN_ENDED">Không xác định thời hạn</option>
                    </select>
                  </div>

                  <Input
                    label={'Ngày bắt đầu hiệu lực *' + (startOn ? ' · ' + dateCaption(startOn) : '')}
                    type="date"
                    required value={startOn}
                    error={formErrors.startOn}
                    onChange={(e) => { setStartOn(e.target.value); clearFieldError('startOn'); }}
                  />

                  {termKind === 'FIXED' && (
                    <Input
                      label={'Ngày hết hạn (không bao gồm ngày này) *' + (endExclusive ? ' · ' + dateCaption(endExclusive) : '')}
                      type="date"
                      required value={endExclusive}
                      error={formErrors.endExclusive}
                      onChange={(e) => { setEndExclusive(e.target.value); clearFieldError('endExclusive'); }}
                    />
                  )}

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Phiên bản điều khoản hợp đồng *
                    </label>
                    <select
                      value={clauseVersion}
                      disabled
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200"
                    >
                      <option value="NEGOTIATED-VA-1">NEGOTIATED-VA-1 (Thỏa thuận thu hộ tài khoản ảo)</option>
                      <option value="TARIFF-ACK-7D-1">TARIFF-ACK-7D-1 (Biểu phí chuẩn xác nhận 7 ngày)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* ─── Representation Section ─── */}
              <div className="pt-2 border-t border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-indigo-400 font-bold text-xs uppercase tracking-wider">
                  <UserCheck className="w-4 h-4" />
                  <span>Đại diện pháp luật & Thẩm quyền ký kết</span>
                </div>

                <DossierOcr onApply={(field, value) => {
                  const setters = {
                    personName: setRepPersonName,
                    title: setRepTitle,
                    scopeText: setRepScopeText,
                    validFrom: setRepValidFrom,
                    issuerReference: setRepIssuerRef,
                  };
                  setters[field](value);
                }} />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Căn cứ đại diện *
                    </label>
                    <select
                      value={repBasisType}
                      onChange={(e) => setRepBasisType(e.target.value as 'LEGAL_REPRESENTATIVE' | 'POWER_OF_ATTORNEY')}
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200"
                    >
                      <option value="LEGAL_REPRESENTATIVE">Người đại diện theo pháp luật</option>
                      <option value="POWER_OF_ATTORNEY">Người được ủy quyền</option>
                    </select>
                  </div>

                  <Input
                    label="Số văn bản / Giấy phép ĐKKD *"
                    required
                    maxLength={200}
                    value={repIssuerRef}
                    error={formErrors.repIssuerRef}
                    onChange={(e) => { setRepIssuerRef(e.target.value); clearFieldError('repIssuerRef'); }}
                  />

                  <Input
                    label="Họ tên người đại diện *"
                    required
                    maxLength={120}
                    value={repPersonName}
                    error={formErrors.repPersonName}
                    onChange={(e) => { setRepPersonName(e.target.value); clearFieldError('repPersonName'); }}
                  />

                  <Input
                    label="Chức danh đại diện *"
                    required
                    maxLength={120}
                    value={repTitle}
                    error={formErrors.repTitle}
                    onChange={(e) => { setRepTitle(e.target.value); clearFieldError('repTitle'); }}
                  />

                  <Input
                    label={'Hiệu lực đại diện từ ngày *' + (repValidFrom ? ' · ' + dateCaption(repValidFrom) : '')}
                    type="date"
                    required
                    value={repValidFrom}
                    error={formErrors.repValidFrom}
                    onChange={(e) => { setRepValidFrom(e.target.value); clearFieldError('repValidFrom'); }}
                  />

                  <div className="sm:col-span-2">
                    <Input
                      label="Phạm vi thẩm quyền *"
                      required
                      maxLength={1000}
                      value={repScopeText}
                      error={formErrors.repScopeText}
                      onChange={(e) => { setRepScopeText(e.target.value); clearFieldError('repScopeText'); }}
                    />
                  </div>
                </div>
              </div>

              <div className="p-3 bg-slate-950/70 rounded-xl border border-slate-800 text-[11px] text-slate-400">
                Sau khi tạo bản nháp, hãy tải tài liệu, chọn căn cứ đại diện và lưu trước khi nộp duyệt.
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setIsCreateModalOpen(false)}>
                  Hủy bỏ
                </Button>
                <Button type="submit" size="sm" isLoading={createMutation.isPending}>
                  Tạo hồ sơ nháp
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── Detail & Actions Modal (Advanced Dossier Actions) ──────────────── */}
      {selectedDossier && (
        <div className="fixed !m-0 inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FolderGit2 className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">Chi tiết Hồ sơ thu hộ</h3>
              </div>
              <Button variant="ghost" size="sm" className="!text-slate-200 hover:!bg-slate-800" onClick={closeDraft}>
                Đóng
              </Button>
            </div>

            {/* Overview Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-400 block mb-1">Mã hồ sơ:</span>
                <span className="font-mono text-indigo-300 select-all font-semibold">{selectedDossier.id.slice(0, 12)}...</span>
              </div>
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-400 block mb-1">Trạng thái:</span>
                {getStatusBadge(selectedDossier.state)}
              </div>
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-400 block mb-1">Phiên bản:</span>
                <span className="font-mono text-amber-300">v{selectedDossier.version}</span>
              </div>
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-400 block mb-1">Vòng duyệt:</span>
                <span className="font-mono text-slate-300">{selectedDossier.roundId ? `${selectedDossier.roundId.slice(0, 8)}...` : 'Chưa mở'}</span>
              </div>
            </div>

            {/* Terms Summary */}
            <div className="p-4 bg-slate-950/50 rounded-xl border border-slate-800/80 space-y-2 text-xs">
              <span className="font-semibold text-slate-300 uppercase tracking-wider text-[11px] block">
                Điều khoản thu hộ hiện hành
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-300">
                <div>
                  <span className="text-slate-400 text-[11px] block">Mức phí:</span>
                  <span className="font-bold text-white">{parseInt(selectedDossier.terms.feeVnd, 10).toLocaleString('vi-VN')} VND</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Chế độ giá:</span>
                  <span>{selectedDossier.terms.pricingMode === 'STANDARD_TARIFF' ? 'Biểu phí chuẩn' : 'Thỏa thuận cố định'}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Kỳ hạn:</span>
                  <span>{selectedDossier.terms.termKind === 'FIXED' ? 'Có thời hạn' : 'Không xác định thời hạn'}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Hiệu lực từ:</span>
                  <span>{dateCaption(selectedDossier.terms.startOn)}</span>
                </div>
              </div>
            </div>

            {/* Representation Summary */}
            <div className="p-4 bg-slate-950/50 rounded-xl border border-slate-800/80 space-y-2 text-xs">
              <span className="font-semibold text-slate-300 uppercase tracking-wider text-[11px] block">
                Người đại diện ký kết
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-slate-300">
                <div>
                  <span className="text-slate-400 text-[11px] block">Họ và tên:</span>
                  <span className="font-semibold text-white">{selectedDossier.representation.personName}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Chức vụ:</span>
                  <span>{selectedDossier.representation.title}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Căn cứ:</span>
                  <span>{selectedDossier.representation.basisType === 'POWER_OF_ATTORNEY' ? 'Ủy quyền' : 'Đại diện theo pháp luật'} ({selectedDossier.representation.issuerReference})</span>
                </div>
              </div>
            </div>

            {selectedDossier.allowedActions.includes('UPDATE') &&
              <DraftDocuments key={selectedDossier.id + ':' + selectedDossier.version} draft={selectedDossier}
                onDirty={setUnsaved} onSaved={draft => { setUnsaved(false); setSelectedDossier(current => current?.id === draft.id ? draft : current); refreshDossiers(); }} />}
            {unsaved && <p role="status" className="text-sm text-amber-300">Hãy lưu nháp trước khi thực hiện quyết định.</p>}
            {/* Server-governed Action Toolbar (B §6 Permission Guards) */}
            <div className="p-4 rounded-xl bg-slate-950/80 border border-indigo-500/20 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                  Thao tác hồ sơ
                </span>
                <span className="text-[11px] text-slate-500">
                  Thao tác phụ thuộc vào trạng thái hồ sơ và quyền hiện tại.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800">
                {!(selectedDossier.allowedActions?.length || selectedDossier.blockedActions?.length) && (
                  <p className="text-xs text-amber-400/90">
                    Không có thao tác khả dụng (kiểm tra đúng tài khoản MAKER được gán cho Relationship và trạng thái hoạt động của Relationship).
                  </p>
                )}
                {/* SUBMIT Action */}
                <ActionButton
                  disabled={unsaved || uploading}
                  action="SUBMIT"
                  allowedActions={selectedDossier.allowedActions}
                  blockedActions={selectedDossier.blockedActions}
                  onClick={() => { setAssessment({}); setSelectedL1Reviewer(''); setSelectedL2Reviewer(''); setIsSubmitModalOpen(true); }}
                  className="gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Nộp thẩm định (SUBMIT)</span>
                </ActionButton>

                {/* WITHDRAW Action */}
                <ActionButton
                  action="WITHDRAW"
                  allowedActions={selectedDossier.allowedActions}
                  blockedActions={selectedDossier.blockedActions}
                  variant="secondary"
                  onClick={() => setIsWithdrawModalOpen(true)}
                  className="gap-1.5"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Thu hồi hồ sơ (WITHDRAW)</span>
                </ActionButton>

                {/* CANCEL Action */}
                <ActionButton
                  disabled={unsaved || uploading}
                  action="CANCEL"
                  allowedActions={selectedDossier.allowedActions}
                  blockedActions={selectedDossier.blockedActions}
                  variant="danger"
                  onClick={() => setIsCancelModalOpen(true)}
                  className="gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Hủy hồ sơ (CANCEL)</span>
                </ActionButton>

                {/* CLONE Action */}
                <ActionButton
                  action="CLONE"
                  allowedActions={selectedDossier.allowedActions}
                  blockedActions={selectedDossier.blockedActions}
                  variant="outline"
                  isLoading={cloneMutation.isPending}
                  onClick={() => cloneMutation.mutate(selectedDossier)}
                  className="gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Nhân bản (CLONE)</span>
                </ActionButton>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-800">
              <Button variant="secondary" size="sm" onClick={closeDraft}>
                Đóng
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Submit Reviewer Selection Modal (Item 6.2 Reviewer Options API) ── */}
      {isSubmitModalOpen && selectedDossier && (
        <div className="fixed !m-0 inset-0 bg-black/75 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg max-h-[90dvh] overflow-y-auto w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Send className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">Chỉ định Người thẩm định (L1/L2 Reviewers)</h3>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setIsSubmitModalOpen(false)}>
                Đóng
              </Button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="p-3 bg-indigo-950/40 border border-indigo-500/20 rounded-xl text-slate-300 text-[11px] leading-relaxed">
                Chỉ những người đủ thẩm quyền và độc lập với người lập hồ sơ mới có thể được chọn.
              </div>

              {reviewerError ? <p role="alert">Không tải được danh sách người duyệt. Mở lại sau khi kiểm tra hồ sơ.</p> : reviewerLoading ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-400">
                  <RefreshCw className="w-5 h-5 animate-spin text-indigo-500" />
                  <span>Đang tải danh sách Kiểm soát viên đủ điều kiện...</span>
                </div>
              ) : (
                <>
                  {/* L1 Reviewer Dropdown */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Kiểm soát viên L1 (Checker) <span className="text-rose-400">*</span>
                    </label>
                    <select
                      value={selectedL1Reviewer}
                      onChange={(e) => setSelectedL1Reviewer(e.target.value)}
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">-- Chọn Kiểm soát viên L1 --</option>
                      {reviewerData?.items
                        ?.filter((r: ReviewerOption) => r.level === 'L1')
                        .map((r: ReviewerOption) => (
                          <option key={r.userId} value={r.userId}>
                            {r.displayName} ({r.userId.slice(0, 8)}...)
                          </option>
                        ))}
                    </select>
                  </div>

                  {/* L2 Reviewer Dropdown */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Lãnh đạo phê duyệt L2 (theo chính sách áp dụng)
                    </label>
                    <select
                      value={selectedL2Reviewer}
                      onChange={(e) => setSelectedL2Reviewer(e.target.value)}
                      className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">-- Không yêu cầu L2 (Chỉ duyệt L1) --</option>
                      {reviewerData?.items
                        ?.filter((r: ReviewerOption) => r.level === 'L2')
                        .map((r: ReviewerOption) => (
                          <option key={r.userId} value={r.userId}>
                            {r.displayName} ({r.userId.slice(0, 8)}...)
                          </option>
                        ))}
                    </select>
                  </div>

                  <MandatoryFields value={assessment} onChange={setAssessment} sources={sourceFiles(selectedDossier)}
                    required={selectedDossier.mandatoryChecks.map(c => c.code)} />
                </>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <Button variant="outline" size="sm" onClick={() => setIsSubmitModalOpen(false)}>
                  Hủy bỏ
                </Button>
                <Button
                  size="sm"
                  disabled={!!reviewerError || !selectedL1Reviewer || selectedL1Reviewer === selectedL2Reviewer || submitMutation.isPending}
                  isLoading={submitMutation.isPending}
                  onClick={() => submitMutation.mutate()}
                >
                  Xác nhận Nộp duyệt
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── Withdraw Confirmation Modal ────────────────────────────────────── */}
      {isWithdrawModalOpen && (
        <div className="fixed !m-0 inset-0 bg-black/75 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-slate-900 [color-scheme:dark] [&_label]:text-slate-300 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Undo2 className="w-5 h-5 text-amber-400" />
              <span>Thu hồi hồ sơ thẩm định</span>
            </h3>
            <p className="text-xs text-slate-400">
              Hồ sơ đang trong quá trình duyệt sẽ được thu hồi về trạng thái <strong>DRAFT</strong>. Vòng thẩm định hiện tại sẽ bị hủy bỏ.
            </p>
            <Input
              label="Lý do thu hồi hồ sơ *"
              placeholder="VD: Cần cập nhật lại biểu phí theo yêu cầu của khách hàng"
              value={withdrawReason}
              onChange={(e) => setWithdrawReason(e.target.value)}
            />
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setIsWithdrawModalOpen(false)}>
                Hủy bỏ
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!withdrawReason.trim()}
                isLoading={withdrawMutation.isPending}
                onClick={() => withdrawMutation.mutate()}
              >
                Xác nhận thu hồi
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Cancel Confirmation Modal ──────────────────────────────────────── */}
      {isCancelModalOpen && (
        <div className="fixed !m-0 inset-0 bg-black/75 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-slate-900 [color-scheme:dark] [&_label]:text-slate-300 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-base text-rose-400 flex items-center gap-2">
              <XCircle className="w-5 h-5" />
              <span>Hủy bỏ hồ sơ thu hộ</span>
            </h3>
            <p className="text-xs text-slate-400">
              Hành động này sẽ đóng vĩnh viễn hồ sơ và chuyển sang <strong>CANCELLED</strong>. Bạn không thể hoàn tác thao tác này.
            </p>
            <Input
              label="Lý do hủy hồ sơ *"
              placeholder="VD: Khách hàng tạm dừng kế hoạch triển khai"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setIsCancelModalOpen(false)}>
                Đóng
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!cancelReason.trim()}
                isLoading={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate()}
              >
                Xác nhận Hủy hồ sơ
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
