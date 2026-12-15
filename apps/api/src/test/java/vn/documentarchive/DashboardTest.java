package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DashboardTest extends ApiTest {

    @Test
    void monthlyFiguresCoverTwelveMonths() {
        var staff = as("t.staff");
        var before = staff.get("/api/v1/dashboard").expect(200).json();
        String dossier = newDossier(staff, "Công ty Thống kê");
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"));
        String id = uploadPdf(staff, dossier, "Thong ke", Map.of("expiresOn", today.plusMonths(2).toString()))
                .expect(200).json().path("document").path("id").asString();
        staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200);
        var after = staff.get("/api/v1/dashboard").expect(200).json();

        var uploads = after.path("uploadsByMonth");
        assertThat(uploads.size()).isEqualTo(12);
        assertThat(uploads.get(11).path("month").asString()).isEqualTo(today.withDayOfMonth(1).toString());
        assertThat(uploads.get(11).path("count").asLong()).isEqualTo(before.path("uploadsByMonth").get(11).path("count").asLong() + 1);
        assertThat(after.path("openedByMonth").get(11).path("count").asLong())
                .isEqualTo(before.path("openedByMonth").get(11).path("count").asLong() + 1);

        var expiring = after.path("expiringByMonth");
        assertThat(expiring.get(0).path("month").asString()).isEqualTo(today.withDayOfMonth(1).toString());
        assertThat(expiring.get(2).path("count").asLong()).isEqualTo(before.path("expiringByMonth").get(2).path("count").asLong() + 1);
        assertThat(after.path("storedBytes").asLong()).isGreaterThan(before.path("storedBytes").asLong());

        // Without a branch scope the views are counted straight from the log.
        var all = as("t.admin").get("/api/v1/dashboard").expect(200).json();
        assertThat(all.path("openedByMonth").size()).isEqualTo(12);
        assertThat(all.path("openedByMonth").get(11).path("count").asLong())
                .isGreaterThanOrEqualTo(after.path("openedByMonth").get(11).path("count").asLong());
    }
}
