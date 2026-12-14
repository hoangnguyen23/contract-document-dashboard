package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class PreferenceTest extends ApiTest {

    @Test
    void savedSearchesBelongToTheirOwner() {
        var staff = as("t.staff");
        String id = staff.post("/api/v1/saved-searches", Map.of("name", "  Hợp đồng sắp hết hạn ", "query", "?typeCode=HOP_DONG&expiry=EXPIRING"))
                .expect(200).text("id");
        // Saving again under the same name replaces the filters instead of adding a copy.
        staff.post("/api/v1/saved-searches", Map.of("name", "Hợp đồng sắp hết hạn", "query", "typeCode=HOP_DONG")).expect(200);
        var list = staff.get("/api/v1/saved-searches").expect(200).json();
        assertThat(list.size()).isEqualTo(1);
        assertThat(list.get(0).path("query").asString()).isEqualTo("typeCode=HOP_DONG");
        staff.post("/api/v1/saved-searches", Map.of("name", "", "query", "q=x")).expect(400);

        var other = as("t.staff.b");
        assertThat(other.get("/api/v1/saved-searches").json().size()).isZero();
        other.delete("/api/v1/saved-searches/" + id).expect(404);
        staff.delete("/api/v1/saved-searches/" + id).expect(204);
    }

    @Test
    void recentDocumentsFollowWhatTheUserOpened() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Gần đây");
        String first = uploadPdf(staff, dossier, "Mot", Map.of()).expect(200).json().path("document").path("id").asString();
        String second = uploadPdf(staff, dossier, "Hai", Map.of()).expect(200).json().path("document").path("id").asString();
        staff.get("/api/v1/documents/" + second + "/versions/1/content").expect(200);
        staff.get("/api/v1/documents/" + first + "/versions/1/content").expect(200);
        var recent = staff.get("/api/v1/documents/recent").expect(200).json();
        assertThat(recent.get(0).path("id").asString()).isEqualTo(first);
        assertThat(recent.get(1).path("id").asString()).isEqualTo(second);
        // Another user's history is their own; a deleted document drops out.
        assertThat(as("t.supervisor").get("/api/v1/documents/recent").json().valueStream()
                .map(d -> d.path("id").asString())).doesNotContain(first);
        jdbc.sql("update documents set deleted_at = now() where id = ?::uuid").param(first).update();
        assertThat(staff.get("/api/v1/documents/recent").json().get(0).path("id").asString()).isEqualTo(second);
    }
}
