package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class PaperTest extends ApiTest {
    @Test
    void aPaperFolderIsFiledLentAndReturned() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String code = "K" + System.nanoTime() % 1_000_000;

        staff.post("/api/v1/storage-locations", Map.of("code", code, "name", "Kho tầng 2 – Tủ A – Ngăn 1", "capacity", 1)).expect(403);
        String location = supervisor.post("/api/v1/storage-locations", Map.of("code", code, "name", "Kho tầng 2 – Tủ A – Ngăn 1", "capacity", 1))
                .expect(200).json().path("id").asString();
        assertThat(supervisor.post("/api/v1/storage-locations", Map.of("code", code, "name", "Trùng")).expect(400).json()
                .path("violations").get(0).path("path").asString()).isEqualTo("/code");

        String dossier = newDossier(staff, "Công ty Hồ Sơ Giấy");
        String paper = "/api/v1/dossiers/" + dossier + "/paper";
        assertThat(staff.post("/api/v1/dossiers/" + dossier + "/loans", loan("Nguyễn Kiểm Tra", LocalDate.now().plusDays(3))).expect(409).code())
                .isEqualTo("NO_LOCATION");

        var filed = staff.put("/api/v1/dossiers/" + dossier + "/location", Map.of("locationId", location)).expect(200).json();
        assertThat(filed.path("location").path("code").asString()).isEqualTo(code);
        // The location holds one folder only.
        String other = newDossier(staff, "Công ty Hồ Sơ Giấy Khác");
        assertThat(staff.put("/api/v1/dossiers/" + other + "/location", Map.of("locationId", location)).expect(409).code()).isEqualTo("LOCATION_FULL");
        // Another branch cannot file into this branch's store room.
        as("t.staff.b").put("/api/v1/dossiers/" + dossier + "/location", Map.of("locationId", location)).expect(404);

        assertThat(staff.post("/api/v1/dossiers/" + dossier + "/loans", loan("Nguyễn Kiểm Tra", LocalDate.now().minusDays(1))).expect(400).json()
                .path("violations").get(0).path("path").asString()).isEqualTo("/dueOn");
        var lent = staff.post("/api/v1/dossiers/" + dossier + "/loans", loan("Nguyễn Kiểm Tra", LocalDate.now().plusDays(3))).expect(200).json();
        String loanId = lent.path("currentLoan").path("id").asString();
        assertThat(lent.path("currentLoan").path("overdue").asBoolean()).isFalse();
        assertThat(staff.post("/api/v1/dossiers/" + dossier + "/loans", loan("Người khác", LocalDate.now().plusDays(3))).expect(409).code())
                .isEqualTo("DOSSIER_LENT");

        // Past its due date it is overdue and shows on the home page.
        jdbc.sql("update dossier_loans set due_on = current_date - 2 where id = ?::uuid").param(loanId).update();
        boolean listed = false;
        for (var l : staff.get("/api/v1/loans?status=overdue").expect(200).json()) listed |= l.path("id").asString().equals(loanId);
        assertThat(listed).isTrue();
        assertThat(staff.get("/api/v1/dashboard").expect(200).json().path("todo").path("overdueLoans").asLong()).isPositive();
        for (var l : as("t.staff.b").get("/api/v1/loans?status=overdue").expect(200).json()) assertThat(l.path("id").asString()).isNotEqualTo(loanId);

        var back = staff.post("/api/v1/loans/" + loanId + "/return", Map.of("note", "Đủ 12 tờ")).expect(200).json();
        assertThat(back.path("currentLoan").isNull()).isTrue();
        assertThat(back.path("history").get(0).path("returnNote").asString()).isEqualTo("Đủ 12 tờ");
        assertThat(staff.post("/api/v1/loans/" + loanId + "/return", Map.of()).expect(409).code()).isEqualTo("LOAN_RETURNED");
        assertThat(staff.get(paper).expect(200).json().path("history")).hasSize(1);

        boolean logged = false;
        for (var e : as("t.admin").get("/api/v1/audit-logs?targetId=" + dossier).expect(200).json().path("items"))
            logged |= e.path("action").asString().equals("DOSSIER_RETURNED");
        assertThat(logged).isTrue();
    }

    private static Map<String, Object> loan(String borrower, LocalDate due) {
        var body = new HashMap<String, Object>();
        body.put("borrowerName", borrower);
        body.put("borrowerUnit", "Phòng Kiểm toán nội bộ");
        body.put("purpose", "Kiểm toán hồ sơ tín dụng");
        body.put("dueOn", due.toString());
        return body;
    }
}
