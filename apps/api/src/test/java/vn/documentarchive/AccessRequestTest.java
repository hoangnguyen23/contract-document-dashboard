package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class AccessRequestTest extends ApiTest {

    @Test
    void approvedRequestOpensOneDossierReadOnlyUntilRevoked() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Xem liên chi nhánh");
        String code = staff.get("/api/v1/dossiers/" + dossier).text("code");
        String doc = uploadPdf(staff, dossier, "Hop dong lien chi nhanh", Map.of()).expect(200).json().path("document").path("id").asString();
        String other = newDossier(staff, "Công ty Không xin");

        var outsider = as("t.staff.b");
        outsider.get("/api/v1/dossiers/" + dossier).expect(404);
        outsider.post("/api/v1/access-requests", Map.of("dossierCode", code, "reason", "ngắn", "hours", 4)).expect(400);
        outsider.post("/api/v1/access-requests", Map.of("dossierCode", "HS-KHONG-CO", "reason", "Khách hàng giao dịch tại chi nhánh B", "hours", 4)).expect(404);
        String request = outsider.post("/api/v1/access-requests", Map.of("dossierCode", code.toLowerCase(),
                "reason", "Khách hàng đến giao dịch tại chi nhánh TP.HCM", "hours", 4)).expect(200).text("id");
        assertThat(outsider.post("/api/v1/access-requests", Map.of("dossierCode", code, "reason", "Khách hàng đến giao dịch lần hai", "hours", 4))
                .expect(409).code()).isEqualTo("ACCESS_ALREADY_REQUESTED");
        outsider.get("/api/v1/dossiers/" + dossier).expect(404);

        // Only the dossier's branch decides.
        as("t.supervisor.b").post("/api/v1/access-requests/" + request + "/decide", Map.of("approve", true)).expect(404);
        var supervisor = as("t.supervisor");
        assertThat(supervisor.get("/api/v1/dashboard").json().path("todo").path("pendingAccessRequests").asInt()).isPositive();
        var incoming = supervisor.get("/api/v1/access-requests?scope=incoming").expect(200).json();
        assertThat(incoming.valueStream().anyMatch(r -> r.path("id").asString().equals(request))).isTrue();
        var approved = supervisor.post("/api/v1/access-requests/" + request + "/decide", Map.of("approve", true, "note", "Đồng ý")).expect(200).json();
        assertThat(approved.path("active").asBoolean()).isTrue();
        assertThat(approved.path("expiresAt").isNull()).isFalse();

        // Read-only access to that dossier and its documents, nothing else.
        outsider.get("/api/v1/dossiers/" + dossier).expect(200);
        assertThat(outsider.get("/api/v1/documents?dossierId=" + dossier).json().path("total").asInt()).isEqualTo(1);
        outsider.get("/api/v1/documents/" + doc + "/versions/1/content").expect(200);
        outsider.get("/api/v1/dossiers/" + dossier + "/checklist").expect(200);
        outsider.get("/api/v1/dossiers/" + other).expect(404);
        uploadPdf(outsider, dossier, "Them trai phep", Map.of()).expect(404);
        outsider.put("/api/v1/dossiers/" + dossier, Map.of("title", "Sửa trái phép", "note", "")).expect(404);
        outsider.delete("/api/v1/documents/" + doc).expect(404);
        outsider.get("/api/v1/dossiers/" + dossier + "/export.zip").expect(404);

        outsider.post("/api/v1/access-requests/" + request + "/revoke", Map.of()).expect(200);
        outsider.get("/api/v1/dossiers/" + dossier).expect(404);
        var log = as("t.admin").get("/api/v1/audit-logs?targetId=" + dossier).json().path("items");
        assertThat(log.valueStream().map(e -> e.path("action").asString())).contains("ACCESS_REQUESTED", "ACCESS_APPROVED", "ACCESS_REVOKED");
    }

    @Test
    void rejectionNeedsAReasonAndNobodyApprovesTheirOwnRequest() {
        String dossier = newDossier(as("t.staff.b"), "Công ty Từ chối");
        String code = as("t.staff.b").get("/api/v1/dossiers/" + dossier).text("code");
        var requester = as("t.supervisor");
        String request = requester.post("/api/v1/access-requests", Map.of("dossierCode", code, "reason", "Kiểm tra chéo hồ sơ vay vốn")).expect(200).text("id");
        requester.post("/api/v1/access-requests/" + request + "/decide", Map.of("approve", true)).expect(404);
        var decider = as("t.supervisor.b");
        decider.post("/api/v1/access-requests/" + request + "/decide", Map.of("approve", false)).expect(400);
        assertThat(decider.post("/api/v1/access-requests/" + request + "/decide", Map.of("approve", false, "note", "Không đủ căn cứ"))
                .expect(200).text("status")).isEqualTo("REJECTED");
        requester.get("/api/v1/dossiers/" + dossier).expect(404);
        assertThat(requester.get("/api/v1/access-requests").json().get(0).path("decisionNote").asString()).isEqualTo("Không đủ căn cứ");
    }
}
