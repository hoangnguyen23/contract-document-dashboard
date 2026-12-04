import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Contact } from '@/types/business';
import { formatApiError } from '@/lib/apiUtils';
import { Button } from '@/components/ui/Button';
import {
  ActionForm,
  ActiveField,
  ReasonField,
  RemotePicker,
  TextField,
  field,
  linkClass,
  value,
  useDirectoryWrite,
} from './DirectoryUI';
import type { Branch, ContactRequest, Party, Relationship, Staff } from './directoryApi';

export const contactPurpose = {
  SERVICE_CONTACT: 'Đầu mối dịch vụ',
  NOTICE_RECIPIENT: 'Đầu mối nhận thông báo',
};

function ContactFields({ contact }: { contact?: Contact }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField label="Họ tên" name="personName" defaultValue={contact?.personName} maxLength={120} />
      <TextField label="Chức vụ" name="roleLabel" defaultValue={contact?.roleLabel} maxLength={100} />
      <TextField
        label="Email"
        name="email"
        defaultValue={contact?.email}
        maxLength={254}
        type="email"
      />
      <TextField
        label="Điện thoại"
        name="phone"
        defaultValue={contact?.phone}
        pattern="[+]?[0-9]{8,15}"
      />
      <label className="block text-sm">
        Mục đích liên hệ
        <select className={field} name="purpose" defaultValue={contact?.purpose}>
          {Object.entries(contactPurpose).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function contactData(values: FormData): Contact {
  return {
    personName: value(values, 'personName'),
    roleLabel: value(values, 'roleLabel'),
    email: value(values, 'email'),
    phone: value(values, 'phone'),
    purpose: value(values, 'purpose') as Contact['purpose'],
  };
}

export function ContactSummary({ contact }: { contact: Contact }) {
  const pairs = [
    ['Họ tên', contact.personName],
    ['Chức vụ', contact.roleLabel],
    ['Email', contact.email],
    ['Điện thoại', contact.phone],
    ['Mục đích', contactPurpose[contact.purpose]],
  ];
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      {pairs.map(([label, entry]) => (
        <div key={label}>
          <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="break-words">{entry}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PartyEditor({ record, saved }: { record?: Party; saved: (record: Party) => void }) {
  const write = useDirectoryWrite(saved);
  const [taxId, setTaxId] = useState('');
  const duplicate = write.error && formatApiError(write.error).code === 'DUPLICATE_PARTY';
  return (
    <>
      <ActionForm
        label={record ? 'Lưu tên pháp nhân' : 'Tạo pháp nhân'}
        busy={write.isPending}
        error={write.error}
        onSubmit={(data) => {
          const taxId = value(data, 'taxId');
          const name = value(data, 'name');
          setTaxId(taxId);
          write.mutate({
            collection: 'parties',
            record,
            body: record ? { name, reason: value(data, 'reason') } : { name, taxId },
          });
        }}
      >
        {!record && (
          <TextField label="Mã số thuế" name="taxId" pattern="[0-9]{10}|[0-9]{13}" maxLength={13} />
        )}
        <TextField
          label="Tên đăng ký của pháp nhân"
          name="name"
          defaultValue={record?.name}
          maxLength={200}
        />
        {record && <ReasonField />}
      </ActionForm>
      {duplicate && (
        <Link
          className={linkClass}
          to={'/customers?section=parties&taxId=' + encodeURIComponent(taxId)}
        >
          Tra pháp nhân đã có với mã {taxId}
        </Link>
      )}
    </>
  );
}

export function RelationshipEditor({
  record,
  party,
  saved,
}: {
  record?: Relationship;
  party?: Party;
  saved: (record: Relationship) => void;
}) {
  const write = useDirectoryWrite(saved);
  const [partyId, setPartyId] = useState(record?.partyId ?? party?.id ?? '');
  const [partyCaption, setPartyCaption] = useState(party?.name);
  const [branch, setBranch] = useState(record?.branchId ?? '');
  const [branchCaption, setBranchCaption] = useState<string>();
  const [maker, setMaker] = useState(record?.assignedMakerId ?? '');
  const [makerCaption, setMakerCaption] = useState<string>();
  const duplicate = write.error && formatApiError(write.error).code === 'DUPLICATE_RELATIONSHIP';
  return (
    <>
      <ActionForm
        label={record ? 'Cập nhật phân công' : 'Tạo quan hệ chi nhánh'}
        busy={write.isPending}
        error={write.error}
        onSubmit={(data) => {
          if (!branch || !partyId || !maker) return;
          const body = record
            ? { assignedMakerId: maker, active: data.has('active'), reason: value(data, 'reason') }
            : {
                assignedMakerId: maker,
                partyId,
                branchId: branch,
                confirmedContact: contactData(data),
              };
          write.mutate({ collection: 'relationships', record, body });
        }}
      >
        {!record && (
          <>
            {party ? (
              <p>
                Pháp nhân {party.name} · {party.taxId}
              </p>
            ) : (
              <RemotePicker<Party>
                collection="parties"
                label="Pháp nhân"
                caption={(p) => p.name + ' · ' + p.taxId}
                id={partyId}
                selectedCaption={partyCaption}
                changed={(id, label) => {
                  setPartyId(id);
                  setPartyCaption(label);
                }}
              />
            )}
            <RemotePicker<Branch>
              collection="branches"
              label="Chi nhánh"
              filters={{ active: 'true' }}
              caption={(b) => b.code + ' · ' + b.name}
              id={branch}
              selectedCaption={branchCaption}
              changed={(id, label) => {
                setBranch(id);
                setBranchCaption(label);
                setMaker('');
                setMakerCaption(undefined);
              }}
            />
          </>
        )}
        {branch && (
          <RemotePicker<Staff>
            key={branch}
            collection="users"
            label="Người lập được phân công"
            filters={{ role: 'MAKER', active: 'true' }}
            eligible={(user) => user.branchIds.includes(branch)}
            caption={(user) => user.displayName + ' · ' + user.username}
            id={maker}
            selectedCaption={makerCaption}
            changed={(id, label) => {
              setMaker(id);
              setMakerCaption(label);
            }}
          />
        )}
        {record ? (
          <>
            <ActiveField active={record.active} />
            <ReasonField />
          </>
        ) : (
          <>
            <h3 className="font-semibold">Liên hệ xác nhận ban đầu</h3>
            <ContactFields />
          </>
        )}
      </ActionForm>
      {duplicate && (
        <Link
          className={linkClass}
          to={'/customers?section=relationships&partyId=' + encodeURIComponent(partyId)}
        >
          Mở các quan hệ hiện có của pháp nhân
        </Link>
      )}
    </>
  );
}

export function ContactProposal({
  relationship,
  saved,
}: {
  relationship: Relationship;
  saved: (record: ContactRequest) => void;
}) {
  const write = useDirectoryWrite(saved);
  return (
    <ActionForm
      label="Gửi đề nghị cập nhật liên hệ"
      busy={write.isPending}
      error={write.error}
      onSubmit={(data) => {
        write.mutate({
          collection: 'contact-requests',
          body: {
            relationshipId: relationship.id,
            expectedRelationshipVersion: relationship.version,
            requestedContact: contactData(data),
            reason: value(data, 'reason'),
          },
        });
      }}
    >
      <ContactFields contact={relationship.confirmedContact} />
      <ReasonField />
    </ActionForm>
  );
}

export function ContactDecision({
  record,
  relationship,
  saved,
}: {
  record: ContactRequest;
  relationship?: Relationship;
  saved: (record: ContactRequest) => void;
}) {
  const write = useDirectoryWrite(saved);
  const approve =
    record.allowedActions.includes('APPROVE') &&
    relationship?.version === record.expectedRelationshipVersion &&
    relationship.active;
  const reject = record.allowedActions.includes('REJECT');
  const [action, setAction] = useState('');
  if (!approve && !reject) return null;
  return (
    <ActionForm
      label="Xác nhận quyết định"
      busy={write.isPending}
      error={write.error}
      onSubmit={(data) => {
        if (action === 'APPROVE' && approve) {
          write.mutate({
            collection: 'contact-requests',
            record,
            command: true,
            body: {
              action,
              reason: value(data, 'reason'),
              expectedRelationshipVersion: record.expectedRelationshipVersion,
            },
          });
        }
        if (action === 'REJECT' && reject) {
          write.mutate({
            collection: 'contact-requests',
            record,
            command: true,
            body: { action, reason: value(data, 'reason') },
          });
        }
      }}
    >
      <label className="block text-sm">
        Quyết định
        <select
          className={field}
          value={action}
          onChange={(event) => setAction(event.currentTarget.value)}
          required
        >
          <option value="">Chọn quyết định</option>
          {approve && <option value="APPROVE">Phê duyệt và áp dụng liên hệ đề xuất</option>}
          {reject && <option value="REJECT">Từ chối đề nghị</option>}
        </select>
      </label>
      <ReasonField />
    </ActionForm>
  );
}

export function ReloadRecord({ reload }: { reload: () => void }) {
  return (
    <Button size="sm" variant="outline" type="button" onClick={reload}>
      Tải lại bản ghi
    </Button>
  );
}
