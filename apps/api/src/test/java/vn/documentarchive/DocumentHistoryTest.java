package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DocumentHistoryTest extends ApiTest {

    @Test
    void supervisorsSeeEverythingThatHappenedToADocument() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Dòng thời gian");
        String id = uploadPdf(staff, dossier, "Dong thoi gian", Map.of()).expect(200).json().path("document").path("id").asString();
        staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200);
        staff.get("/api/v1/documents/" + id + "/versions/1/content?download=true").expect(200);
        as("t.admin").get("/api/v1/documents/" + id + "/versions/1/content").expect(200);

        var history = as("t.supervisor").get("/api/v1/documents/" + id + "/history").expect(200).json();
        var actions = new ArrayList<String>();
        history.forEach(e -> actions.add(e.path("action").asString()));
        // Newest first, and the admin's view is included although the admin belongs to no branch.
        assertThat(actions).containsExactly("DOCUMENT_VIEWED", "DOCUMENT_DOWNLOADED", "DOCUMENT_VIEWED", "DOCUMENT_UPLOADED");
        assertThat(history.get(0).path("username").asString()).isEqualTo("t.admin");
        assertThat(history.get(3).path("displayName").asString()).isNotBlank();

        staff.get("/api/v1/documents/" + id + "/history").expect(403);
        as("t.supervisor.b").get("/api/v1/documents/" + id + "/history").expect(404);
    }
}
