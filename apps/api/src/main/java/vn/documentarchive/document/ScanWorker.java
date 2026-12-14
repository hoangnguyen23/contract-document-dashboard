package vn.documentarchive.document;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Scans newly uploaded versions in the background; files stay PENDING until clamd answers. */
@Component
class ScanWorker {
    private static final Logger LOG = LoggerFactory.getLogger(ScanWorker.class);
    private final JdbcClient jdbc;
    private final BlobStore blobs;
    private final ClamAvScanner scanner;
    private final boolean enabled;

    ScanWorker(JdbcClient jdbc, BlobStore blobs, ClamAvScanner scanner, @Value("${archive.scanner.enabled}") boolean enabled) {
        this.jdbc = jdbc;
        this.blobs = blobs;
        this.scanner = scanner;
        this.enabled = enabled;
    }

    @Scheduled(fixedDelay = 5000, initialDelay = 5000)
    void scanPending() {
        if (!enabled) return;
        var pending = jdbc.sql("select id from document_versions where scan_status = 'PENDING' order by uploaded_at limit 20")
                .query(UUID.class).list();
        for (UUID id : pending) {
            try {
                boolean infected = scanner.infected(blobs.read(id));
                jdbc.sql("update document_versions set scan_status = ?, scanned_at = now() where id = ? and scan_status = 'PENDING'")
                        .params(infected ? "INFECTED" : "CLEAN", id).update();
                if (infected) LOG.warn("Malware found in document version {}", id);
            } catch (Exception ex) {
                LOG.warn("Virus scan unavailable, version {} stays pending: {}", id, ex.getMessage());
                return;
            }
        }
    }
}
