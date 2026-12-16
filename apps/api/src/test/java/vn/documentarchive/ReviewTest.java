package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class ReviewTest extends ApiTest {

    @Test
    void sentBackDocumentBlocksConfirmationUntilFixed() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Rà soát");
        String document = uploadPdf(staff, dossier, "Anh mo", Map.of()).expect(200).json().path("document").path("id").asString();
        String review = "/api/v1/documents/" + document + "/review";

        staff.post(review, Map.of("status", "ACCEPTED")).expect(403);
        assertThat(supervisor.post(review, Map.of("status", "REJECTED")).expect(400).json().path("violations").get(0).path("path").asString()).isEqualTo("/note");
        var rejected = supervisor.post(review, Map.of("status", "REJECTED", "note", "Ảnh mờ, chụp lại trang 2")).expect(200)
                .json().path("document");
        assertThat(rejected.path("reviewStatus").asString()).isEqualTo("REJECTED");
        assertThat(rejected.path("reviewedByName").asString()).isEqualTo("Người dùng t.supervisor");

        // Staff find their to-do list through the search filter.
        var todo = staff.get("/api/v1/documents?review=REJECTED&dossierId=" + dossier).expect(200).json();
        assertThat(todo.path("total").asInt()).isEqualTo(1);
        assertThat(todo.path("items").get(0).path("reviewNote").asString()).contains("chụp lại");

        assertThat(supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(409).code())
                .isEqualTo("DOSSIER_HAS_REJECTED");
        assertThat(staff.get("/api/v1/dashboard").json().path("todo").path("rejectedDocuments").asInt()).isPositive();

        // A new version puts the document back to "not reviewed" and keeps the reason visible.
        staff.upload("/api/v1/documents/" + document + "/versions", "lai.pdf", "application/pdf", pdf("Anh ro"), Map.of()).expect(200);
        var fixed = staff.get("/api/v1/documents/" + document).json().path("document");
        assertThat(fixed.path("reviewStatus").asString()).isEqualTo("PENDING");
        assertThat(fixed.path("reviewNote").asString()).contains("chụp lại");

        supervisor.post(review, Map.of("status", "ACCEPTED")).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
        // Reviews happen while the dossier is being completed.
        assertThat(supervisor.post(review, Map.of("status", "REJECTED", "note", "x")).expect(409).code()).isEqualTo("DOSSIER_LOCKED");

        var history = supervisor.get("/api/v1/documents/" + document + "/history").json();
        assertThat(history.valueStream().filter(e -> e.path("action").asString().equals("DOCUMENT_REVIEWED")).count()).isEqualTo(2);
    }

    @Test
    void editingAcceptedDocumentNeedsReviewAgain() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Sửa sau duyệt");
        String document = uploadPdf(staff, dossier, "Da duyet", Map.of()).expect(200).json().path("document").path("id").asString();
        as("t.supervisor").post("/api/v1/documents/" + document + "/review", Map.of("status", "ACCEPTED")).expect(200);
        staff.put("/api/v1/documents/" + document, Map.of("typeCode", "HOP_DONG", "title", "Tên mới")).expect(200);
        var doc = staff.get("/api/v1/documents/" + document).json().path("document");
        assertThat(doc.path("reviewStatus").asString()).isEqualTo("PENDING");
        assertThat(doc.path("reviewNote").isNull()).isTrue();
    }

    @Test
    void supervisorsOfAnotherBranchCannotReview() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Rà soát chéo");
        String document = uploadPdf(staff, dossier, "Cheo", Map.of()).expect(200).json().path("document").path("id").asString();
        as("t.supervisor.b").post("/api/v1/documents/" + document + "/review", Map.of("status", "ACCEPTED")).expect(404);
    }
}
