package vn.documentarchive.document;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Reads text from scans and photos in the background. A file is only opened once the virus scan has
 * passed, and the text it finds is added to the version's searchable text (the search trigger picks it up).
 */
@Component
class OcrWorker {
    private static final Logger LOG = LoggerFactory.getLogger(OcrWorker.class);
    private final JdbcClient jdbc;
    private final BlobStore blobs;
    private final OcrEngine engine;

    OcrWorker(JdbcClient jdbc, BlobStore blobs, OcrEngine engine) {
        this.jdbc = jdbc;
        this.blobs = blobs;
        this.engine = engine;
    }

    @Scheduled(fixedDelay = 3000, initialDelay = 5000)
    void readPending() {
        if (!engine.available()) return;
        var pending = jdbc.sql("""
                select id, content_type from document_versions
                where ocr_status = 'PENDING' and scan_status in ('CLEAN', 'SKIPPED')
                order by uploaded_at limit 5""")
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).list();
        for (String[] version : pending) {
            UUID id = UUID.fromString(version[0]);
            long started = System.currentTimeMillis();
            try {
                String text = engine.read(blobs.read(id), version[1]);
                jdbc.sql("""
                        update document_versions set ocr_status = 'DONE', ocr_at = now(),
                          content_text = nullif(left(concat_ws(E'\\n', content_text, nullif(?, '')), ?), '')
                        where id = ? and ocr_status = 'PENDING'""")
                        .params(text.replace('\0', ' '), FileInspector.MAX_TEXT, id).update();
                LOG.info("OCR read {} characters from version {} in {} ms", text.length(), id, System.currentTimeMillis() - started);
            } catch (Exception | UnsatisfiedLinkError ex) {
                LOG.warn("OCR failed for version {}: {}", id, ex.toString());
                jdbc.sql("update document_versions set ocr_status = 'FAILED', ocr_at = now() where id = ?").param(id).update();
            }
        }
    }
}
