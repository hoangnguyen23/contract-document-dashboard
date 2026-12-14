-- Tamper-evident audit log. Every entry carries the SHA-256 of its own content plus the previous entry's hash,
-- so changing or deleting any entry breaks the chain from that point on. The database also refuses UPDATE and
-- DELETE on the table; the chain still catches changes made by someone who bypasses that (for example by
-- disabling the trigger as a superuser).

alter table audit_logs add column chain_no bigint, add column prev_hash char(64), add column hash char(64);

create function audit_entry_hash(e audit_logs) returns char(64) language sql immutable as $$
  select encode(sha256(convert_to(concat_ws(E'\x1f',
      e.chain_no::text, e.id::text, to_char(e.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
      coalesce(e.user_id::text, ''), coalesce(e.username, ''), coalesce(e.branch_id::text, ''), e.action,
      coalesce(e.target_type, ''), coalesce(e.target_id, ''), coalesce(e.detail, ''), coalesce(e.ip_address, ''),
      coalesce(e.prev_hash, '')), 'UTF8')), 'hex')
$$;

create function audit_logs_chain() returns trigger language plpgsql as $$
declare
  last record;
begin
  -- One writer at a time extends the chain; the lock ends with the transaction.
  perform pg_advisory_xact_lock(7428301);
  select chain_no, hash into last from audit_logs order by chain_no desc nulls last limit 1;
  new.chain_no := coalesce(last.chain_no, 0) + 1;
  new.prev_hash := last.hash;
  new.hash := audit_entry_hash(new);
  return new;
end $$;

create function audit_logs_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'Nhật ký chỉ được ghi thêm, không được sửa hay xóa.' using errcode = 'insufficient_privilege';
end $$;

-- Chain the entries written before this version, in the order they were written.
with ordered as (select id, row_number() over (order by id) as n from audit_logs)
update audit_logs a set chain_no = o.n from ordered o where o.id = a.id;

do $$
declare
  e audit_logs;
  previous char(64);
begin
  for e in select * from audit_logs order by chain_no loop
    e.prev_hash := previous;
    previous := audit_entry_hash(e);
    update audit_logs set prev_hash = e.prev_hash, hash = previous where id = e.id;
  end loop;
end $$;

alter table audit_logs alter column chain_no set not null, alter column hash set not null;
create unique index audit_logs_chain_idx on audit_logs(chain_no);

create trigger audit_logs_chain before insert on audit_logs for each row execute function audit_logs_chain();
create trigger audit_logs_append_only before update or delete on audit_logs for each row execute function audit_logs_append_only();
create trigger audit_logs_no_truncate before truncate on audit_logs execute function audit_logs_append_only();
