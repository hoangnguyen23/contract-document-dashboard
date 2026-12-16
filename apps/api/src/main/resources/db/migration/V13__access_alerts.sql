-- Unusual access found in the audit log: many files opened in a short time, files opened at night or on Sundays,
-- documents of many different customers in one day, repeated exports, repeated failed sign-ins. A detector runs
-- every few minutes; supervisors (their branch) and admins (everything) look at each alert and close it with a note.

create table access_alert_rules (
    code           varchar(40)  primary key,
    name           varchar(200) not null,
    description    varchar(500) not null,
    enabled        boolean      not null default true,
    threshold      int          not null check (threshold > 0),
    window_minutes int          not null check (window_minutes between 5 and 1440),
    sort_order     int          not null default 100
);

insert into access_alert_rules (code, name, description, threshold, window_minutes, sort_order) values
  ('BULK_ACCESS', 'Mở hoặc tải nhiều tài liệu trong thời gian ngắn',
   'Một người xem hoặc tải xuống từ {ngưỡng} lượt tài liệu trở lên trong {cửa sổ} phút.', 30, 60, 10),
  ('OFF_HOURS', 'Truy cập tài liệu ngoài giờ làm việc',
   'Một người xem hoặc tải xuống từ {ngưỡng} lượt tài liệu trở lên trước 7 giờ, sau 19 giờ hoặc vào Chủ nhật, trong một ngày.', 3, 1440, 20),
  ('MANY_CUSTOMERS', 'Xem tài liệu của quá nhiều khách hàng',
   'Một người mở tài liệu của từ {ngưỡng} khách hàng khác nhau trở lên trong một ngày.', 15, 1440, 30),
  ('BULK_EXPORT', 'Xuất dữ liệu liên tục',
   'Một người tải cả hồ sơ (ZIP) hoặc xuất Excel từ {ngưỡng} lần trở lên trong {cửa sổ} phút.', 5, 60, 40),
  ('LOGIN_FAILURES', 'Đăng nhập sai nhiều lần',
   'Một tên đăng nhập bị nhập sai mật khẩu hoặc mã xác thực từ {ngưỡng} lần trở lên trong {cửa sổ} phút.', 10, 60, 50);

create table access_alerts (
    id              uuid primary key default gen_random_uuid(),
    rule_code       varchar(40)  not null references access_alert_rules(code),
    user_id         uuid references users(id),
    username        varchar(60)  not null,
    branch_id       uuid references branches(id),
    window_start    timestamptz  not null,
    window_end      timestamptz  not null,
    first_at        timestamptz  not null,
    last_at         timestamptz  not null,
    event_count     int          not null,
    detail          varchar(1000),
    status          varchar(20)  not null default 'OPEN' check (status in ('OPEN', 'RESOLVED', 'DISMISSED')),
    resolution_note varchar(1000),
    resolved_by     uuid references users(id),
    resolved_at     timestamptz,
    created_at      timestamptz  not null default now(),
    updated_at      timestamptz  not null default now(),
    unique (rule_code, username, window_start)
);
create index access_alerts_open_idx on access_alerts(branch_id, created_at desc) where status = 'OPEN';
