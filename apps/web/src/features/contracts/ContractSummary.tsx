import { stateText } from '../changes/contractOperations';
import { Link } from 'react-router-dom';
import type { Contract } from '@/types/business';

export function ContractSummary({ contract }: { contract: Contract }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="break-all">
        <Link className="text-indigo-600 underline dark:text-indigo-300" to={'/contracts?id=' + contract.id}>Hợp đồng {contract.id}</Link>
      </p>
      <p>
        Pháp lý {stateText[contract.state] ?? contract.state} · Dịch vụ{' '}
        {stateText[contract.serviceState] ?? contract.serviceState} · Phiên bản lịch{' '}
        {contract.scheduleVersion}
      </p>
      {contract.currentVersion && (
        <p className="break-all">
          Đang áp dụng {contract.currentVersion.id} từ {contract.currentVersion.effectiveFrom} ·{' '}
          {contract.currentVersion.terms.feeVnd} VND
        </p>
      )}
      {contract.scheduledChangeId && (
        <Link className="text-indigo-600 underline dark:text-indigo-300" to={'/changes?id=' + contract.scheduledChangeId}>
          Mở thay đổi đang chiếm lịch
        </Link>
      )}
    </div>
  );
}
