-- The paper folder of a dossier: where it is kept in the branch's store room, and who borrowed it and when it is due.
create table storage_locations (
    id          uuid primary key default gen_random_uuid(),
    branch_id   uuid         not null references branches(id),
    code        varchar(40)  not null,
    name        varchar(200) not null,
    capacity    int check (capacity is null or capacity > 0),
    active      boolean      not null default true,
    created_at  timestamptz  not null default now(),
    unique (branch_id, code)
);

alter table dossiers add column location_id uuid references storage_locations(id);
create index dossiers_location_idx on dossiers(location_id) where location_id is not null;

create table dossier_loans (
    id             uuid primary key default gen_random_uuid(),
    dossier_id     uuid          not null references dossiers(id),
    borrower_name  varchar(120)  not null,
    borrower_unit  varchar(120),
    purpose        varchar(500)  not null,
    due_on         date          not null,
    lent_by        uuid references users(id),
    lent_at        timestamptz   not null default now(),
    returned_at    timestamptz,
    returned_by    uuid references users(id),
    return_note    varchar(500)
);
-- One paper folder can only be out with one person at a time.
create unique index dossier_loans_open_idx on dossier_loans(dossier_id) where returned_at is null;
create index dossier_loans_due_idx on dossier_loans(due_on) where returned_at is null;
