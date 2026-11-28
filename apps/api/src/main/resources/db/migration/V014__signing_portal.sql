create table cg_signing_invitation (
    id uuid primary key,
    contract_id uuid not null references cg_original_agreement(contract_id),
    approved_revision_id uuid not null,
    artifact_id uuid not null,
    artifact_hash char(64) not null,
    source_hash char(64) not null,
    recipient_binding_hash char(64) not null,
    issued_by uuid not null,
    portal_actor_id uuid not null unique,
    create_key uuid not null,
    create_fingerprint char(64) not null,
    token_hash char(64) not null unique,
    confirmation_mac char(64) not null,
    attempts integer not null default 0 check (attempts between 0 and 5),
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null,
    expires_at timestamptz not null,
    redeemed_at timestamptz,
    revoked_at timestamptz,
    revoke_key uuid,
    revoke_fingerprint char(64),
    revoke_reason text check (length(revoke_reason) between 1 and 1000),
    submitted_at timestamptz,
    submission_key uuid,
    submission_hash char(64),
    evidence_file_id uuid unique,
    unique (issued_by, create_key),
    check (expires_at > created_at),
    check ((revoked_at is null) = (revoke_key is null)),
    check ((revoked_at is null) = (revoke_fingerprint is null)),
    check ((revoked_at is null) = (revoke_reason is null)),
    check ((submitted_at is null) = (submission_key is null)),
    check ((submitted_at is null) = (submission_hash is null)),
    check ((submitted_at is null) = (evidence_file_id is null))
);
create index cg_signing_invitation_contract on cg_signing_invitation(contract_id, created_at desc, id desc);

create table cg_signing_portal_session (
    invitation_id uuid primary key references cg_signing_invitation(id),
    session_hash char(64) not null unique,
    expires_at timestamptz not null
);

create table cg_signing_portal_rate (
    bucket_hash char(64) not null,
    bucket_start timestamptz not null,
    attempts integer not null check (attempts > 0),
    primary key(bucket_hash, bucket_start)
);
create index cg_signing_portal_rate_expiry on cg_signing_portal_rate(bucket_start);

create table cg_signing_portal_event (
    id bigint generated always as identity primary key,
    invitation_id uuid not null references cg_signing_invitation(id),
    kind text not null check (kind in ('ISSUED','REDEEMED','ARTIFACT_READ','SUBMITTED','REVOKED','LOCKED')),
    actor_id uuid not null,
    recorded_at timestamptz not null,
    evidence_file_id uuid
);
create trigger cg_signing_portal_event_immutable before update or delete on cg_signing_portal_event
 for each row execute function cg_original_source_immutable();
