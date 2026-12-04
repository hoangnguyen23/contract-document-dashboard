import {
  ActionForm,
  ActiveField,
  ReasonField,
  TextField,
  value,
  useDirectoryWrite,
} from '../customers/DirectoryUI';
import type { Branch } from '../customers/directoryApi';
import { IdentityDirectory } from './IdentityDirectory';

function BranchEditor({ record, saved }: { record?: Branch; saved: (record: Branch) => void }) {
  const write = useDirectoryWrite(saved);
  return (
    <ActionForm
      label={record ? 'Cập nhật chi nhánh' : 'Tạo chi nhánh'}
      busy={write.isPending}
      error={write.error}
      onSubmit={(data) => {
        const name = value(data, 'name');
        const body = record
          ? { name, active: data.has('active'), reason: value(data, 'reason') }
          : { code: value(data, 'code'), name };
        write.mutate({ collection: 'branches', record, body });
      }}
    >
      {!record && (
        <TextField label="Mã chi nhánh dạng B01" name="code" pattern="B[0-9]{2}" maxLength={3} />
      )}
      <TextField label="Tên chi nhánh" name="name" maxLength={120} defaultValue={record?.name} />
      {record && (
        <>
          <ActiveField active={record.active} />
          <ReasonField />
        </>
      )}
    </ActionForm>
  );
}

export function BranchesPage() {
  return (
    <IdentityDirectory<Branch>
      collection="branches"
      label="Chi nhánh"
      headers={['Tên chi nhánh', 'Mã', 'Tình trạng']}
      row={(record) => [record.name, record.code, record.active ? 'Đang hoạt động' : 'Đã ngừng']}
      describe={(record) => (
        <>
          <h2 className="text-lg font-semibold">
            {record.code} · {record.name}
          </h2>
          <p className="break-all">
            Mã chi nhánh {record.id} · Phiên bản {record.version}
          </p>
        </>
      )}
      editor={(record, saved, key) => <BranchEditor key={key} record={record} saved={saved} />}
    />
  );
}
