-- When a dossier is archived the system seals it: a manifest lists every file (version, size, SHA-256) and the
-- audit log entry of the archiving, and a PDF record of it is signed with the archive's own seal key. Checking a
-- seal later re-reads every stored file and compares it with the manifest.
create table dossier_seals (
    dossier_id       uuid primary key references dossiers(id),
    sealed_at        timestamptz  not null default now(),
    sealed_by        uuid references users(id),
    manifest         text         not null,
    manifest_sha256  char(64)     not null,
    document_count   int          not null,
    audit_chain_no   bigint,
    audit_hash       char(64),
    certificate_sha256 char(64)   not null,
    pdf              bytea        not null,
    last_verified_at timestamptz,
    last_verified_ok boolean
);
