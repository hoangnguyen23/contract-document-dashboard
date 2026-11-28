create table cg_staff_reminder_delivery (
    id uuid primary key,
    reminder_date date not null,
    user_id uuid not null,
    state text not null check (state in ('QUEUED','SENDING','ACCEPTED','SKIPPED','UNKNOWN')),
    created_at timestamptz not null,
    attempt_at timestamptz,
    finished_at timestamptz,
    unique (reminder_date,user_id),
    check ((state in ('ACCEPTED','SKIPPED','UNKNOWN')) = (finished_at is not null)),
    check (state not in ('SENDING','ACCEPTED','UNKNOWN') or attempt_at is not null)
);

create index cg_staff_reminder_ready on cg_staff_reminder_delivery (reminder_date, created_at, id) where state='QUEUED';
create index cg_staff_reminder_inflight on cg_staff_reminder_delivery (attempt_at) where state='SENDING';
