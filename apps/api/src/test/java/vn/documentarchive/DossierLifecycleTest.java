package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Year;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DossierLifecycleTest extends ApiTest {

    @Test
    void dossierCodeFollowsBranchAndYear() {
        var staff = as("t.staff");
        String id = newDossier(staff, "Công ty Mã hồ sơ");
        assertThat(staff.get("/api/v1/dossiers/" + id).text("code")).matches("HS-TA-" + Year.now().getValue() + "-\\d{5}");
        assertThat(staff.get("/api/v1/dossiers/" + id).text("status")).isEqualTo("IN_PROGRESS");
    }

    @Test
    void fullLifecycleFollowsTheRules() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Vòng đời");
        String path = "/api/v1/dossiers/" + dossier + "/status";

        staff.post(path, Map.of("status", "COMPLETE")).expect(403);
        assertThat(supervisor.post(path, Map.of("status", "COMPLETE")).expect(409).code()).isEqualTo("DOSSIER_EMPTY");
        assertThat(supervisor.post(path, Map.of("status", "ARCHIVED")).expect(409).code()).isEqualTo("INVALID_TRANSITION");

        String document = uploadPdf(staff, dossier, "Hop dong vong doi", Map.of()).expect(200).json().path("document").path("id").asString();
        assertThat(supervisor.post(path, Map.of("status", "COMPLETE")).expect(200).text("status")).isEqualTo("COMPLETE");

        // A complete dossier is locked for document changes but its title can still be corrected.
        assertThat(uploadPdf(staff, dossier, "Bo sung", Map.of()).expect(409).code()).isEqualTo("DOSSIER_LOCKED");
        assertThat(staff.delete("/api/v1/documents/" + document).expect(409).code()).isEqualTo("DOSSIER_LOCKED");
        staff.put("/api/v1/dossiers/" + dossier, Map.of("title", "Tên đã sửa", "note", "")).expect(200);

        supervisor.post(path, Map.of("status", "IN_PROGRESS")).expect(200);
        uploadPdf(staff, dossier, "Bo sung sau khi mo lai", Map.of()).expect(200);
        supervisor.post(path, Map.of("status", "COMPLETE")).expect(200);
        var archived = supervisor.post(path, Map.of("status", "ARCHIVED")).expect(200).json();
        assertThat(archived.path("archivedAt").isNull()).isFalse();

        assertThat(supervisor.post(path, Map.of("status", "IN_PROGRESS")).expect(409).code()).isEqualTo("INVALID_TRANSITION");
        assertThat(staff.put("/api/v1/dossiers/" + dossier, Map.of("title", "Không sửa được", "note", "")).expect(409).code())
                .isEqualTo("DOSSIER_ARCHIVED");
        staff.get("/api/v1/documents/" + document).expect(200);
    }

    @Test
    void cannotCompleteWhileAFileIsStillBeingScanned() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Đang quét");
        String document = uploadPdf(staff, dossier, "Dang quet", Map.of()).expect(200).json().path("document").path("id").asString();
        jdbc.sql("update document_versions set scan_status = 'PENDING' where document_id = ?::uuid").param(document).update();
        assertThat(as("t.supervisor").post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(409).code())
                .isEqualTo("DOSSIER_NOT_CLEAN");
        assertThat(staff.get("/api/v1/documents/" + document + "/versions/1/content").expect(409).code()).isEqualTo("FILE_SCANNING");
    }

    @Test
    void supervisorsOfAnotherBranchCannotTouchTheDossier() {
        String dossier = newDossier(as("t.staff"), "Công ty Khác chi nhánh");
        as("t.supervisor.b").post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(404);
    }
}
