-- Fast, typo-tolerant document search.
-- Each document keeps one pre-folded text (lower case, no Vietnamese diacritics) that combines its own
-- metadata, its customer and dossier, and the file name and extracted text of the current version.
-- Triggers keep it in sync, and a trigram index makes substring and similarity matching fast.

create extension if not exists pg_trgm;

create or replace function archive_fold(value text) returns text
    language sql immutable parallel safe
    as $$ select lower(public.unaccent('public.unaccent'::regdictionary, coalesce(value, ''))) $$;

alter table documents add column search_text text not null default '';

create or replace function documents_search_refresh() returns trigger language plpgsql as $$
begin
    new.search_text := archive_fold(concat_ws(' ',
        new.title, new.document_number, new.note, array_to_string(new.tags, ' '),
        (select concat_ws(' ', c.name, c.tax_code, d.code, d.title)
           from dossiers d join customers c on c.id = d.customer_id where d.id = new.dossier_id),
        (select concat_ws(' ', v.original_name, v.content_text)
           from document_versions v where v.document_id = new.id and v.version_no = new.current_version)));
    return new;
end $$;

create trigger documents_search_refresh
    before insert or update of title, document_number, note, tags, dossier_id, current_version, search_text
    on documents for each row execute function documents_search_refresh();

-- Writing search_text to itself re-runs the trigger above, which recomputes it.
create or replace function touch_document_search() returns trigger language plpgsql as $$
begin
    if tg_table_name = 'document_versions' then
        update documents set search_text = search_text where id = new.document_id;
    elsif tg_table_name = 'dossiers' then
        update documents set search_text = search_text where dossier_id = new.id;
    elsif tg_table_name = 'customers' then
        update documents set search_text = search_text
         where dossier_id in (select id from dossiers where customer_id = new.id);
    end if;
    return null;
end $$;

create trigger document_versions_search after insert or update of content_text, original_name
    on document_versions for each row execute function touch_document_search();
create trigger dossiers_search after update of code, title
    on dossiers for each row execute function touch_document_search();
create trigger customers_search after update of name, tax_code
    on customers for each row execute function touch_document_search();

update documents set search_text = search_text;

create index documents_search_trgm_idx on documents using gin (search_text gin_trgm_ops) where deleted_at is null;
create index documents_updated_idx on documents(updated_at desc) where deleted_at is null;
