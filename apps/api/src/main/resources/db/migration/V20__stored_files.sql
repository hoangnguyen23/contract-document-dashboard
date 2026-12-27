-- Copies of the stored files, used only with CG_STORAGE_MIRROR=true: some hosts (Render's free plan) wipe the disk on
-- every restart. The bytes are exactly what is on disk, so documents stay encrypted here too.
create table stored_files (
    name       varchar(100) primary key,
    content    bytea        not null,
    updated_at timestamptz  not null default now()
);
