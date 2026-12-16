package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import vn.documentarchive.document.BlobStore;
import vn.documentarchive.document.SignatureInspector;

class RetentionTest extends ApiTest {
    @Autowired
    BlobStore blobs;

    @Test
    void anArchivedDossierIsDisposedOnlyAfterItsRetentionWithTwoPeople() throws Exception {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        var admin = as("t.admin");
        String dossier = newDossier(staff, "Công ty Hết Hạn Lưu Trữ");
        String document = uploadPdf(staff, dossier, "Hop dong het han", Map.of()).expect(200).json().path("document").path("id").asString();
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "ARCHIVED")).expect(200);
        String retention = "/api/v1/dossiers/" + dossier + "/retention";

        // A contract is kept 20 years after archiving.
        var info = staff.get(retention).expect(200).json();
        assertThat(LocalDate.parse(info.path("retentionUntil").asString()).getYear()).isGreaterThanOrEqualTo(LocalDate.now().getYear() + 19);
        assertThat(info.path("due").asBoolean()).isFalse();
        String propose = "/api/v1/dossiers/" + dossier + "/disposal";
        assertThat(supervisor.post(propose, Map.of("reason", "Hết hạn")).expect(409).code()).isEqualTo("RETENTION_NOT_ENDED");

        jdbc.sql("update dossiers set archived_at = archived_at - interval '21 years' where id = ?::uuid").param(dossier).update();
        assertThat(staff.get(retention).expect(200).json().path("due").asBoolean()).isTrue();
        assertThat(contains(supervisor.get("/api/v1/retention?view=due").expect(200).json(), dossier)).isTrue();
        assertThat(supervisor.get("/api/v1/dashboard").expect(200).json().path("todo").path("retentionDue").asLong()).isPositive();
        staff.get("/api/v1/retention").expect(403);

        // A legal hold stops disposal until it is lifted.
        supervisor.put("/api/v1/dossiers/" + dossier + "/legal-hold", Map.of("hold", true, "reason", "Công an đề nghị cung cấp hồ sơ")).expect(200);
        assertThat(supervisor.post(propose, Map.of("reason", "Hết hạn")).expect(409).code()).isEqualTo("LEGAL_HOLD");
        assertThat(contains(supervisor.get("/api/v1/retention?view=held").expect(200).json(), dossier)).isTrue();
        supervisor.put("/api/v1/dossiers/" + dossier + "/legal-hold", Map.of("hold", false, "reason", "Đã kết thúc vụ việc")).expect(200);

        staff.post(propose, Map.of("reason", "Hết hạn")).expect(403);
        String first = supervisor.post(propose, Map.of("reason", "Hết thời hạn lưu trữ 20 năm")).expect(200).json().path("proposal").path("id").asString();
        assertThat(supervisor.post(propose, Map.of("reason", "Lần nữa")).expect(409).code()).isEqualTo("DISPOSAL_PENDING");
        supervisor.post("/api/v1/disposals/" + first + "/decide", Map.of("approve", true)).expect(403);
        admin.post("/api/v1/disposals/" + first + "/decide", Map.of("approve", false)).expect(400);
        admin.post("/api/v1/disposals/" + first + "/decide", Map.of("approve", false, "note", "Chờ đối chiếu với kiểm toán")).expect(200);

        // The person who proposes cannot approve.
        String own = admin.post(propose, Map.of("reason", "Quản trị viên tự đề xuất")).expect(200).json().path("proposal").path("id").asString();
        admin.post("/api/v1/disposals/" + own + "/decide", Map.of("approve", true)).expect(403);
        admin.post("/api/v1/disposals/" + own + "/decide", Map.of("approve", false, "note", "Đề xuất lại qua kiểm soát viên")).expect(200);

        String second = supervisor.post(propose, Map.of("reason", "Đã đối chiếu xong")).expect(200).json().path("proposal").path("id").asString();
        assertThat(admin.get("/api/v1/dashboard").expect(200).json().path("todo").path("pendingDisposals").asLong()).isPositive();
        UUID versionId = jdbc.sql("select id from document_versions where document_id = ?::uuid").param(document).query(UUID.class).single();
        var done = admin.post("/api/v1/disposals/" + second + "/decide", Map.of("approve", true, "note", "Đồng ý tiêu hủy")).expect(200).json();
        assertThat(done.path("disposedAt").isNull()).isFalse();
        assertThat(done.path("history").get(0).path("status").asString()).isEqualTo("APPROVED");
        assertThat(done.path("history").get(0).path("documentCount").asInt()).isEqualTo(1);

        // The files and their text are gone; the dossier remains as a record.
        assertThatThrownBy(() -> blobs.read(versionId)).isInstanceOf(java.io.UncheckedIOException.class);
        assertThat(jdbc.sql("select content_text from document_versions where id = ?").param(versionId).query(String.class).optional()).isEmpty();
        staff.get("/api/v1/documents/" + document).expect(404);
        assertThat(staff.get("/api/v1/dossiers/" + dossier).expect(200).text("status")).isEqualTo("DISPOSED");
        assertThat(supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "IN_PROGRESS")).expect(409).code())
                .isEqualTo("INVALID_TRANSITION");

        byte[] pdf = staff.get("/api/v1/disposals/" + second + "/record.pdf").expect(200).body();
        assertThat(SignatureInspector.inspect(pdf).get(0).status()).isEqualTo(SignatureInspector.Status.VALID);
        try (var doc = Loader.loadPDF(pdf)) {
            String text = new PDFTextStripper().getText(doc);
            assertThat(text).contains("BIÊN BẢN TIÊU HỦY").contains("Công ty Hết Hạn Lưu Trữ").contains("Đồng ý tiêu hủy");
        }
        assertThat(contains(supervisor.get("/api/v1/retention?view=disposed").expect(200).json(), dossier)).isTrue();
    }

    @Test
    void retentionComesFromTheDocumentTypes() {
        var admin = as("t.admin");
        String code = "LUU_" + System.nanoTime() % 1_000_000;
        var created = admin.post("/api/v1/document-types", Map.of("code", code, "name", "Loại lưu vĩnh viễn", "retentionYears", 0)).expect(200).json();
        assertThat(created.path("retentionYears").isNull()).isTrue();
        assertThat(admin.post("/api/v1/document-types", Map.of("code", code + "X", "name", "Sai", "retentionYears", 101)).expect(400).json()
                .path("violations").get(0).path("path").asString()).isEqualTo("/retentionYears");

        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Lưu Vĩnh Viễn");
        uploadPdf(staff, dossier, "Tai lieu vinh vien", Map.of("typeCode", code)).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "ARCHIVED")).expect(200);
        jdbc.sql("update dossiers set archived_at = archived_at - interval '60 years' where id = ?::uuid").param(dossier).update();
        assertThat(staff.get("/api/v1/dossiers/" + dossier + "/retention").expect(200).json().path("retentionUntil").isNull()).isTrue();
        assertThat(supervisor.post("/api/v1/dossiers/" + dossier + "/disposal", Map.of("reason", "Thử")).expect(409).code())
                .isEqualTo("RETENTION_PERMANENT");
    }

    private static boolean contains(tools.jackson.databind.JsonNode rows, String dossier) {
        for (var r : rows) if (r.path("dossierId").asString().equals(dossier)) return true;
        return false;
    }
}
