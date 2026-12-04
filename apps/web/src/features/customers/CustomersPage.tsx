import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import {
  ActivityFilter,
  DirectoryList,
  RecordActions,
  RecordStatus,
  RemotePicker,
  TextField,
  field,
  panel,
  linkClass,
  useDirectoryRecord,
  value,
} from './DirectoryUI';
import {
  ContactDecision,
  ContactProposal,
  ContactSummary,
  PartyEditor,
  RelationshipEditor,
  ReloadRecord,
} from './CustomerForms';
import type { Branch, ContactRequest, Party, Relationship, Staff } from './directoryApi';

const statuses = { PENDING: 'Chờ quyết định', APPROVED: 'Đã phê duyệt', REJECTED: 'Đã từ chối' };
const sections = {
  relationships: 'Quan hệ chi nhánh',
  parties: 'Danh bạ pháp nhân',
  'contact-requests': 'Đề nghị đổi liên hệ',
};
type Section = keyof typeof sections;

function activeFilters(active: string): Record<string, string> {
  return active ? { active } : {};
}

function Parties({
  id,
  presetTax,
  create,
  selected,
}: {
  id: string | null;
  presetTax: string;
  create: () => void;
  selected: (id: string) => void;
}) {
  const [filters, setFilters] = useState<Record<string, string>>(presetTax ? { taxId: presetTax } : {});
  const party = useDirectoryRecord<Party>('parties', id === 'new' ? null : id);
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const taxId = value(form, 'taxId');
    const name = value(form, 'name');
    setFilters({ ...(taxId && { taxId }), ...(name && { name }) });
  }
  return (
    <>
      <form className={panel} onSubmit={search}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Mã số thuế đầy đủ"
            name="taxId"
            pattern="[0-9]{10}|[0-9]{13}"
            maxLength={13}
            defaultValue={presetTax}
            required={false}
          />
          <TextField label="Tên pháp nhân" name="name" maxLength={200} required={false} />
        </div>
        <div className="flex gap-2">
          <Button type="submit">Tra cứu</Button>
          <Button type="button" variant="outline" onClick={create}>
            Thêm pháp nhân
          </Button>
        </div>
      </form>
      <DirectoryList<Party>
        key={JSON.stringify(filters)}
        collection="parties"
        filters={filters}
        labels={['Tên pháp nhân', 'Mã số thuế']}
        selected={id}
        onSelect={selected}
        row={(record) => [record.name, record.taxId]}
      />
      {id === 'new' ? (
        <section className={panel}>
          <h2 className="text-lg font-semibold">Thêm pháp nhân</h2>
          <PartyEditor saved={(item) => selected(item.id)} />
        </section>
      ) : (
        id && (
          <section className={panel}>
            {party.data ? (
              <>
                <h2 className="text-lg font-semibold">{party.data.name}</h2>
                <p>
                  Mã số thuế {party.data.taxId} · Phiên bản {party.data.version}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link
                    className={linkClass}
                    to={'/customers?section=relationships&partyId=' + party.data.id}
                  >
                    Xem quan hệ chi nhánh
                  </Link>
                  <Link
                    className={linkClass}
                    to={'/customers?section=relationships&id=new&partyId=' + party.data.id}
                  >
                    Mở quan hệ mới
                  </Link>
                  <ReloadRecord reload={() => void party.refetch()} />
                </div>
                <RecordActions record={party.data} />
                {party.data.allowedActions.includes('UPDATE') && (
                  <PartyEditor
                    key={party.data.id + ':' + party.data.version}
                    record={party.data}
                    saved={(item) => selected(item.id)}
                  />
                )}
              </>
            ) : (
              <RecordStatus id={id} loading={party.isPending} error={party.error} />
            )}
          </section>
        )
      )}
    </>
  );
}

