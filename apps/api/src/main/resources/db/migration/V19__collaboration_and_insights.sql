-- Notes drawn on a page of a document, shared live with everyone viewing it; abbreviations the search understands;
-- and a fingerprint of each version's first page, to recognise a paper that was simply scanned again.

create table document_annotations (
    id          uuid primary key default gen_random_uuid(),
    document_id uuid          not null references documents(id),
    version_no  int           not null,
    page        int           not null check (page >= 1),
    -- The marked area as fractions of the page (0..1), so it stays in place at any zoom.
    x           numeric(6, 5) not null check (x >= 0 and x <= 1),
    y           numeric(6, 5) not null check (y >= 0 and y <= 1),
    w           numeric(6, 5) not null check (w > 0 and w <= 1),
    h           numeric(6, 5) not null check (h > 0 and h <= 1),
    color       varchar(10)   not null default 'amber' check (color in ('amber', 'rose', 'sky', 'emerald')),
    body        varchar(1000) not null,
    created_by  uuid          not null references users(id),
    created_at  timestamptz   not null default now(),
    resolved_by uuid references users(id),
    resolved_at timestamptz,
    deleted_at  timestamptz
);
create index document_annotations_document_idx on document_annotations(document_id, version_no) where deleted_at is null;

create table search_abbreviations (
    abbreviation varchar(20)  primary key,
    expansion    varchar(200) not null,
    note         varchar(300),
    created_at   timestamptz  not null default now()
);

-- Folded (lower case, no diacritics) like search_text, so "HĐTD" and "hdtd" are the same abbreviation.
insert into search_abbreviations (abbreviation, expansion, note) values
  ('hdtd', 'hợp đồng tín dụng', null),
  ('hdbl', 'hợp đồng bảo lãnh', null),
  ('hdbd', 'hợp đồng bảo đảm', null),
  ('hdtc', 'hợp đồng thế chấp', null),
  ('dkkd', 'đăng ký kinh doanh', 'Giấy chứng nhận đăng ký doanh nghiệp'),
  ('dkdn', 'đăng ký doanh nghiệp', null),
  ('gcn', 'giấy chứng nhận', null),
  ('cccd', 'căn cước công dân', null),
  ('cmnd', 'chứng minh nhân dân', null),
  ('bctc', 'báo cáo tài chính', null),
  ('uq', 'ủy quyền', null),
  ('guq', 'giấy ủy quyền', null),
  ('bl', 'bảo lãnh', null),
  ('tsdb', 'tài sản bảo đảm', null),
  ('hdqt', 'hội đồng quản trị', null),
  ('hdtv', 'hội đồng thành viên', null),
  ('ndd', 'người đại diện', null),
  ('nddpl', 'người đại diện theo pháp luật', null),
  ('mst', 'mã số thuế', null),
  ('msdn', 'mã số doanh nghiệp', null),
  ('pl', 'phụ lục', null),
  ('plhd', 'phụ lục hợp đồng', null),
  ('bb', 'biên bản', null),
  ('nq', 'nghị quyết', null),
  ('tgd', 'tổng giám đốc', null),
  ('pgd', 'phó giám đốc', null),
  ('tnhh', 'trách nhiệm hữu hạn', null),
  ('mtv', 'một thành viên', null),
  ('ctcp', 'công ty cổ phần', null),
  ('pakd', 'phương án kinh doanh', null),
  ('tk', 'tài khoản', null),
  ('ibanking', 'internet banking', null);

alter table document_versions add column page_hash bigint;
