-- Temporary, read-only access to one dossier of another branch: a person asks with a reason, a supervisor of the
-- dossier's branch (or an admin) approves for a number of hours, and every view is logged as usual.
create table access_grants (
    id            uuid primary key default gen_random_uuid(),
    dossier_id    uuid         not null references dossiers(id),
    requester_id  uuid         not null references users(id),
    reason        varchar(500) not null,
    hours         int          not null check (hours between 1 and 72),
    status        varchar(20)  not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED')),
    decided_by    uuid references users(id),
    decided_at    timestamptz,
    decision_note varchar(500),
    expires_at    timestamptz,
    created_at    timestamptz  not null default now()
);
create index access_grants_requester_idx on access_grants(requester_id, status);
create index access_grants_dossier_idx on access_grants(dossier_id, status);
