import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { ReloadRecord } from '../customers/CustomerForms';
import {
  ActivityFilter,
  DirectoryList,
  RecordActions,
  RecordStatus,
  field,
  panel,
  useDirectoryRecord,
} from '../customers/DirectoryUI';
import type { DirectoryRecord } from '../customers/directoryApi';

export const roles = {
  BANK_ADMIN: 'Quản trị ngân hàng',
  MAKER: 'Người lập hồ sơ',
  CHECKER: 'Kiểm soát viên',
  MANAGER: 'Người phê duyệt cấp quản lý',
  POLICY_AUTHOR: 'Người soạn chính sách',
  POLICY_REVIEWER: 'Người duyệt chính sách',
  DATA_OFFICER: 'Cán bộ quản trị dữ liệu',
  AUDITOR: 'Kiểm toán viên',
};

export function IdentityDirectory<T extends DirectoryRecord>({
  collection,
  label,
  headers,
  row,
  describe,
  editor,
}: {
  collection: 'users' | 'branches';
  label: string;
  headers: string[];
  row: (item: T) => ReactNode[];
  describe: (item: T) => ReactNode;
  editor: (item: T | undefined, saved: (result: T) => void, key: string) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const [active, setActive] = useState('');
  const [role, setRole] = useState('');
  const [editRevision, setEditRevision] = useState(0);
  const { user } = useAuth();
  const isAdmin = user?.roles.includes('BANK_ADMIN');
  const id = params.get('id');
  const detail = useDirectoryRecord<T>(collection, isAdmin && id !== 'new' ? id : null);
  const filters: Record<string, string> = {
    ...(role && { role }),
    ...(active && { active }),
  };

  function open(recordId: string) {
    if (recordId === id) setEditRevision((revision) => revision + 1);
    else setParams({ id: recordId });
  }

  if (!isAdmin) return <p role="alert">Chỉ quản trị ngân hàng có quyền vào danh mục này.</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">{label}</h1>
      <div className={panel}>
        <div className="grid gap-3 sm:grid-cols-2">
          <ActivityFilter onChange={setActive} />
          {collection === 'users' && (
            <label className="block text-sm">
              Vai trò
              <select
                value={role}
                className={field}
                onChange={(event) => setRole(event.currentTarget.value)}
              >
                <option value="">Tất cả</option>
                {Object.entries(roles).map(([code, title]) => (
                  <option key={code} value={code}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <Button type="button" size="sm" onClick={() => open('new')}>
          Thêm mới
        </Button>
      </div>
      <DirectoryList<T>
        key={JSON.stringify(filters)}
        collection={collection}
        selected={id}
        labels={headers}
        row={row}
        onSelect={open}
        filters={filters}
      />
      {id && (
        <section className={panel}>
          {id === 'new' ? (
            <>
              <h2 className="text-lg font-semibold">Thêm mới</h2>
              {editor(undefined, (item) => open(item.id), 'new:' + editRevision)}
            </>
          ) : detail.data ? (
            <>
              {describe(detail.data)}
              <ReloadRecord
                reload={() => {
                  setEditRevision((revision) => revision + 1);
                  void detail.refetch();
                }}
              />
              <RecordActions record={detail.data} />
              {detail.data.allowedActions.includes('UPDATE') &&
                editor(
                  detail.data,
                  (item) => open(item.id),
                  detail.data.id + ':' + detail.data.version + ':' + editRevision
                )}
            </>
          ) : (
            <RecordStatus id={id} loading={detail.isPending} error={detail.error} />
          )}
        </section>
      )}
    </div>
  );
}
