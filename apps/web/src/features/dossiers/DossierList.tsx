import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { dossierStatusLabels, dossierStatusVariant, formatDateTime } from '@/lib/format';
import type { Dossier } from '@/types/archive';
import { ChecklistBar } from './ChecklistCard';

export function DossierList({ items, showCustomer = true }: { items: Dossier[]; showCustomer?: boolean }) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead><tr>
          <th className={thClass}>Mã hồ sơ</th>
          <th className={thClass}>Tên hồ sơ</th>
          {showCustomer && <th className={thClass}>Khách hàng</th>}
          <th className={thClass}>Trạng thái</th>
          <th className={thClass}>Tài liệu</th>
          <th className={thClass}>Cập nhật</th>
        </tr></thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id} className={`${rowClass} cursor-pointer`} onClick={() => navigate(`/dossiers/${d.id}`)}>
              <td className={`${tdClass} font-mono text-xs`} data-label="Mã hồ sơ">{d.code}</td>
              <td className={tdClass} data-label="Tên hồ sơ">
                <span className="font-semibold text-slate-900 dark:text-white">{d.title}</span>
                {d.typeName && <p className="text-xs text-slate-500">{d.typeName}</p>}
              </td>
              {showCustomer && (
                <td className={tdClass} data-label="Khách hàng">{d.customerName}<p className="text-xs text-slate-500">MST {d.customerTaxCode} · {d.branchCode}</p></td>
              )}
              <td className={tdClass} data-label="Trạng thái"><Badge variant={dossierStatusVariant[d.status]}>{dossierStatusLabels[d.status]}</Badge></td>
              <td className={tdClass} data-label="Tài liệu">
                {d.documentCount}
                {d.requiredTotal > 0 && <ChecklistBar met={d.requiredMet} total={d.requiredTotal} compact />}
              </td>
              <td className={tdClass} data-label="Cập nhật">{formatDateTime(d.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
