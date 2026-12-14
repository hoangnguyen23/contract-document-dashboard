-- Document archive: customers, dossiers and versioned documents, scoped by branch.
create extension if not exists unaccent;

create table branches (
    id          uuid primary key default gen_random_uuid(),
    code        varchar(20)  not null unique,
    name        varchar(200) not null,
    address     varchar(300),
    active      boolean      not null default true,
    created_at  timestamptz  not null default now()
);

create table users (
    id            uuid primary key default gen_random_uuid(),
    username      varchar(60)  not null unique,
    display_name  varchar(120) not null,
    email         varchar(200),
    password_hash varchar(200) not null,
    role          varchar(20)  not null check (role in ('STAFF', 'SUPERVISOR', 'ADMIN')),
    branch_id     uuid references branches(id),
    active        boolean      not null default true,
    created_at    timestamptz  not null default now(),
    -- Staff and supervisors always belong to one branch; admins see every branch.
    check (role = 'ADMIN' or branch_id is not null)
);

create table sessions (
    token_digest varchar(64) primary key,
    csrf_token   varchar(64) not null,
    user_id      uuid references users(id) on delete cascade,
    created_at   timestamptz not null default now(),
    expires_at   timestamptz not null
);
create index sessions_expires_idx on sessions(expires_at);

create table document_types (
    code        varchar(40)  primary key,
    name        varchar(200) not null,
    description varchar(500),
    has_expiry  boolean      not null default false,
    active      boolean      not null default true,
    sort_order  int          not null default 100
);

create table customers (
    id            uuid primary key default gen_random_uuid(),
    branch_id     uuid         not null references branches(id),
    name          varchar(250) not null,
    tax_code      varchar(20)  not null unique,
    address       varchar(300),
    contact_name  varchar(120),
    contact_phone varchar(30),
    contact_email varchar(200),
    note          varchar(1000),
    created_by    uuid references users(id),
    created_at    timestamptz  not null default now(),
    updated_at    timestamptz  not null default now()
);
create index customers_branch_idx on customers(branch_id);

create table dossiers (
    id           uuid primary key default gen_random_uuid(),
    code         varchar(40)  not null unique,
    customer_id  uuid         not null references customers(id),
    branch_id    uuid         not null references branches(id),
    title        varchar(250) not null,
    status       varchar(20)  not null default 'IN_PROGRESS'
                 check (status in ('IN_PROGRESS', 'COMPLETE', 'ARCHIVED')),
    note         varchar(1000),
    created_by   uuid references users(id),
    created_at   timestamptz  not null default now(),
    updated_at   timestamptz  not null default now(),
    completed_by uuid references users(id),
    completed_at timestamptz,
    archived_by  uuid references users(id),
    archived_at  timestamptz
);
create index dossiers_customer_idx on dossiers(customer_id);
create index dossiers_branch_status_idx on dossiers(branch_id, status);
create sequence dossier_code_seq;

create table documents (
    id              uuid primary key default gen_random_uuid(),
    dossier_id      uuid         not null references dossiers(id),
    type_code       varchar(40)  not null references document_types(code),
    title           varchar(250) not null,
    document_number varchar(100),
    issued_on       date,
    expires_on      date,
    tags            text[]       not null default '{}',
    note            varchar(1000),
    current_version int          not null default 1,
    created_by      uuid references users(id),
    created_at      timestamptz  not null default now(),
    updated_at      timestamptz  not null default now(),
    deleted_at      timestamptz,
    deleted_by      uuid references users(id),
    check (expires_on is null or issued_on is null or expires_on >= issued_on)
);
create index documents_dossier_idx on documents(dossier_id) where deleted_at is null;
create index documents_expiry_idx on documents(expires_on) where deleted_at is null;

create table document_versions (
    id            uuid primary key default gen_random_uuid(),
    document_id   uuid         not null references documents(id),
    version_no    int          not null,
    original_name varchar(255) not null,
    content_type  varchar(100) not null,
    size_bytes    bigint       not null,
    sha256        varchar(64)  not null,
    scan_status   varchar(20)  not null default 'PENDING'
                  check (scan_status in ('PENDING', 'CLEAN', 'INFECTED', 'SKIPPED')),
    scanned_at    timestamptz,
    content_text  text,
    uploaded_by   uuid references users(id),
    uploaded_at   timestamptz  not null default now(),
    unique (document_id, version_no)
);
create index document_versions_scan_idx on document_versions(scan_status) where scan_status = 'PENDING';

create table audit_logs (
    id          bigserial primary key,
    at          timestamptz  not null default now(),
    user_id     uuid,
    username    varchar(60),
    branch_id   uuid,
    action      varchar(40)  not null,
    target_type varchar(30),
    target_id   varchar(60),
    detail      varchar(1000),
    ip_address  varchar(60)
);
create index audit_logs_at_idx on audit_logs(at desc);
create index audit_logs_target_idx on audit_logs(target_type, target_id);

insert into document_types (code, name, description, has_expiry, sort_order) values
  ('DE_NGHI_DICH_VU', 'Đề nghị sử dụng dịch vụ', 'Đơn đề nghị của khách hàng', false, 10),
  ('DKKD', 'Giấy chứng nhận đăng ký doanh nghiệp', 'Giấy ĐKKD / ĐKDN', false, 20),
  ('DIEU_LE', 'Điều lệ công ty', null, false, 30),
  ('GIAY_TO_NDD', 'Giấy tờ người đại diện', 'CCCD / hộ chiếu của người đại diện theo pháp luật', true, 40),
  ('UY_QUYEN', 'Giấy ủy quyền', null, true, 50),
  ('HOP_DONG', 'Hợp đồng', 'Hợp đồng đã ký (bản scan)', true, 60),
  ('PHU_LUC', 'Phụ lục hợp đồng', null, true, 70),
  ('BIEN_BAN', 'Biên bản', null, false, 80),
  ('KHAC', 'Tài liệu khác', null, false, 999);
