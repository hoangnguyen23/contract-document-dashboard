import React from 'react';
import { Link } from 'react-router-dom';
import { WorkInbox } from '@/features/work-inbox/WorkInbox';
import { useDashboardMetrics } from '@/features/work-inbox/useDashboardMetrics';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileCheck,
  RefreshCw,
  BellRing,
  Layers,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';

const labels: Record<string,string> = {
  DRAFT:'Bản nháp', IN_REVIEW:'Đang duyệt', RETURNED:'Chờ bổ sung', APPROVED:'Đã duyệt',
  COMPLETED:'Hoàn tất', REJECTED:'Từ chối', CANCELLED:'Đã hủy',
};

export const DashboardPage: React.FC = () => {

  const {
    data,
    isLoading,
    isError,
    refetch,
    isFetching,
    canReadMetrics,
    scope,
  } = useDashboardMetrics();
  const metrics = isError ? undefined : data;

  return (
    <div className="space-y-8 lg:space-y-4 2xl:space-y-6 max-w-7xl mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Điều hành chi nhánh</h1>
          {metrics && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {metrics.branchIds.length} chi nhánh trong phạm vi · Cập nhật lúc {new Date(metrics.asOf).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
          </p>}
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching || !canReadMetrics}>
          <RefreshCw className={isFetching ? 'size-4 animate-spin' : 'size-4'} /> Làm mới
        </Button>
      </header>

      {isError && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Không thể nạp một phần dữ liệu thống kê hoặc vai trò hiện tại chưa có quyền xem báo cáo chi nhánh.</span>
          </div>
          <Button variant="ghost" size="sm" onClick={() => refetch()} className="text-xs">
            Thử lại
          </Button>
        </div>
      )}

      {canReadMetrics && <WorkInbox key={scope} scope={scope} serverTime={metrics?.asOf} />}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 md:gap-5">
        <Card hover>
          <CardContent className="p-3 sm:p-6 lg:p-4 2xl:p-6">
            <div className="flex gap-1 items-start justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Hợp đồng hiệu lực</span>
              <div className="hidden sm:block p-2.5 rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-4 lg:mt-2 2xl:mt-4 flex flex-wrap items-baseline gap-x-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
                {isLoading ? '…' : (metrics?.activeAgreements ?? '—')}
              </span>
              <span className="text-xs text-emerald-500 font-semibold">Đang hoạt động</span>
            </div>
          </CardContent>
        </Card>

        <Card hover>
          <CardContent className="p-3 sm:p-6 lg:p-4 2xl:p-6">
            <div className="flex gap-1 items-start justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Sắp hết hạn (30 ngày)</span>
              <div className="hidden sm:block p-2.5 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
                <Clock className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-4 lg:mt-2 2xl:mt-4 flex flex-wrap items-baseline gap-x-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
                {isLoading ? '…' : (metrics?.expiring30 ?? '—')}
              </span>
              <span className="text-xs text-amber-500 font-semibold">Cần chú ý gia hạn</span>
            </div>
          </CardContent>
        </Card>

        <Card hover>
          <CardContent className="p-3 sm:p-6 lg:p-4 2xl:p-6">
            <div className="flex gap-1 items-start justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Thẩm định quá hạn</span>
              <div className="hidden sm:block p-2.5 rounded-xl bg-rose-500/10 text-rose-500 border border-rose-500/20">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-4 lg:mt-2 2xl:mt-4 flex flex-wrap items-baseline gap-x-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
                {isLoading ? '…' : (metrics?.reviewOverdue ?? '—')}
              </span>
              <span className="text-xs text-rose-500 font-semibold">Vòng duyệt tồn đọng</span>
            </div>
          </CardContent>
        </Card>

        <Card hover>
          <CardContent className="p-3 sm:p-6 lg:p-4 2xl:p-6">
            <div className="flex gap-1 items-start justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Nghĩa vụ quá hạn</span>
              <div className="hidden sm:block p-2.5 rounded-xl bg-indigo-500/10 text-indigo-500 border border-indigo-500/20">
                <FileCheck className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-4 lg:mt-2 2xl:mt-4 flex flex-wrap items-baseline gap-x-2">
              <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
                {isLoading ? '…' : (metrics?.overdueObligations ?? '—')}
              </span>
              <span className="text-xs text-indigo-500 font-semibold">Cần đôn đốc</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Breakdown by Dossier State & Operations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-indigo-500" />
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Hồ sơ theo trạng thái
              </h3>
            </div>
            <span className="text-xs text-slate-400">Thời điểm: {metrics?.asOf ? new Date(metrics.asOf).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'}) : '--'}</span>
          </CardHeader>
          <CardContent className="p-3 sm:p-6 lg:p-4 2xl:p-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 lg:gap-2 2xl:gap-4">
              {metrics?.dossiersByState?.map((st) => (
                <Link key={st.state} to={'/dossiers?state=' + encodeURIComponent(st.state)}
                  className="p-4 lg:px-3 lg:py-2 2xl:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                    {labels[st.state] ?? st.state}
                  </span>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white">{st.count}</p>
                </Link>
              )) || (
                <div className="col-span-4 text-center py-6 text-xs text-slate-400">
                  {isLoading ? 'Đang nạp phân bổ hồ sơ...' : 'Chưa có dữ liệu hồ sơ'}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Operational Indicators */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-indigo-500" />
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Cảnh báo vận hành</h3>
            </div>
          </CardHeader>
          <CardContent className="p-6 lg:p-4 2xl:p-6 space-y-3.5">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              <span className="text-xs text-slate-600 dark:text-slate-300">Sự cố vi phạm lịch sử:</span>
              <Badge variant={metrics?.historicalBreaches ? 'rose' : 'slate'}>
                {metrics?.historicalBreaches ?? '—'}
              </Badge>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              <span className="text-xs text-slate-600 dark:text-slate-300">Thông báo gửi thất bại:</span>
              <Badge variant={metrics?.noticeFailures ? 'rose' : 'slate'}>
                {metrics?.noticeFailures ?? '—'}
              </Badge>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              <span className="text-xs text-slate-600 dark:text-slate-300">Yêu cầu kiểm soát đang chờ:</span>
              <Badge variant={metrics?.pendingServiceControls ? 'amber' : 'slate'}>
                {metrics?.pendingServiceControls ?? '—'}
              </Badge>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              <span className="text-xs text-slate-600 dark:text-slate-300">Nghĩa vụ thanh lý tồn đọng:</span>
              <Badge variant={metrics?.unresolvedCloseout ? 'amber' : 'slate'}>
                {metrics?.unresolvedCloseout ?? '—'}
              </Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
