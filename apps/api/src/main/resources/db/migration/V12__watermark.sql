-- Files are stamped with the viewer's name, branch, time and address when viewed or downloaded. An admin can turn
-- the stamp off for a kind of document (for example forms meant to be printed and filled in).
alter table document_types add column watermark boolean not null default true;
