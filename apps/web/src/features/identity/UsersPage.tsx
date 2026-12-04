import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import {
  ActionForm,
  ActiveField,
  ReasonField,
  RemotePicker,
  TextField,
  value,
  useDirectoryWrite,
} from '../customers/DirectoryUI';
import type { Branch, Staff } from '../customers/directoryApi';
import { IdentityDirectory, roles } from './IdentityDirectory';

const permissions = { SENSITIVE_READ: 'Đọc dữ liệu nhạy cảm', EXPORT: 'Xuất dữ liệu' };

function UserEditor({ record, saved }: { record?: Staff; saved: (record: Staff) => void }) {
  const { user } = useAuth();
  const write = useDirectoryWrite(saved);
  const [branchIds, setBranchIds] = useState(record?.branchIds ?? []);
  const [branchToAdd, setBranchToAdd] = useState('');
  const [branchLabels, setBranchLabels] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  function addBranch() {
    if (!branchToAdd || branchIds.includes(branchToAdd) || branchIds.length >= 20) return;
    setBranchIds([...branchIds, branchToAdd]);
    setBranchToAdd('');
  }

  return (
    <ActionForm
      label={record ? 'Lưu thay đổi tài khoản' : 'Tạo tài khoản'}
      busy={write.isPending}
      error={write.error}
      onSubmit={(data) => {
        const selectedRoles = data.getAll('roles').map(String);
        if (!selectedRoles.length) {
          setError('Chọn ít nhất một vai trò.');
          return;
        }
        if (branchToAdd && !branchIds.includes(branchToAdd)) {
          setError('Bấm thêm chi nhánh đã chọn hoặc bỏ lựa chọn này trước khi lưu.');
          return;
        }
        setError('');
        const shared = {
          displayName: value(data, 'displayName'),
          roles: selectedRoles,
          branchIds,
          permissions: data.getAll('permissions').map(String),
          reason: value(data, 'reason'),
        };
        const body = record
          ? { ...shared, active: data.has('active') }
          : {
              ...shared,
              username: value(data, 'username'),
              temporaryPassword: String(data.get('temporaryPassword') ?? ''),
            };
        write.mutate({ collection: 'users', record, body });
      }}
    >
      {!record && (
        <>
          <TextField
            label="Tên đăng nhập"
            name="username"
            pattern="[a-z][a-z0-9._\-]{2,39}"
            minLength={3}
            maxLength={40}
          />
          <TextField
            label="Mật khẩu tạm thời"
            name="temporaryPassword"
            type="password"
            minLength={12}
            maxLength={128}
          />
        </>
      )}
      <TextField
        label="Tên hiển thị"
        name="displayName"
        defaultValue={record?.displayName}
        maxLength={120}
      />
      {record && <ActiveField active={record.active} />}
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Vai trò</legend>
        {Object.entries(roles).map(([code, name]) => (
          <label key={code} className="flex items-center gap-2">
            <input
              name="roles"
              type="checkbox"
              value={code}
              defaultChecked={record?.roles.includes(code)}
            />{' '}
            {name}
          </label>
        ))}
      </fieldset>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Quyền bổ sung</legend>
        {Object.entries(permissions).map(([code, name]) => (
          <label key={code} className="flex items-center gap-2">
            <input
              name="permissions"
              type="checkbox"
              value={code}
              defaultChecked={record?.permissions.includes(code)}
            />{' '}
            {name}
          </label>
        ))}
      </fieldset>
      <div className="space-y-2">
        <h3 className="font-semibold">Phạm vi chi nhánh</h3>
        {!branchIds.length && <p className="text-sm">Chưa gán chi nhánh.</p>}
        <ul className="space-y-2">
          {branchIds.map((id) => (
            <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="break-all">{branchLabels[id] ?? id}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={'Bỏ chi nhánh ' + (branchLabels[id] ?? id)}
                onClick={() => setBranchIds(branchIds.filter((candidate) => candidate !== id))}
              >
                Bỏ
              </Button>
            </li>
          ))}
        </ul>
        <RemotePicker<Branch>
          collection="branches"
          label="Chi nhánh bổ sung"
          id={branchToAdd}
          required={false}
          filters={{ active: 'true' }}
          caption={(branch) => branch.code + ' · ' + branch.name}
          selectedCaption={branchLabels[branchToAdd]}
          eligible={(branch) => !branchIds.includes(branch.id)}
          changed={(id, title) => {
            setBranchToAdd(id);
            if (id && title) setBranchLabels({ ...branchLabels, [id]: title });
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!branchToAdd || branchIds.length >= 20}
          onClick={addBranch}
        >
          Thêm chi nhánh đã chọn
        </Button>
        {branchIds.length >= 20 && <p>Đã đạt giới hạn 20 chi nhánh cho tài khoản.</p>}
      </div>
      <ReasonField />
      {record && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {record.id === user?.id ? 'Bạn đang sửa tài khoản của mình. ' : ''}Các phiên đăng nhập của tài
          khoản này sẽ hết hiệu lực khi lưu.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </ActionForm>
  );
}

export function UsersPage() {
  return (
    <IdentityDirectory<Staff>
      collection="users"
      label="Tài khoản người dùng"
      headers={['Tên hiển thị', 'Tên đăng nhập', 'Vai trò', 'Tình trạng']}
      row={(record) => [
        record.displayName,
        record.username,
        record.roles.map((role) => roles[role as keyof typeof roles] ?? role).join(', '),
        record.active ? 'Đang hoạt động' : 'Đã ngừng',
      ]}
      describe={(record) => (
        <>
          <h2 className="text-lg font-semibold">
            {record.displayName} · {record.username}
          </h2>
          <p className="break-all">
            Mã người dùng {record.id} · Phiên bản {record.version}
          </p>
        </>
      )}
      editor={(record, saved, key) => <UserEditor key={key} record={record} saved={saved} />}
    />
  );
}
