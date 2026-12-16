package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class AccessAlertTest extends ApiTest {

    private JsonNode alertFor(ApiClient client, String username, String rule) {
        return client.get("/api/v1/access-alerts?size=100").expect(200).json().path("items").valueStream()
                .filter(a -> a.path("username").asString().equals(username) && a.path("ruleCode").asString().equals(rule))
                .findFirst().orElse(null);
    }

    @Test
    void manyViewsInAShortTimeRaiseAnAlertForTheBranchSupervisor() {
        String username = "t.alert." + UUID.randomUUID().toString().substring(0, 6);
        var admin = as("t.admin");
        admin.post("/api/v1/users", Map.of("username", username, "displayName", "Người xem nhiều", "role", "STAFF",
                "branchId", branchA.toString(), "password", PASSWORD)).expect(200);
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Cảnh báo");
        String id = uploadPdf(staff, dossier, "Bi mat", Map.of()).expect(200).json().path("document").path("id").asString();

        // A day-long window keeps the test independent of the hour it runs in.
        var rule = admin.get("/api/v1/access-alert-rules").json().valueStream().filter(r -> r.path("code").asString().equals("BULK_ACCESS")).findFirst().orElseThrow();
        admin.put("/api/v1/access-alert-rules/BULK_ACCESS", Map.of("windowMinutes", 1440)).expect(200);
        try {
            var viewer = as(username);
            for (int i = 0; i < rule.path("threshold").asInt(); i++) viewer.get("/api/v1/documents/" + id + "/versions/1/content").expect(200);
            viewer.get("/api/v1/access-alerts").expect(403);

            var supervisor = as("t.supervisor");
            supervisor.post("/api/v1/access-alerts/scan", Map.of()).expect(200);
            var alert = alertFor(supervisor, username, "BULK_ACCESS");
            assertThat(alert).isNotNull();
            assertThat(alert.path("eventCount").asInt()).isEqualTo(rule.path("threshold").asInt());
            assertThat(alert.path("branchCode").asString()).isEqualTo("TA");
            assertThat(alertFor(as("t.supervisor.b"), username, "BULK_ACCESS")).isNull();
            assertThat(supervisor.get("/api/v1/dashboard").json().path("todo").path("openAlerts").asInt()).isPositive();

            // More views update the same open alert instead of adding another.
            viewer.get("/api/v1/documents/" + id + "/versions/1/content").expect(200);
            supervisor.post("/api/v1/access-alerts/scan", Map.of()).expect(200);
            assertThat(alertFor(supervisor, username, "BULK_ACCESS").path("eventCount").asInt()).isEqualTo(rule.path("threshold").asInt() + 1);

            String path = "/api/v1/access-alerts/" + alert.path("id").asString() + "/resolve";
            supervisor.post(path, Map.of("status", "RESOLVED")).expect(400);
            var closed = supervisor.post(path, Map.of("status", "DISMISSED", "note", "Đối chiếu hồ sơ theo yêu cầu kiểm toán")).expect(200).json();
            assertThat(closed.path("status").asString()).isEqualTo("DISMISSED");
            assertThat(closed.path("resolvedByName").asString()).isEqualTo("Người dùng t.supervisor");
            assertThat(supervisor.post(path, Map.of("status", "RESOLVED", "note", "x")).expect(409).code()).isEqualTo("ALERT_CLOSED");
        } finally {
            admin.put("/api/v1/access-alert-rules/BULK_ACCESS", Map.of("windowMinutes", rule.path("windowMinutes").asInt())).expect(200);
        }
    }

    @Test
    void nightTimeAccessIsFlagged() {
        String username = "t.night." + UUID.randomUUID().toString().substring(0, 6);
        as("t.admin").post("/api/v1/users", Map.of("username", username, "displayName", "Người xem đêm", "role", "STAFF",
                "branchId", branchA.toString(), "password", PASSWORD)).expect(200);
        for (int i = 0; i < 3; i++) {
            jdbc.sql("""
                    insert into audit_logs (at, username, branch_id, action, target_type, target_id, detail)
                    values ((date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') - interval '1 hour' + make_interval(mins => ?)) at time zone 'Asia/Ho_Chi_Minh',
                      ?, ?, 'DOCUMENT_VIEWED', 'DOCUMENT', ?, 'xem lúc 23 giờ')""")
                    .params(i, username, branchA, UUID.randomUUID().toString()).update();
        }
        var supervisor = as("t.supervisor");
        supervisor.post("/api/v1/access-alerts/scan", Map.of()).expect(200);
        assertThat(alertFor(supervisor, username, "OFF_HOURS")).isNotNull();
    }

    @Test
    void onlyAdminsChangeRules() {
        as("t.supervisor").put("/api/v1/access-alert-rules/OFF_HOURS", Map.of("threshold", 1)).expect(403);
        as("t.admin").put("/api/v1/access-alert-rules/OFF_HOURS", Map.of("windowMinutes", 2)).expect(400);
        assertThat(as("t.supervisor").get("/api/v1/access-alert-rules").expect(200).json().size()).isEqualTo(5);
    }
}
