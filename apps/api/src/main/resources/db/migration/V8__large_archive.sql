-- Each new audit entry looks up the last one to extend the chain. V7 asked for "desc nulls last", which the
-- unique index on chain_no cannot serve (scanned backwards it gives nulls first), so every insert read and sorted
-- the whole log. chain_no is never null, so plain "desc" returns the same row straight from the index.
create or replace function audit_logs_chain() returns trigger language plpgsql as $$
declare
  last record;
begin
  -- One writer at a time extends the chain; the lock ends with the transaction.
  perform pg_advisory_xact_lock(7428301);
  select chain_no, hash into last from audit_logs order by chain_no desc limit 1;
  new.chain_no := coalesce(last.chain_no, 0) + 1;
  new.prev_hash := last.hash;
  new.hash := audit_entry_hash(new);
  return new;
end $$;

-- Typo-tolerant matching (word_similarity, the <% operator) on the whole search text meant comparing each word
-- against every document's extracted text: with 50,000 scanned documents a misspelt word took over 15 seconds.
-- Typos matter in names and numbers, so approximate matching now runs on a short copy that holds only the
-- metadata, customer, dossier and file name. The extracted text is still searched for every word, exactly
-- (ignoring case and diacritics).
alter table documents add column search_meta text not null default '';

create or replace function documents_search_refresh() returns trigger language plpgsql as $$
begin
    new.search_meta := archive_fold(concat_ws(' ',
        new.title, new.document_number, new.note, array_to_string(new.tags, ' '),
        (select concat_ws(' ', c.name, c.tax_code, d.code, d.title)
           from dossiers d join customers c on c.id = d.customer_id where d.id = new.dossier_id),
        (select v.original_name from document_versions v where v.document_id = new.id and v.version_no = new.current_version)));
    new.search_text := concat_ws(' ', new.search_meta, archive_fold(
        (select v.content_text from document_versions v where v.document_id = new.id and v.version_no = new.current_version)));
    return new;
end $$;

update documents set search_text = search_text;

create index documents_search_meta_trgm_idx on documents using gin (search_meta gin_trgm_ops) where deleted_at is null;
