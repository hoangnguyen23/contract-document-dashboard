-- Finding an identical file already in the archive when a new one is uploaded.
create index document_versions_sha256_idx on document_versions(sha256);
