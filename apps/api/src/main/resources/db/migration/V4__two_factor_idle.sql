-- Optional two-step sign-in with a TOTP app (Google Authenticator, Microsoft Authenticator...).
alter table users add column totp_secret varchar(64);
alter table users add column totp_pending_secret varchar(64);
alter table users add column totp_last_step bigint;

-- Sessions end after a period without activity, on top of their fixed lifetime.
alter table sessions add column last_seen_at timestamptz not null default now();
