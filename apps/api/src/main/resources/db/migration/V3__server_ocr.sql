-- Scans and photos are read by Tesseract on the server, in the background, after the virus scan.
-- NONE: no OCR needed (the PDF already has text) or OCR is not available; PENDING: waiting for the worker.
alter table document_versions
    add column ocr_status varchar(10) not null default 'NONE'
        check (ocr_status in ('NONE', 'PENDING', 'DONE', 'FAILED')),
    add column ocr_at timestamptz;

create index document_versions_ocr_idx on document_versions(uploaded_at) where ocr_status = 'PENDING';
