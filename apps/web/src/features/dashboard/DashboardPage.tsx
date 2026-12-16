import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Building2, FileText, FolderOpen, ShieldAlert } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState, LoadError, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { useAuth } from '@/context/AuthContext';
import { archiveApi } from '@/lib/archiveApi';
import { dossierStatusLabels, formatSize } from '@/lib/format';
import { MonthBars } from '@/components/ui/MonthBars';
import type { MonthCount } from '@/types/archive';
import { DocumentTable } from '@/features/documents/DocumentTable';
import { DocumentViewer } from '@/features/documents/DocumentViewer';
import type { DossierStatus } from '@/types/archive';
import { TodoStrip } from './TodoStrip';

function Stat({ icon, label, value, hint, to, tone = 'indigo' }: {
  icon: React.ReactNode; label: string; value: number | undefined; hint?: string; to: string; tone?: 'indigo' | 'amber' | 'rose';
}) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400',
  };
  return (
    <Link to={to}>
      <Card hover className="p-5 h-full">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
            <p className="text-3xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">{value ?? '–'}</p>
            {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
          </div>
          <div className={`p-2.5 rounded-xl ${tones[tone]}`}>{icon}</div>
        </div>
      </Card>
    </Link>
  );
}

function Trend({ title, note, data, unit, highlightLast }: { title: string; note: string; data: MonthCount[]; unit: string; highlightLast?: boolean }) {
  const total = data.reduce((sum, d) => sum + d.count, 0);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-bold text-slate-900 dark:text-white">{title}</h2>
          <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{total.toLocaleString('vi-VN')} {unit}</span>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">{note}</p>
      </CardHeader>
      <div className="px-4 pb-4"><MonthBars data={data} unit={unit} label={`${title} theo tháng`} highlightLast={highlightLast} /></div>
    </Card>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [open, setOpen] = useState<string | null>(null);
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => archiveApi.dashboard() });
  const expiring = useQuery({ queryKey: ['documents', 'expiring'], queryFn: () => archiveApi.documents({ expiry: 'EXPIRING', sort: 'expiresOn', size: 8 }) });
  const recent = useQuery({ queryKey: ['documents', 'updated'], queryFn: () => archiveApi.documents({ sort: 'updatedAt', size: 8 }) });
  const opened = useQuery({ queryKey: ['documents', 'opened'], queryFn: archiveApi.recentDocuments });
  const s = summary.data;
  const totalDossiers = s ? Object.values(s.dossiers).reduce((a, b) => a + b, 0) : undefined;
  const maxType = Math.max(1, ...(s?.byType.map((t) => t.documents) ?? [1]));

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <PageHeader title={`Xin chào, ${user?.displayName ?? ''}`} description={user?.branchName ? `Số liệu của ${user.branchName}` : 'Số liệu toàn hệ thống'} />
      {summary.isError && <Card><LoadError error={summary.error} onRetry={() => void summary.refetch()} /></Card>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={<Building2 className="w-5 h-5" />} label="Khách hàng" value={s?.customers} to="/customers" />
        <Stat icon={<FolderOpen className="w-5 h-5" />} label="Hồ sơ" value={totalDossiers}
          hint={s ? `${s.dossiers.IN_PROGRESS} đang bổ sung · ${s.dossiers.COMPLETE} đã đủ` : undefined} to="/dossiers" />
        <Stat icon={<FileText className="w-5 h-5" />} label="Tài liệu" value={s?.documents} hint={s ? `${s.documentsThisMonth} mới trong tháng · ${formatSize(s.storedBytes)} đang lưu` : undefined} to="/search" />
        <Stat icon={<AlertTriangle className="w-5 h-5" />} label="Sắp hết hạn (30 ngày)" value={s?.expiringSoon}
          hint={s ? `${s.expired} tài liệu đã hết hạn` : undefined} to="/search?expiry=EXPIRING&sort=expiresOn" tone="amber" />
      </div>

      {s && <TodoStrip todo={s.todo} />}

      {s && s.pendingScan > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4" /> {s.pendingScan} tài liệu đang chờ quét virus.
        </div>
      )}

      {s && (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <Trend title="Tệp tải lên" note="Tài liệu mới và phiên bản mới, 12 tháng qua" data={s.uploadsByMonth} unit="tệp" highlightLast />
          <Trend title="Lượt xem và tải xuống" note="Theo nhật ký, 12 tháng qua" data={s.openedByMonth} unit="lượt" highlightLast />
          <Trend title="Giấy tờ sắp hết hạn" note="Theo ngày hết hạn, từ tháng này đến 11 tháng tới" data={s.expiringByMonth} unit="tài liệu" />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex items-center justify-between">
            <h2 className="font-bold text-slate-900 dark:text-white">Tài liệu sắp hết hạn</h2>
            <span className="flex items-center gap-4">
              <a href="/api/v1/documents/export.xlsx?expiry=EXPIRING&sort=expiresOn" download className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">Xuất Excel</a>
              <Link to="/search?expiry=EXPIRING&sort=expiresOn" className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">Xem tất cả</Link>
            </span>
          </CardHeader>
          {expiring.data?.items.length ? <DocumentTable items={expiring.data.items} onOpen={setOpen} />
            : <EmptyState title="Không có tài liệu sắp hết hạn" />}
        </Card>
        <Card>
          <CardHeader><h2 className="font-bold text-slate-900 dark:text-white">Hồ sơ theo trạng thái & tài liệu theo loại</h2></CardHeader>
          <div className="p-6 space-y-6">
            <div className="grid grid-cols-3 gap-3 text-center">
              {(['IN_PROGRESS', 'COMPLETE', 'ARCHIVED'] as DossierStatus[]).map((k) => (
                <Link key={k} to={`/dossiers?status=${k}`} className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{s?.dossiers[k] ?? '–'}</p>
                  <p className="text-xs text-slate-500">{dossierStatusLabels[k]}</p>
                </Link>
              ))}
            </div>
            <ul className="space-y-2.5">
              {s?.byType.map((t) => (
                <li key={t.typeCode}>
                  <Link to={`/search?typeCode=${t.typeCode}`} className="block group">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-700 dark:text-slate-300 group-hover:text-indigo-600">{t.typeName}</span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{t.documents}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(t.documents / maxType) * 100}%` }} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      {s && s.byBranch.length > 0 && (
        <Card>
          <CardHeader><h2 className="font-bold text-slate-900 dark:text-white">Theo chi nhánh</h2></CardHeader>
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Chi nhánh</th><th className={thClass}>Khách hàng</th><th className={thClass}>Hồ sơ</th><th className={thClass}>Tài liệu</th></tr></thead>
            <tbody>
              {s.byBranch.map((b) => (
                <tr key={b.branchId} className={rowClass}>
                  <td className={tdClass} data-label="Chi nhánh"><span className="font-semibold">{b.branchCode}</span> · {b.branchName}</td>
                  <td className={tdClass} data-label="Khách hàng">{b.customers}</td>
                  <td className={tdClass} data-label="Hồ sơ">{b.dossiers}</td>
                  <td className={tdClass} data-label="Tài liệu">{b.documents}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {opened.data && opened.data.length > 0 && (
        <Card>
          <CardHeader><h2 className="font-bold text-slate-900 dark:text-white">Tài liệu bạn mở gần đây</h2></CardHeader>
          <DocumentTable items={opened.data} onOpen={setOpen} />
        </Card>
      )}

      <Card>
        <CardHeader className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 dark:text-white">Tài liệu mới cập nhật</h2>
          <Link to="/search" className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">Tra cứu</Link>
        </CardHeader>
        {recent.data?.items.length ? <DocumentTable items={recent.data.items} onOpen={setOpen} />
          : <EmptyState title="Chưa có tài liệu" hint="Vào Hồ sơ để tải lên tài liệu đầu tiên." />}
      </Card>
      <DocumentViewer documentId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