function Relationships({
  id,
  partyId,
  admin,
  business,
  maker,
  userId,
  branchIds,
  create,
  selected,
}: {
  id: string | null;
  partyId: string;
  admin: boolean;
  business: boolean;
  maker: boolean;
  userId: string;
  branchIds: string[];
  create: () => void;
  selected: (id: string) => void;
}) {
  const [active, setActive] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [branchCaption, setBranchCaption] = useState<string>();
  const [showProposal, setShowProposal] = useState(false);
  const navigate = useNavigate();
  const relationship = useDirectoryRecord<Relationship>('relationships', id === 'new' ? null : id);
  const record = relationship.data;
  const linkedParty = useDirectoryRecord<Party>(
    'parties',
    record?.partyId ?? (admin ? partyId || null : null)
  );
  const branch = useDirectoryRecord<Branch>('branches', admin ? (record?.branchId ?? null) : null);
  const assignment = useDirectoryRecord<Staff>(
    'users',
    admin ? (record?.assignedMakerId ?? null) : null
  );
  const filters: Record<string, string> = {
    ...activeFilters(active),
    ...(partyId && { partyId }),
    ...(branchFilter && { branchId: branchFilter }),
  };
  function openRecord(recordId: string) {
    setShowProposal(false);
    selected(recordId);
  }
  return (
    <>
      <section className={panel}>
        {partyId && <p>Pháp nhân {linkedParty.data?.name ?? partyId}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <ActivityFilter onChange={setActive} />
          {admin ? (
            <RemotePicker<Branch>
              label="Chi nhánh"
              collection="branches"
              required={false}
              emptyLabel="Tất cả chi nhánh"
              caption={(item) => item.code + ' · ' + item.name}
              id={branchFilter}
              selectedCaption={branchCaption}
              changed={(next, caption) => {
                setBranchFilter(next);
                setBranchCaption(caption);
              }}
            />
          ) : (
            <label className="block text-sm">
              Chi nhánh
              <select
                className={field}
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.currentTarget.value)}
              >
                <option value="">Tất cả trong phạm vi</option>
                {branchIds.map((branchId) => (
                  <option key={branchId} value={branchId}>
                    {branchId}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {admin && (
          <Button type="button" variant="outline" onClick={create}>
            Mở quan hệ chi nhánh
          </Button>
        )}
      </section>
      <DirectoryList<Relationship>
        key={JSON.stringify(filters)}
        collection="relationships"
        filters={filters}
        labels={['Đầu mối liên hệ', 'Tình trạng', 'Chi nhánh', 'Phiên bản liên hệ']}
        selected={id}
        onSelect={openRecord}
        row={(item) => [
          item.confirmedContact.personName,
          item.active ? 'Đang hoạt động' : 'Đã ngừng',
          item.branchId,
          item.contactVersion,
        ]}
      />
      {admin && id === 'new' && (
        <section className={panel}>
          <h2 className="text-lg font-semibold">Mở quan hệ chi nhánh</h2>
          {partyId && !linkedParty.data ? (
            <RecordStatus id={partyId} loading={linkedParty.isPending} error={linkedParty.error} />
          ) : (
            <RelationshipEditor
              key={partyId}
              party={linkedParty.data}
              saved={(result) => openRecord(result.id)}
            />
          )}
        </section>
      )}
      {id && id !== 'new' && (
        <section className={panel}>
          {record ? (
            <>
              <h2 className="text-lg font-semibold">{linkedParty.data?.name ?? 'Quan hệ chi nhánh'}</h2>
              <dl className="grid gap-2 break-all text-sm md:grid-cols-2">
                <div>
                  <dt>Mã quan hệ</dt>
                  <dd>{record.id}</dd>
                </div>
                <div>
                  <dt>Pháp nhân</dt>
                  <dd>{linkedParty.data?.taxId ?? record.partyId}</dd>
                </div>
                <div>
                  <dt>Chi nhánh</dt>
                  <dd>{branch.data ? branch.data.code + ' · ' + branch.data.name : record.branchId}</dd>
                </div>
                <div>
                  <dt>Người lập</dt>
                  <dd>{assignment.data?.displayName ?? record.assignedMakerId}</dd>
                </div>
              </dl>
              <h3 className="font-semibold">Liên hệ hiện tại · Phiên bản {record.contactVersion}</h3>
              <ContactSummary contact={record.confirmedContact} />
              <div className="flex flex-wrap items-center gap-3">
                {business && (
                  <>
                    <Link className={linkClass} to={'/dossiers?relationshipId=' + record.id}>
                      Hồ sơ của quan hệ
                    </Link>
                    <Link className={linkClass} to={'/contracts?relationshipId=' + record.id}>
                      Hợp đồng của quan hệ
                    </Link>
                    <Link
                      className={linkClass}
                      to={'/customers?section=contact-requests&relationshipId=' + record.id}
                    >
                      Đề nghị cập nhật liên hệ
                    </Link>
                  </>
                )}
                <ReloadRecord
                  reload={() => {
                    setShowProposal(false);
                    void relationship.refetch();
                  }}
                />
              </div>
              <RecordActions record={record} />
              {record.active && maker && record.assignedMakerId === userId && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowProposal((open) => !open)}
                  >
                    {showProposal ? 'Đóng biểu mẫu đề nghị' : 'Đề nghị đổi liên hệ'}
                  </Button>
                  {showProposal && (
                    <ContactProposal
                      key={record.id + ':' + record.version}
                      relationship={record}
                      saved={(result) => {
                        setShowProposal(false);
                        navigate(
                          '/customers?section=contact-requests&id=' +
                            result.id +
                            '&relationshipId=' +
                            record.id
                        );
                      }}
                    />
                  )}
                </>
              )}
              {record.allowedActions.includes('UPDATE') && (
                <details>
                  <summary className="cursor-pointer font-semibold">
                    Chỉnh phân công và trạng thái
                  </summary>
                  <div className="mt-3">
                    <RelationshipEditor
                      key={record.id + ':' + record.version}
                      record={record}
                      saved={(item) => openRecord(item.id)}
                    />
                  </div>
                </details>
              )}
            </>
          ) : (
            <RecordStatus id={id} loading={relationship.isPending} error={relationship.error} />
          )}
        </section>
      )}
    </>
  );
}

function ContactRequests({
  id,
  relationshipId,
  branchIds,
  selected,
}: {
  id: string | null;
  relationshipId: string;
  branchIds: string[];
  selected: (id: string) => void;
}) {
  const [decision, setDecision] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [reviewVersion, setReviewVersion] = useState(0);
  const proposal = useDirectoryRecord<ContactRequest>('contact-requests', id);
  const record = proposal.data;
  const relationship = useDirectoryRecord<Relationship>(
    'relationships',
    record?.relationshipId ?? null
  );
  const filters: Record<string, string> = {
    ...(decision && { decision }),
    ...(relationshipId && { relationshipId }),
    ...(branchFilter && { branchId: branchFilter }),
  };
  return (
    <>
      <section className={panel}>
        {relationshipId && (
          <Link className={linkClass} to={'/customers?section=relationships&id=' + relationshipId}>
            Quan hệ đang lọc
          </Link>
        )}
        <label className="block text-sm">
          Chi nhánh
          <select
            className={field}
            value={branchFilter}
            onChange={(event) => setBranchFilter(event.currentTarget.value)}
          >
            <option value="">Tất cả trong phạm vi</option>
            {branchIds.map((branchId) => (
              <option key={branchId} value={branchId}>
                {branchId}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Quyết định
          <select
            className={field}
            value={decision}
            onChange={(event) => setDecision(event.currentTarget.value)}
          >
            <option value="">Tất cả</option>
            {Object.entries(statuses).map(([name, label]) => (
              <option key={name} value={name}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </section>
      <DirectoryList<ContactRequest>
        key={JSON.stringify(filters)}
        collection="contact-requests"
        filters={filters}
        labels={['Liên hệ đề xuất', 'Ngày tiếp nhận', 'Quyết định']}
        onSelect={selected}
        selected={id}
        row={(item) => [
          item.requestedContact.personName,
          new Date(item.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
          statuses[item.decision],
        ]}
      />
      {id && (
        <section className={panel}>
          {record ? (
            <>
              <h2 className="text-lg font-semibold">{statuses[record.decision]}</h2>
              <p className="break-all">
                Đề nghị {record.id} · Phiên bản quan hệ khi đề nghị {record.expectedRelationshipVersion}
              </p>
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                  <h3 className="mb-2 font-semibold">Liên hệ đang có hiệu lực</h3>
                  {relationship.data ? (
                    <ContactSummary contact={relationship.data.confirmedContact} />
                  ) : (
                    <RecordStatus
                      id={record.relationshipId}
                      loading={relationship.isPending}
                      error={relationship.error}
                    />
                  )}
                </section>
                <section className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                  <h3 className="mb-2 font-semibold">Nội dung đề nghị</h3>
                  <ContactSummary contact={record.requestedContact} />
                </section>
              </div>
              <p className="break-all">Người gửi {record.requesterId}</p>
              {record.decidedBy && <p className="break-all">Người quyết định {record.decidedBy}</p>}
              {record.reason && <p className="break-words">Lý do quyết định {record.reason}</p>}
              <RecordActions record={record} />
              {record.decision === 'PENDING' &&
                relationship.data &&
                relationship.data.version !== record.expectedRelationshipVersion && (
                  <p role="status">
                    Quan hệ đã đổi kể từ khi lập đề nghị. Cần tạo đề nghị mới trước khi áp dụng liên hệ
                    khác.
                  </p>
                )}
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  className={linkClass}
                  to={'/customers?section=relationships&id=' + record.relationshipId}
                >
                  Mở quan hệ
                </Link>
                <ReloadRecord
                  reload={() => {
                    setReviewVersion((v) => v + 1);
                    void proposal.refetch();
                    void relationship.refetch();
                  }}
                />
              </div>
              <ContactDecision
                key={record.id + ':' + record.version + ':' + reviewVersion}
                record={record}
                relationship={relationship.data}
                saved={(item) => selected(item.id)}
              />
            </>
          ) : (
            <RecordStatus id={id} loading={proposal.isPending} error={proposal.error} />
          )}
        </section>
      )}
    </>
  );
}

export function CustomersPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const admin = !!user?.roles.includes('BANK_ADMIN');
  const maker = !!user?.roles.includes('MAKER');
  const business = !!user?.roles.some((role) =>
    ['MAKER', 'CHECKER', 'MANAGER', 'DATA_OFFICER', 'AUDITOR'].includes(role)
  );
  const allowed: Section[] = [
    'relationships',
    ...(admin ? ['parties' as const] : []),
    ...(business ? ['contact-requests' as const] : []),
  ];
  const requested = params.get('section') as Section | null;
  const section = requested && allowed.includes(requested) ? requested : 'relationships';
  const id = params.get('id');
  const taxId = params.get('taxId') ?? '';
  const partyId = params.get('partyId') ?? '';
  const relationshipId = params.get('relationshipId') ?? '';

  if (!admin && !business)
    return <p role="alert">Vai trò hiện tại chưa có quyền quản lý hoặc đọc danh mục khách hàng.</p>;

  function selected(recordId: string) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('section', section);
      next.set('id', recordId);
      return next;
    });
  }
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Khách hàng doanh nghiệp</h1>
      <nav aria-label="Nhóm công việc khách hàng" className="flex flex-wrap gap-2">
        {allowed.map((tab) => (
          <Link
            key={tab}
            to={'/customers?section=' + tab}
            aria-current={section === tab ? 'page' : undefined}
            className={
              'rounded-lg px-3 py-2 text-sm font-medium ' +
              (section === tab ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800')
            }
          >
            {sections[tab]}
          </Link>
        ))}
      </nav>
      {section === 'parties' && admin && (
        <Parties
          key={taxId}
          id={id}
          presetTax={taxId}
          create={() => selected('new')}
          selected={selected}
        />
      )}
      {section === 'relationships' && (
        <Relationships
          key={partyId}
          id={id}
          partyId={partyId}
          admin={admin}
          business={business}
          maker={maker}
          userId={user?.id ?? ''}
          branchIds={user?.branchIds ?? []}
          create={() => selected('new')}
          selected={selected}
        />
      )}
      {section === 'contact-requests' && business && (
        <ContactRequests
          key={relationshipId}
          id={id}
          relationshipId={relationshipId}
          branchIds={user?.branchIds ?? []}
          selected={selected}
        />
      )}
    </div>
  );
}
