-- A customer's legal papers (business registration, charter, representative's ID…) belong to the customer, not to
-- one dossier. Each customer gets one "legal" dossier that holds them; business dossiers link to them instead of
-- holding another copy. A link remembers which version was current when the dossier was checked, so a dossier
-- can show that a newer version of the paper exists.
alter table dossiers add column kind varchar(10) not null default 'BUSINESS' check (kind in ('BUSINESS', 'LEGAL'));
create unique index dossiers_one_legal_per_customer on dossiers(customer_id) where kind = 'LEGAL';

create table dossier_document_links (
    dossier_id     uuid        not null references dossiers(id),
    document_id    uuid        not null references documents(id),
    linked_version int         not null,
    linked_by      uuid references users(id),
    linked_at      timestamptz not null default now(),
    primary key (dossier_id, document_id)
);
create index dossier_document_links_document_idx on dossier_document_links(document_id);

-- Linked papers count towards the checklist like the dossier's own documents.
create or replace function dossier_checklist_counts(p_dossier uuid, out total int, out met int) language sql stable as $$
  select count(*)::int,
         count(*) filter (where exists (
           select 1 from documents doc where doc.deleted_at is null
             and (doc.dossier_id = p_dossier or doc.id in (select l.document_id from dossier_document_links l where l.dossier_id = p_dossier))
             and doc.type_code = r.document_type_code and (doc.expires_on is null or doc.expires_on >= current_date)
             and doc.review_status <> 'REJECTED'))::int
  from dossiers d join dossier_type_requirements r on r.dossier_type_code = d.type_code and r.required
  where d.id = p_dossier
$$;
