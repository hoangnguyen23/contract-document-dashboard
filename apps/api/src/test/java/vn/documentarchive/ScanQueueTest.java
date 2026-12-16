package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import vn.documentarchive.document.BlobStore;
import vn.documentarchive.document.ClamAvScanner;

/** The virus-scan queue with a stand-in scanner: one unreadable stored file must not hold up everybody else's. */
class ScanQueueTest extends ApiTest {
    @Autowired
    BlobStore blobs;

    @Test
    void aMissingStoredFileDoesNotBlockTheOtherScans() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Hàng đợi quét");
        String broken = uploadPdf(staff, dossier, "Tep bi mat tren dia", Map.of()).expect(200).json().path("document").path("id").asString();
        String fine = uploadPdf(staff, dossier, "Tep binh thuong", Map.of()).expect(200).json().path("document").path("id").asString();
        // Put both in the queue, the broken one first, and remove the broken one's file from the disk.
        jdbc.sql("update document_versions set scan_status = 'PENDING', uploaded_at = now() - interval '1 day' where document_id = ?::uuid")
                .param(broken).update();
        jdbc.sql("update document_versions set scan_status = 'PENDING' where document_id = ?::uuid").param(fine).update();
        UUID brokenVersion = jdbc.sql("select id from document_versions where document_id = ?::uuid").param(broken).query(UUID.class).single();
        String v = brokenVersion.toString();
        Files.delete(STORAGE.resolve(v.substring(0, 2)).resolve(v + ".bin"));

        run(new ClamAvScanner("127.0.0.1", 1) {
            @Override
            public boolean infected(byte[] bytes) {
                return false;
            }
        });

        assertThat(status(fine)).isEqualTo("CLEAN");
        // The file that cannot be read is never reported clean.
        assertThat(status(broken)).isNotEqualTo("CLEAN");
    }

    @Test
    void anInfectedFileIsNotLeftWaitingForOcr() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Tệp nhiễm");
        String doc = uploadPdf(staff, dossier, "Tep nhiem ma doc", Map.of()).expect(200).json().path("document").path("id").asString();
        // Uploaded as a scan would be, waiting for both the virus scan and OCR.
        jdbc.sql("update document_versions set scan_status = 'PENDING', ocr_status = 'PENDING' where document_id = ?::uuid").param(doc).update();
        run(new ClamAvScanner("127.0.0.1", 1) {
            @Override
            public boolean infected(byte[] bytes) {
                return true;
            }
        });
        assertThat(status(doc)).isEqualTo("INFECTED");
        assertThat(jdbc.sql("select ocr_status from document_versions where document_id = ?::uuid").param(doc).query(String.class).single())
                .isEqualTo("NONE");
    }

    private void run(ClamAvScanner scanner) throws Exception {
        var ctor = Class.forName("vn.documentarchive.document.ScanWorker")
                .getDeclaredConstructor(JdbcClient.class, BlobStore.class, ClamAvScanner.class, boolean.class);
        ctor.setAccessible(true);
        Object worker = ctor.newInstance(jdbc, blobs, scanner, true);
        var scan = worker.getClass().getDeclaredMethod("scanPending");
        scan.setAccessible(true);
        scan.invoke(worker);
    }

    private String status(String documentId) {
        return jdbc.sql("select scan_status from document_versions where document_id = ?::uuid").param(documentId)
                .query(String.class).single();
    }
}
