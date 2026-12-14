-- Search filters a user saved under a name, to run again with one click.
create table saved_searches (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid         not null references users(id) on delete cascade,
    name       varchar(80)  not null,
    query      varchar(1000) not null,
    created_at timestamptz  not null default now(),
    unique (user_id, name)
);

-- "Recently opened documents" reads the user's own view and download entries.
create index audit_logs_user_recent_idx on audit_logs(user_id, at desc) where target_type = 'DOCUMENT';
