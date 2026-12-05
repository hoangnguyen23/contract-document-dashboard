import { ContractHistory } from './ContractHistory';
import { usePages } from '@/hooks/usePages';
import { CursorPager, ListError } from '@/components/common/CursorPager';
import { useStaffInvitations } from '../signing-portal/staffInvitations';
import { useIntentKey } from '@/features/approvals/useIntentKey';
import type { ContractCommand } from '@/types/business';
import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contractApi } from '@/lib/businessApi';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ActionButton } from '@/components/common/ActionGuard';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import {
  FileText,
  Search,
  Filter,
  RefreshCw,
  ChevronRight,
  PauseCircle,
  PlayCircle,
  XCircle,
} from 'lucide-react';
import type { Contract } from '@/types/business';
import { formatApiError } from '@/lib/apiUtils';
import { HandwrittenSigning } from '@/features/signing/HandwrittenSigning';
import { ContractDocumentReview } from '@/features/document-review/ContractDocumentReview';
import { SigningPacketsPanel } from '@/features/signing-packets/SigningPacketsPanel';
import { EvidenceOptions } from '@/features/signing-packets/EvidenceOptions';
import { useContractEvidence } from '@/features/signing-packets/contractEvidence';
import { SigningInvitations } from '@/features/signing-portal/SigningInvitations';

