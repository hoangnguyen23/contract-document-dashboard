-- Fills a COPY of the archive database with 5,000 customers, 10,000 dossiers, 50,000 documents (about 1.5 KB of
-- text each) and :n audit entries, to measure the application with a large archive. Never run it on real data.
-- Usage (inside the postgres container): psql -U $POSTGRES_USER perf_archive -v n=200000 -f seed-large.sql
insert into customers (branch_id, name, tax_code, created_at)
select (select id from branches order by code offset (g % (select count(*) from branches)) limit 1),
       'Công ty TNHH Thương mại số ' || g, lpad((9000000000 + g)::text, 10, '0'), now() - (g % 700) * interval '1 day'
from generate_series(1, 5000) g;

insert into dossiers (code, customer_id, branch_id, title, status, created_at)
select 'HS-PERF-' || lpad(g::text, 6, '0'), c.id, c.branch_id, 'Hồ sơ vay vốn ' || g,
       (array['IN_PROGRESS','COMPLETE','ARCHIVED'])[1 + g % 3], now() - (g % 700) * interval '1 day'
from generate_series(1, 10000) g
join lateral (select id, branch_id from customers where tax_code = lpad((9000000000 + 1 + g % 5000)::text, 10, '0')) c on true;

create temp table words as select unnest(string_to_array(
 'hợp đồng tín dụng bên vay bên cho vay ngân hàng thương mại cổ phần tài sản bảo đảm quyền sử dụng đất giấy chứng nhận đăng ký doanh nghiệp mã số thuế người đại diện theo pháp luật giám đốc điều lệ vốn góp lãi suất kỳ hạn giải ngân thanh toán nợ gốc phí phạt chậm trả bảo lãnh thế chấp cầm cố hóa đơn biên bản nghiệm thu phụ lục ủy quyền',
 ' ')) w;
create temp table w2 as select array_agg(w) a from words;

alter table documents disable trigger documents_search_refresh;
alter table document_versions disable trigger document_versions_search;

insert into documents (id, dossier_id, type_code, title, document_number, issued_on, expires_on, tags, current_version, created_at, updated_at)
select gen_random_uuid(), d.id, (select code from document_types order by code offset (g % (select count(*) from document_types)) limit 1),
       'Tài liệu ' || g, 'SO-' || g, date '2020-01-01' + (g % 2000),
       case when g % 4 = 0 then current_date - 400 + (g % 900) end,
       case when g % 10 = 0 then array['bản gốc'] else '{}' end, 1,
       now() - (g % 700) * interval '1 day', now() - (g % 700) * interval '1 day' + (g % 997) * interval '1 second'
from generate_series(1, 50000) g
join dossiers d on d.code = 'HS-PERF-' || lpad((1 + g % 10000)::text, 6, '0');

insert into document_versions (document_id, version_no, original_name, content_type, size_bytes, sha256, scan_status, content_text, uploaded_at)
select doc.id, 1, doc.document_number || '.pdf', 'application/pdf', 200000 + (abs(hashtext(doc.id::text)) % 800000),
       encode(sha256(doc.id::text::bytea), 'hex'), 'CLEAN',
       (select string_agg(w2.a[1 + (abs(hashtext(doc.id::text || i)) % array_length(w2.a, 1))], ' ') from generate_series(1, 250) i),
       doc.created_at
from documents doc, w2 where doc.document_number like 'SO-%';

alter table documents enable trigger documents_search_refresh;
alter table document_versions enable trigger document_versions_search;
update documents set search_text = search_text where document_number like 'SO-%';

create temp table ids as select row_number() over () - 1 n, id::text id from documents;
create temp table us as select row_number() over (order by username) - 1 n, id, username, branch_id from users;
create index on ids(n); analyze ids; analyze us;
insert into audit_logs (at, user_id, username, branch_id, action, target_type, target_id)
select now() - (g % 365) * interval '1 day', us.id, us.username, us.branch_id,
       (array['DOCUMENT_VIEWED','DOCUMENT_DOWNLOADED','DOCUMENT_VIEWED'])[1 + g % 3], 'DOCUMENT', ids.id
from generate_series(1, :n) g
join ids on ids.n = (g::bigint * 7919) % (select count(*) from ids)
join us on us.n = g % (select count(*) from us);
analyze;
