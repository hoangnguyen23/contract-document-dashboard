-- A supervisor reviews each document of a dossier before confirming it: accepted, or sent back with a reason the
-- staff member sees ("blurry photo, retake page 2"). Changing the file or its details puts it back to "not reviewed".
alter table documents
    add column review_status varchar(20) not null default 'PENDING' check (review_status in ('PENDING', 'ACCEPTED', 'REJECTED')),
    add column review_note   varchar(500),
    add column reviewed_by   uuid references users(id),
    add column reviewed_at   timestamptz;
create index documents_rejected_idx on documents(dossier_id) where review_status = 'REJECTED' and deleted_at is null;

-- A document that was sent back does not count towards the checklist.
create or replace function dossier_checklist_counts(p_dossier uuid, out total int, out met int) language sql stable as $$
  select count(*)::int,
         count(*) filter (where exists (
           select 1 from documents doc where doc.dossier_id = p_dossier and doc.deleted_at is null
             and doc.type_code = r.document_type_code and (doc.expires_on is null or doc.expires_on >= current_date)
             and doc.review_status <> 'REJECTED'))::int
  from dossiers d join dossier_type_requirements r on r.dossier_type_code = d.type_code and r.required
  where d.id = p_dossier
$$;
