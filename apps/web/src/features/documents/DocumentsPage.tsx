import { usePermission } from '@/hooks/usePermission';
import { FileDetails } from './FileDetails';
import { Link } from 'react-router-dom';
import { useIntentKey } from '../approvals/useIntentKey';
import { usePages } from '@/hooks/usePages';
import { CursorPager, ListError } from '@/components/common/CursorPager';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contractApi, dossierApi, fileApi, relationshipApi } from '@/lib/businessApi';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import {
  Files,
  Search,
  Filter,
  RefreshCw,
  UploadCloud,
  Download,
  FileText,
  AlertTriangle,
} from 'lucide-react';

export const DocumentsPage: React.FC = () => {
  const { isMaker, isChecker, isDataOfficer } = usePermission();
  const canUpload = isMaker || isChecker || isDataOfficer;
  const queryClient = useQueryClient();
  const { success, showApiError } = useToast();
  const [params, setParams] = useSearchParams();
  const linkedContract = params.get('contract');
  const hasLinkedContract = !!linkedContract && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(linkedContract);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(canUpload && hasLinkedContract);
  const uploadIntent = useIntentKey();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Upload form state
  const [targetKind, setTargetKind] = useState<'RELATIONSHIP' | 'DOSSIER' | 'CONTRACT'>(hasLinkedContract ? 'CONTRACT' : 'RELATIONSHIP');
  const [targetId, setTargetId] = useState(hasLinkedContract ? linkedContract : '');
  const [purpose, setPurpose] = useState<
    | 'SERVICE_APPLICATION'
    | 'CORPORATE_ID'
    | 'REPRESENTATION_BASIS'
    | 'SERVICE_TERMS'
    | 'IDENTITY_IMAGE'
    | 'SIGNING_COPY'
    | 'NOTICE_EVIDENCE'
    | 'DUTY_EVIDENCE'
    | 'CONTROL_EVIDENCE'
    | 'DATA_BASIS'
  >('REPRESENTATION_BASIS');

  const pages = usePages();
  const { data, isLoading, refetch, isFetching, error: listError } = useQuery({
    queryKey: ['files-list', pages.cursor],
    queryFn: () => fileApi.list(pages.cursor ? {cursor:pages.cursor} : {}),
  });

  const targets = useQuery({
    queryKey: ['targets-for-document-upload', targetKind],
    queryFn: async () => {
      const request = { limit: '50' };
      if (targetKind === 'CONTRACT') return (await contractApi.list(request)).items;
      if (targetKind === 'DOSSIER') return (await dossierApi.list(request)).items;
      return (await relationshipApi.list(request)).items;
    },
    enabled: isUploadModalOpen,
  });
  const directTarget = useQuery({
    queryKey: ['contract-detail', linkedContract],
    queryFn: () => contractApi.getById(linkedContract!),
    enabled: isUploadModalOpen && targetKind === 'CONTRACT' && hasLinkedContract,
    retry: false,
  });
  const options = new Map<string, { id: string; branchId: string }>();
  for (const target of targets.data ?? []) options.set(target.id, target);
  if (targetKind === 'CONTRACT' && directTarget.data) options.set(directTarget.data.id, directTarget.data);
  const target = targetId ? options.get(targetId) : undefined;

  function closeUpload() {
    setIsUploadModalOpen(false);
    setSelectedFile(null);
    if (hasLinkedContract) setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('contract');
      return next;
    }, { replace: true });
  }

  const uploadMutation = useMutation({
    mutationFn: (file: File) => {
      if (!target) throw new Error('Chọn đối tượng trong phạm vi được phép tải lên.');
      return fileApi.upload(file, target.branchId, purpose, targetKind, target.id, uploadIntent.keyFor(target.branchId, purpose, targetKind, target.id));
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['files-list'] });
      if (res.targetKind === 'CONTRACT') void queryClient.invalidateQueries({ queryKey: ['contract-signing-files', res.targetId] });
      closeUpload();
      success('Tải lên tệp thành công', `${res.filename} đã được gửi tới ClamAV quét mã độc.`);
    },
    onError: (err) => showApiError(err),
  });

  const files = data?.items || [];

  const filteredFiles = files.filter((f) => {
    const matchSearch =
      f.filename.toLowerCase().includes(searchTerm.toLowerCase()) ||
      f.id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || f.state === statusFilter;
    return matchSearch && matchStatus;
  });

  const getScanBadge = (state: string) => {
    switch (state) {
      case 'CLEAN':
        return <Badge variant="emerald">An toàn (CLEAN)</Badge>;
      case 'SCANNING':
        return <Badge variant="amber">Đang quét virus</Badge>;
      case 'INFECTED':
        return <Badge variant="rose">Phát hiện virus (INFECTED)</Badge>;
      case 'DISPOSED':
        return <Badge variant="slate">Đã tiêu hủy (DISPOSED)</Badge>;
      case 'SCAN_FAILED':
        return <Badge variant="rose">Quét lỗi (SCAN_FAILED)</Badge>;
      default:
        return <Badge variant="slate">{state}</Badge>;
    }
  };

  const handleStartUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      showApiError(new Error('Vui lòng chọn tệp tin cần tải lên'));
      return;
    }

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowedTypes.includes(selectedFile.type)) {
      showApiError(new Error('Định dạng tệp không hợp lệ. Chỉ chấp nhận PDF, JPEG hoặc PNG.'));
      return;
    }

    const maxBytes = 10 * 1024 * 1024;
    if (selectedFile.size < 1 || selectedFile.size > maxBytes) {
      showApiError(new Error('Dung lượng tệp phải từ 1 byte đến tối đa 10 MiB.'));
      return;
    }

    uploadMutation.mutate(selectedFile);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {params.get('id') && <FileDetails key={params.get('id')} id={params.get('id')!} onChange={()=>{
        void queryClient.invalidateQueries({queryKey:['files-list']});
        setParams(previous=>{const next=new URLSearchParams(previous);next.delete('id');return next;});
      }}/>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Files className="w-5 h-5 text-indigo-500" />
            <span>Tài liệu và bằng chứng</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Lưu trữ bằng chứng hợp đồng, kiểm tra an toàn virus ClamAV và áp dụng chính sách bảo mật tệp.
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

          {canUpload && <Button
            size="sm"
            onClick={() => setIsUploadModalOpen(true)}
            className="gap-1.5"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Tải lên tài liệu</span>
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
            placeholder="Tìm theo Tên tệp tin, Mã UUID..."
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
            <option value="ALL">Tất cả trạng thái quét</option>
            <option value="CLEAN">CLEAN (An toàn)</option>
            <option value="SCANNING">SCANNING (Đang quét)</option>
            <option value="SCAN_FAILED">SCAN_FAILED (Quét lỗi)</option>
            <option value="INFECTED">INFECTED (Mã độc)</option>
            <option value="DISPOSED">DISPOSED (Tiêu hủy)</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="record-table w-full text-left text-xs">
            <thead className="bg-slate-100/75 dark:bg-slate-800/60 uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Tên tệp</th>
                <th className="py-3 px-4">Định dạng</th>
                <th className="py-3 px-4">Kích thước</th>
                <th className="py-3 px-4">Kiểm tra An toàn (ClamAV)</th>
                <th className="py-3 px-4">Mục đích</th>
                <th className="py-3 px-4">Ngày tải lên</th>
                <th className="py-3 px-4 text-right">Tải về</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {listError ? <ListError error={listError} /> : isLoading ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-indigo-500" />
                      <span>Đang nạp danh sách tệp tài liệu...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredFiles.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <p className="text-sm font-semibold">Chưa có tệp tài liệu nào</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {canUpload ? 'Chọn “Tải lên tài liệu” để gửi tệp và quét mã độc.' : 'Tài liệu trong phạm vi được cấp sẽ xuất hiện tại đây.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredFiles.map((f) => (
                  <tr
                    key={f.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td data-label="Tên tệp" className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                      <span className="break-all sm:max-w-xs sm:truncate"><Link className="underline" to={'?id='+f.id}>{f.filename}</Link></span>
                    </td>
                    <td data-label="Định dạng" className="py-3.5 px-4 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      {f.mediaType || 'application/octet-stream'}
                    </td>
                    <td data-label="Kích thước" className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                      {(f.sizeBytes / 1024).toFixed(1)} KB
                    </td>
                    <td data-label="Kiểm tra An toàn (ClamAV)" className="py-3.5 px-4">{getScanBadge(f.state)}</td>
                    <td data-label="Mục đích" className="py-3.5 px-4">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-semibold text-slate-100">
                        {f.purpose}
                      </span>
                    </td>
                    <td data-label="Ngày tải lên" className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                      {f.createdAt ? new Date(f.createdAt).toLocaleDateString('vi-VN') : '--'}
                    </td>
                    <td data-label="Tải về" className="py-3.5 px-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!f.allowedActions.includes('DOWNLOAD_FULL') && !f.allowedActions.includes('DOWNLOAD_REDACTED')}
                        onClick={() => void fileApi.download(f.id, f.filename, f.allowedActions.includes('DOWNLOAD_FULL') ? 'FULL' : 'REDACTED').catch(error => showApiError(error))}
                        className="text-xs gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Tải tệp</span>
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

      {/* ─── Upload Modal (B1.3.0 Compliant) ────────────────────────────────── */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <UploadCloud className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">Tải lên Tài liệu / Bằng chứng</h3>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setIsUploadModalOpen(false)}>
                Đóng
              </Button>
            </div>

            <form onSubmit={handleStartUpload} className="space-y-4 text-xs">
              {/* File input */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Chọn tệp tin (PDF, JPEG, PNG tối đa 10MiB) <span className="text-rose-400">*</span>
                </label>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      uploadIntent.clear();
                      setSelectedFile(e.target.files[0]);
                    }
                  }}
                  className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-600 file:text-white hover:file:bg-indigo-500 bg-slate-950 border border-slate-700 rounded-xl p-2 cursor-pointer"
                />
              </div>

              {/* Purpose dropdown */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Mục đích tài liệu (Purpose) <span className="text-rose-400">*</span>
                </label>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value as typeof purpose)}
                  className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="REPRESENTATION_BASIS">Căn cứ đại diện (REPRESENTATION_BASIS)</option>
                  <option value="CORPORATE_ID">Đăng ký kinh doanh (CORPORATE_ID)</option>
                  <option value="SERVICE_APPLICATION">Đơn đăng ký dịch vụ (SERVICE_APPLICATION)</option>
                  <option value="SERVICE_TERMS">Điều khoản dịch vụ thỏa thuận (SERVICE_TERMS)</option>
                  <option value="IDENTITY_IMAGE">Ảnh CCCD/Hộ chiếu người đại diện (IDENTITY_IMAGE)</option>
                  <option value="SIGNING_COPY">Bản sao hợp đồng đã ký (SIGNING_COPY)</option>
                  <option value="NOTICE_EVIDENCE">Bằng chứng gửi/nhận thông báo (NOTICE_EVIDENCE)</option>
                  <option value="CONTROL_EVIDENCE">Bằng chứng kiểm soát dịch vụ (CONTROL_EVIDENCE)</option>
                </select>
              </div>

              {/* Target Kind */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Gắn vào đối tượng *
                  </label>
                  <select
                    value={targetKind}
                    onChange={(e) => { setTargetKind(e.target.value as typeof targetKind); setTargetId(''); }}
                    className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-200"
                  >
                    <option value="RELATIONSHIP">Quan hệ khách hàng (RELATIONSHIP)</option>
                    <option value="DOSSIER">Hồ sơ thu hộ (DOSSIER)</option>
                    <option value="CONTRACT">Hợp đồng (CONTRACT)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Đối tượng áp dụng
                  </label>
                  <select
                    value={targetId}
                    required
                    onChange={(e) => setTargetId(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-200"
                  >
                    <option value="">{targets.isFetching || directTarget.isFetching ? 'Đang tải…' : 'Chọn đối tượng'}</option>
                    {[...options.values()].map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id.slice(0, 8)}… (CN {item.branchId.slice(0, 8)}…)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {(targets.isError || (hasLinkedContract && targetKind === 'CONTRACT' && directTarget.isError)) && <p role="alert" className="text-xs text-rose-300">Không tải được đối tượng từ máy chủ.</p>}

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl text-[11px] text-slate-400 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Tệp tải lên sẽ được chuyển ngay vào chế độ cách ly và quét virus bởi <strong>ClamAV (Port 3310)</strong>. Chỉ các tệp đạt <strong>CLEAN</strong> mới được phép đính kèm hồ sơ và cấp quyền tải về.
                </span>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <Button type="button" variant="outline" size="sm" disabled={uploadMutation.isPending} onClick={closeUpload}>
                  Hủy bỏ
                </Button>
                <Button type="submit" size="sm" isLoading={uploadMutation.isPending} disabled={!target || !selectedFile}>
                  Bắt đầu tải lên
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
