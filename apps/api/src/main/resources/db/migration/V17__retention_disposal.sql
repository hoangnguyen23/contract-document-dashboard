-- How long an archived dossier is kept, and its disposal: a supervisor proposes a dossier whose retention has
-- ended, an admin (another person) approves, and the files are destroyed with a signed record of what was there.
-- A legal hold (investigation, dispute, audit) stops any disposal until it is lifted.

-- Years to keep documents of the type after the dossier is archived; null means keep permanently.
-- The values are examples: each bank sets them from its own retention policy.
alter table document_types add column retention_years int default 10 check (retention_years is null or retention_years between 1 and 100);
update document_types set retention_years = 20 where code in ('HOP_DONG', 'PHU_LUC', 'BAO_LANH');
update document_types set retention_years = 5 where code = 'KHAC';

alter table dossiers drop constraint dossiers_status_check;
alter table dossiers add constraint dossiers_status_check check (status in ('IN_PROGRESS', 'COMPLETE', 'ARCHIVED', 'DISPOSED'));
alter table dossiers
    add column legal_hold        boolean not null default false,
    add column legal_hold_reason varchar(500),
    add column legal_hold_by     uuid references users(id),
    add column legal_hold_at     timestamptz,
    add column disposed_at       timestamptz;

-- The date until which an archived dossier must be kept: archived_at plus the longest retention of its documents;
-- null while it is not archived, or when any document is kept permanently.
create function dossier_retention_until(p_dossier uuid) returns date language sql stable as $$
  select case when bool_or(doc.id is not null and t.retention_years is null) then null
              else ((d.archived_at at time zone 'Asia/Ho_Chi_Minh')::date + make_interval(years => coalesce(max(t.retention_years), 10)))::date end
  from dossiers d
  left join documents doc on doc.dossier_id = d.id and (doc.deleted_at is null or d.status = 'DISPOSED')
  left join document_types t on t.code = doc.type_code
  where d.id = p_dossier and d.archived_at is not null
  group by d.archived_at
$$;

create table dossier_disposals (
    id             uuid primary key default gen_random_uuid(),
    dossier_id     uuid          not null references dossiers(id),
    reason         varchar(500)  not null,
    status         varchar(20)   not null default 'PROPOSED' check (status in ('PROPOSED', 'APPROVED', 'REJECTED')),
    proposed_by    uuid          not null references users(id),
    proposed_at    timestamptz   not null default now(),
    decided_by     uuid references users(id),
    decided_at     timestamptz,
    decision_note  varchar(500),
    document_count int,
    total_bytes    bigint,
    record_pdf     bytea
);
create unique index dossier_disposals_open_idx on dossier_disposals(dossier_id) where status = 'PROPOSED';
