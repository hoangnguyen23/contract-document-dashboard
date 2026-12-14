package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Map;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;

class ExportTest extends ApiTest {

    @Test
    void dossierZipHoldsCleanFilesAndAnIndexAndCountsAsDownloads() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Xuất ZIP");
        String scanning = uploadPdf(staff, dossier, "Dang quet", Map.of("title", "Biên bản")).expect(200)
                .json().path("document").path("id").asString();
        String kept = uploadPdf(staff, dossier, "Tep sach", Map.of("title", "Hợp đồng: bản/gốc")).expect(200)
                .json().path("document").path("id").asString();
        jdbc.sql("update document_versions set scan_status = 'PENDING' where document_id = ?::uuid").param(scanning).update();

        var response = staff.get("/api/v1/dossiers/" + dossier + "/export.zip").expect(200);
        assertThat(response.raw().headers().firstValue("Content-Disposition").orElse("")).contains(".zip");
        var names = new ArrayList<String>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream(response.body()))) {
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) names.add(entry.getName());
        }
        // Numbering follows the index (by type, then title), so the skipped "Biên bản" keeps number 01.
        assertThat(names).containsExactlyInAnyOrder("00 - Danh mục tài liệu.xlsx", "02 - Hợp đồng bản gốc.pdf");

        var log = as("t.supervisor").get("/api/v1/audit-logs?targetId=" + kept).expect(200).json();
        assertThat(log.path("items").valueStream().map(e -> e.path("action").asString())).contains("DOCUMENT_DOWNLOADED");
        as("t.staff.b").get("/api/v1/dossiers/" + dossier + "/export.zip").expect(404);
    }

    @Test
    void searchAndAuditExportsAreExcelFiles() {
        var staff = as("t.staff");
        uploadPdf(staff, newDossier(staff, "Công ty Xuất Excel"), "Xuat excel", Map.of()).expect(200);
        var xlsx = staff.get("/api/v1/documents/export.xlsx?q=xuat%20excel").expect(200);
        assertThat(xlsx.raw().headers().firstValue("Content-Type").orElse("")).contains("spreadsheetml");
        assertThat(new String(xlsx.body(), 0, 2)).isEqualTo("PK");

        staff.get("/api/v1/audit-logs/export.xlsx").expect(403);
        var supervisor = as("t.supervisor");
        assertThat(supervisor.get("/api/v1/audit-logs/export.xlsx?action=DOCUMENTS_EXPORTED").expect(200).body().length).isGreaterThan(100);
        assertThat(supervisor.get("/api/v1/audit-logs?action=AUDIT_EXPORTED").json().path("total").asInt()).isPositive();
    }
}
