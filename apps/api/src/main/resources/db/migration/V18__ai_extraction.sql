-- Details read from a document (amount, borrower, representative, ...), saved only after a person confirmed them,
-- and the runs that compare the AI's suggestions with the old rules on the stored documents.

alter table documents add column details jsonb not null default '{}'::jsonb;

create table extraction_evaluations (
    id          uuid         primary key default gen_random_uuid(),
    model       varchar(100) not null,
    status      varchar(20)  not null default 'RUNNING' check (status in ('RUNNING', 'DONE', 'FAILED', 'CANCELLED')),
    total       int          not null default 0,
    done        int          not null default 0,
    started_by  uuid         references users(id),
    started_at  timestamptz  not null default now(),
    finished_at timestamptz,
    message     varchar(500),
    documents   jsonb        not null default '[]'::jsonb
);