export const ContractsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { success, showApiError } = useToast();
  const { user } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedContract, setSelectedContract] = useState<Contract | null>(null);
  const [signatureDraftDirty, setSignatureDraftDirty] = useState(false);
  const [signingPacketDirty, setSigningPacketDirty] = useState(false);
  const [invitationDirty, setInvitationDirty] = useState(false);
  const signingWorkDirty = signatureDraftDirty || signingPacketDirty || invitationDirty;
  const [searchParams, setSearchParams] = useSearchParams();
  const contractId = searchParams.get('id');
  const relationshipId = searchParams.get('relationshipId');
  const validId = contractId !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(contractId);
  const detail = useQuery({
    queryKey: ['contract-detail', contractId],
    queryFn: () => contractApi.getById(contractId!),
    enabled: validId,
    retry: false,
  });
  useEffect(() => {
    setSelectedContract(detail.data ?? null);
  }, [contractId, detail.data]);
  useEffect(() => {
    if (!signingWorkDirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [signingWorkDirty]);

  function closeDetail() {
    if (signingWorkDirty && !window.confirm('Bạn đang có thao tác ký, quyết định hoặc lời mời cần xử lý. Đóng chi tiết hợp đồng?')) return;
    setSelectedContract(null);
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('id');
      return next;
    }, { replace: true });
  }

  // Action Modals
  const [isHoldModalOpen, setIsHoldModalOpen] = useState(false);
  const [isReleaseModalOpen, setIsReleaseModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);

  // Form states
  const [holdReason, setHoldReason] = useState('');
  const [releaseBasis, setReleaseBasis] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [decisionSource, setDecisionSource] = useState<Contract | null>(null);
  const invitations = useStaffInvitations(isCancelModalOpen ? selectedContract?.id ?? '' : '');
  const [requiresCancellationProofFor, setRequiresCancellationProofFor] = useState<string>();
  const cancellationEvidenceRequired = (!!selectedContract && requiresCancellationProofFor === selectedContract.id) || !!selectedContract?.signingPacketId || !!invitations.list.data?.some(item => item.submittedAt);
  const [commandError, setCommandError] = useState('');
  const evidence = useContractEvidence(selectedContract, isHoldModalOpen || isReleaseModalOpen || isCancelModalOpen);
  const releasableRisks = selectedContract?.readinessRisks.filter(risk => !risk.resolvedAt && risk.raisedBy !== user?.id) ?? [];

  const pages = usePages();
  const { data, isLoading, refetch, isFetching, error: listError } = useQuery({
    queryKey: ['contracts-list', relationshipId, pages.cursor],
    queryFn: () => contractApi.list({ ...(pages.cursor && {cursor:pages.cursor}), ...(relationshipId && {relationshipId}) }),
  });

  const intent = useIntentKey();
  const command = useMutation({
    mutationFn: ({ contract, body }: {contract: Contract; body: ContractCommand}) =>
      contractApi.command(contract, body, intent.keyFor(contract.id, contract.version, body)),
    onSuccess: (updated) => {
      intent.clear();
      void queryClient.invalidateQueries({ queryKey: ['contracts-list'] });
      void queryClient.invalidateQueries({ queryKey: ['dossiers-list'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      queryClient.setQueryData(['contract-detail', updated.id], updated);
      setIsHoldModalOpen(false);
      setIsReleaseModalOpen(false);
      setIsCancelModalOpen(false);
      setHoldReason('');
      setReleaseBasis('');
      setCancelReason('');
      setSelectedContract(current => current?.id === updated.id ? updated : current);
      success('Đã cập nhật hợp đồng', `Trạng thái ${updated.state} · Điều kiện hiệu lực ${updated.readiness}`);
    },
    onError: (err, request) => {
      const problem = formatApiError(err);
      if (request.body.action === 'CANCEL' && problem.code === 'READINESS_BLOCKED' &&
          request.body.cancellationEvidenceFileIds.length === 0) {
        setRequiresCancellationProofFor(request.contract.id);
        setCommandError(problem.message);
        return;
      }
      showApiError(err, () => { void detail.refetch(); void refetch(); });
    },
  });

  function submitContractCommand(event: React.FormEvent<HTMLFormElement>, action: 'hold' | 'release' | 'cancel') {
    event.preventDefault();
    setCommandError('');
    if (!selectedContract || command.isPending) return;
    if (decisionSource?.id !== selectedContract.id || decisionSource.version !== selectedContract.version) {
      setCommandError('Hợp đồng đã đổi phiên bản. Đóng hộp thoại và kiểm tra lại trước khi quyết định.');
      return;
    }
    const fields = new FormData(event.currentTarget);
    const evidenceIds = fields.getAll('files').map(String);
    const requireEvidence = action !== 'cancel' || cancellationEvidenceRequired;
    if ((requireEvidence && !evidenceIds.length) || evidenceIds.length > 20 || evidenceIds.some(id => !evidence.files.some(file => file.id === id))) {
      setCommandError(requireEvidence ? 'Chọn từ 1 đến 20 bằng chứng đã quét sạch.' : 'Chọn tối đa 20 bằng chứng đã quét sạch.');
      return;
    }
    if (action === 'hold') command.mutate({ contract: selectedContract, body: {action:'HOLD_READINESS', reason:holdReason.trim(), evidenceIds} });
    if (action === 'cancel') command.mutate({ contract: selectedContract, body: {action:'CANCEL', reason:cancelReason.trim(), cancellationEvidenceFileIds:evidenceIds} });
    if (action === 'release') {
      const riskId = String(fields.get('riskId') ?? '');
      if (!releasableRisks.some(risk => risk.id === riskId)) { setCommandError('Chọn rủi ro đang mở đủ điều kiện giải tỏa.'); return; }
      command.mutate({ contract: selectedContract, body: {action:'RELEASE_READINESS', riskId, basis:releaseBasis.trim(), evidenceIds} });
    }
  }

  const evidenceFields = <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium">Tài liệu bằng chứng</span>
      <Button type="button" variant="outline" size="sm" disabled={evidence.loading} onClick={() => void evidence.refresh()}>Cập nhật</Button>
    </div>
    {evidence.error && <p role="alert" className="text-xs text-rose-300">{formatApiError(evidence.error).message}</p>}
    <EvidenceOptions files={evidence.files} name="files" />
    {commandError && <p role="alert" className="text-xs text-rose-300">{commandError}</p>}
  </div>;

  const contracts = data?.items || [];

  const filteredContracts = contracts.filter((c) => {
    const matchSearch =
      c.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.dossierId?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.branchId?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || c.state === statusFilter;
    return matchSearch && matchStatus;
  });

  const getStatusBadge = (state: string) => {
    switch (state) {
      case 'ACTIVE':
        return <Badge variant="emerald">Đang hiệu lực (ACTIVE)</Badge>;
      case 'PREPARED':
        return <Badge variant="indigo">Đã lập xong (PREPARED)</Badge>;
      case 'SCHEDULED':
        return <Badge variant="indigo">Chờ ngày hiệu lực (SCHEDULED)</Badge>;
      case 'EXPIRED':
        return <Badge variant="slate">Hết hạn (EXPIRED)</Badge>;
      case 'TERMINATED':
        return <Badge variant="rose">Đã chấm dứt (TERMINATED)</Badge>;
      case 'CANCELLED':
        return <Badge variant="slate">Đã hủy (CANCELLED)</Badge>;
      default:
        return <Badge variant="slate">{state}</Badge>;
    }
  };

  const getReadinessBadge = (readiness: string) => {
    switch (readiness) {
      case 'READY':
        return <Badge variant="emerald">Sẵn sàng (READY)</Badge>;
      case 'PENDING':
        return <Badge variant="amber">Chờ xác minh (PENDING)</Badge>;
      case 'REVIEW_REQUIRED':
        return <Badge variant="rose">Cần rà soát (REVIEW_REQUIRED)</Badge>;
      default:
        return <Badge variant="slate">{readiness}</Badge>;
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-500" />
            <span>Quản lý Hợp đồng (Contracts)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Tra cứu hợp đồng đã phát hành từ hồ sơ thẩm định và theo dõi vòng đời ký kết.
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
        </div>
      </div>

      {contractId && detail.isFetching && !selectedContract && <p role="status" className="text-sm text-slate-400">Đang mở chi tiết hợp đồng…</p>}
      {contractId && (!validId || detail.isError) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-800 p-3 text-sm text-rose-200">
          {!validId ? 'Mã hợp đồng không hợp lệ.' : formatApiError(detail.error).message}
          <Button type="button" size="sm" variant="secondary" onClick={closeDetail}>Về danh sách</Button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo Mã hợp đồng, Mã hồ sơ..."
            className="w-full pl-9 pr-4 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="PREPARED">Đã lập xong (PREPARED)</option>
            <option value="SCHEDULED">Chờ ngày hiệu lực (SCHEDULED)</option>
            <option value="ACTIVE">Đang hiệu lực (ACTIVE)</option>
            <option value="EXPIRED">Hết hạn (EXPIRED)</option>
            <option value="TERMINATED">Đã chấm dứt (TERMINATED)</option>
            <option value="CANCELLED">Đã hủy (CANCELLED)</option>
          </select>
        </div>
      </div>

      {/* Contracts Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="record-table w-full text-left text-xs">
            <thead className="bg-slate-100/75 dark:bg-slate-800/60 uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Mã Hợp đồng</th>
                <th className="py-3 px-4">Mã Hồ sơ gốc</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Độ sẵn sàng (Readiness)</th>
                <th className="py-3 px-4">Dịch vụ</th>
                <th className="py-3 px-4">Ngày tạo</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {listError ? <ListError error={listError} /> : isLoading ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-indigo-500" />
                      <span>Đang nạp danh sách hợp đồng...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredContracts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <p className="text-sm font-semibold">Chưa có hợp đồng nào</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Hợp đồng sẽ được phát hành tự động sau khi Hồ sơ thu hộ được L1/L2 phê duyệt thành công.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredContracts.map((c) => (
                  <tr
                    key={c.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td data-label="Mã Hợp đồng" className="py-3.5 px-4 font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                      {c.id.slice(0, 8)}...
                    </td>
                    <td data-label="Mã Hồ sơ gốc" className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                      {c.dossierId ? `${c.dossierId.slice(0, 8)}...` : '--'}
                    </td>
                    <td data-label="Trạng thái" className="py-3.5 px-4">{getStatusBadge(c.state)}</td>
                    <td data-label="Độ sẵn sàng (Readiness)" className="py-3.5 px-4">{getReadinessBadge(c.readiness)}</td>
                    <td data-label="Dịch vụ" className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                      {c.serviceState}
                    </td>
                    <td data-label="Ngày tạo" className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                      {c.createdAt ? new Date(c.createdAt).toLocaleDateString('vi-VN') : '--'}
                    </td>
                    <td data-label="Thao tác" className="py-3.5 px-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSearchParams(previous => {
                          const next = new URLSearchParams(previous);
                          next.set('id', c.id);
                          return next;
                        })}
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

      {/* ─── Detail Modal (Contract Actions - Item 6.4) ──────────────────────── */}
      {selectedContract?.id === contractId && selectedContract && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-6 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">Chi tiết Hợp đồng Thu hộ</h3>
              </div>
              <Button variant="ghost" size="sm" onClick={closeDetail}>
                Đóng
              </Button>
            </div>

            {/* Overview Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-500 block mb-1">Mã hợp đồng:</span>
                <span className="font-mono text-indigo-300 font-semibold">{selectedContract.id.slice(0, 12)}...</span>
              </div>
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-500 block mb-1">Trạng thái:</span>
                {getStatusBadge(selectedContract.state)}
              </div>
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-500 block mb-1">Độ sẵn sàng:</span>
                {getReadinessBadge(selectedContract.readiness)}
              </div>
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-slate-500 block mb-1">Trạng thái dịch vụ:</span>
                <span className="font-mono text-slate-200 font-semibold">{selectedContract.serviceState}</span>
              </div>
            </div>

            {/* Approved Terms */}
            {(selectedContract.currentVersion?.terms ?? selectedContract.approvedTerms) && (
              <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800 space-y-2 text-xs">
                <span className="font-semibold text-slate-300 uppercase tracking-wider text-[11px] block">
                  Điều khoản hợp đồng (Approved Terms)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-300">
                  <div>
                    <span className="text-slate-500 text-[11px] block">Mức phí:</span>
                    <span className="font-bold text-white">
                      {parseInt((selectedContract.currentVersion?.terms ?? selectedContract.approvedTerms)!.feeVnd, 10).toLocaleString('vi-VN')} VND
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px] block">Chế độ giá:</span>
                    <span>{(selectedContract.currentVersion?.terms ?? selectedContract.approvedTerms)!.pricingMode}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px] block">Kỳ hạn:</span>
                    <span>{(selectedContract.currentVersion?.terms ?? selectedContract.approvedTerms)!.termKind}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px] block">Bắt đầu:</span>
                    <span>{(selectedContract.currentVersion?.terms ?? selectedContract.approvedTerms)!.startOn}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries({changes:'Phụ lục',notices:'Thông báo',obligations:'Nghĩa vụ',incidents:'Sự cố','control-requests':'Kiểm soát dịch vụ',jobs:'Công việc nền'}).map(([path,label])=>
                <Link key={path} className="rounded-lg border border-slate-600 px-3 py-2 text-indigo-300 hover:underline"
                  to={'/'+path+'?'+(path==='jobs'?'parentKind=CONTRACT&parentId=':'contractId=')+selectedContract.id}>{label}</Link>)}
            </div>
            <ContractHistory key={selectedContract.id} contract={selectedContract}/>
            <HandwrittenSigning key={selectedContract.id} contract={selectedContract} onCloseGuard={setSignatureDraftDirty} />
            <SigningInvitations key={`invitations-${selectedContract.id}`} contract={selectedContract} onCloseGuard={setInvitationDirty} />
            <ContractDocumentReview key={`review-${selectedContract.id}`} contract={selectedContract} />
            <SigningPacketsPanel key={`packets-${selectedContract.id}`} contract={selectedContract} onCloseGuard={setSigningPacketDirty} />

            {/* Server-governed Action Toolbar (Item 6.4 Contract Actions) */}
            <div className="p-4 rounded-xl bg-slate-950/80 border border-indigo-500/20 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                  Thao tác Quản lý Hợp đồng (B §6)
                </span>
                <span className="text-[11px] text-slate-500">
                  Căn cứ vào allowedActions của Hợp đồng
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800">
                {/* HOLD_READINESS Button */}
                <ActionButton
                  action="HOLD_READINESS"
                  allowedActions={selectedContract.allowedActions}
                  blockedActions={selectedContract.blockedActions}
                  variant="secondary"
                  onClick={() => { setDecisionSource(selectedContract); setCommandError(''); setIsHoldModalOpen(true); }}
                  className="gap-1.5"
                >
                  <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
                  <span>Tạm hoãn sẵn sàng (HOLD_READINESS)</span>
                </ActionButton>

                {/* RELEASE_READINESS Button */}
                <ActionButton
                  action="RELEASE_READINESS"
                  allowedActions={selectedContract.allowedActions}
                  blockedActions={selectedContract.blockedActions}
                  variant="primary"
                  onClick={() => { setDecisionSource(selectedContract); setCommandError(''); setIsReleaseModalOpen(true); }}
                  className="gap-1.5"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>Giải tỏa sẵn sàng (RELEASE_READINESS)</span>
                </ActionButton>

                {/* CANCEL Button */}
                <ActionButton
                  action="CANCEL"
                  allowedActions={selectedContract.allowedActions}
                  blockedActions={selectedContract.blockedActions}
                  variant="danger"
                  onClick={() => { setDecisionSource(selectedContract); setCommandError(''); setIsCancelModalOpen(true); }}
                  className="gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Hủy hợp đồng (CANCEL)</span>
                </ActionButton>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-800">
              <Button variant="secondary" size="sm" onClick={closeDetail}>
                Đóng
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Hold Readiness Modal ──────────────────────────────────────────── */}
      {isHoldModalOpen && selectedContract && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <form role="dialog" aria-modal="true" aria-label="Tạm hoãn sẵn sàng" onSubmit={event => submitContractCommand(event, 'hold')} className="max-h-[90dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-base text-amber-400 flex items-center gap-2">
              <PauseCircle className="w-5 h-5" />
              <span>Tạm hoãn sẵn sàng Hợp đồng</span>
            </h3>
            <p className="text-xs text-slate-400">
              Kiểm soát viên độc lập kích hoạt tạm hoãn khi phát hiện rủi ro pháp lý hoặc tài khoản chưa đủ điều kiện.
            </p>
            <Input
              label="Lý do tạm hoãn *"
              placeholder="VD: Nghi ngờ thông tin tài khoản đối chiếu chưa xác thực"
              value={holdReason}
              maxLength={1000}
              onChange={(e) => setHoldReason(e.target.value)}
            />
            {evidenceFields}
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <Button type="button" variant="outline" size="sm" disabled={command.isPending} onClick={() => setIsHoldModalOpen(false)}>
                Hủy bỏ
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={command.isPending}
                disabled={!holdReason.trim() || !evidence.files.length}
              >
                Xác nhận Tạm hoãn
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* ─── Release Readiness Modal ───────────────────────────────────────── */}
      {isReleaseModalOpen && selectedContract && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <form role="dialog" aria-modal="true" aria-label="Giải tỏa sẵn sàng" onSubmit={event => submitContractCommand(event, 'release')} className="max-h-[90dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-base text-emerald-400 flex items-center gap-2">
              <PlayCircle className="w-5 h-5" />
              <span>Giải tỏa sẵn sàng Hợp đồng</span>
            </h3>
            <p className="text-xs text-slate-400">
              Kiểm soát viên độc lập xác nhận rủi ro đã được giải tỏa đầy đủ căn cứ bằng chứng.
            </p>
            <label className="block text-sm">Rủi ro cần giải tỏa
              <select name="riskId" defaultValue="" required className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 p-2">
                <option value="">Chọn rủi ro đang mở</option>
                {releasableRisks.map(risk => <option key={risk.id} value={risk.id}>{risk.reason} · {new Date(risk.raisedAt).toLocaleString('vi-VN')}</option>)}
              </select>
            </label>
            <Input
              label="Cơ sở giải tỏa rủi ro *"
              placeholder="VD: Đã đối soát xác thực văn bản ủy quyền bổ sung"
              value={releaseBasis}
              maxLength={1000}
              onChange={(e) => setReleaseBasis(e.target.value)}
            />
            {evidenceFields}
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <Button type="button" variant="outline" size="sm" disabled={command.isPending} onClick={() => setIsReleaseModalOpen(false)}>
                Hủy bỏ
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={command.isPending}
                disabled={!releaseBasis.trim() || !evidence.files.length || !releasableRisks.length}
              >
                Xác nhận Giải tỏa
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* ─── Cancel Contract Modal ─────────────────────────────────────────── */}
      {isCancelModalOpen && selectedContract && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <form role="dialog" aria-modal="true" aria-label="Hủy hợp đồng" onSubmit={event => submitContractCommand(event, 'cancel')} className="max-h-[90dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-base text-rose-400 flex items-center gap-2">
              <XCircle className="w-5 h-5" />
              <span>Hủy bỏ Hợp đồng trước hiệu lực</span>
            </h3>
            <Input
              label="Lý do hủy hợp đồng *"
              value={cancelReason}
              maxLength={1000}
              onChange={(e) => setCancelReason(e.target.value)}
            />
            <p className="text-xs text-slate-300 break-all">Hủy hợp đồng {selectedContract.id} và hồ sơ liên quan. Nếu đã có hồ sơ ký hoặc doanh nghiệp đã gửi bản ký qua cổng, cần người kiểm soát độc lập và bằng chứng hủy.</p>
            {!cancellationEvidenceRequired && (!invitations.secure || invitations.list.isError) &&
              <p className="text-xs text-slate-300">Chưa xác định được lịch sử nộp qua cổng. Máy chủ sẽ kiểm tra lại khi xác nhận hủy.</p>}
            {cancellationEvidenceRequired && <p className="text-amber-300 text-xs">Đã có hồ sơ ký hoặc bản nộp qua cổng. Bắt buộc chọn bằng chứng hủy.</p>}
            {evidenceFields}
            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <Button type="button" variant="outline" size="sm" disabled={command.isPending} onClick={() => setIsCancelModalOpen(false)}>
                Hủy bỏ
              </Button>
              <Button
                type="submit"
                variant="danger"
                size="sm"
                isLoading={command.isPending}
                disabled={!cancelReason.trim() || invitations.list.isFetching}
              >
                Xác nhận Hủy hợp đồng
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
