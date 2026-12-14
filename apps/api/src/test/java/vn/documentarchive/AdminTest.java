package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AdminTest extends ApiTest {

    @Test
    void onlyAdminsManageUsersBranchesAndTypes() {
        var staff = as("t.staff");
        staff.get("/api/v1/users").expect(403);
        staff.post("/api/v1/branches", Map.of("code", "ZZ", "name", "Không được")).expect(403);
        staff.post("/api/v1/document-types", Map.of("code", "ZZ", "name", "Không được")).expect(403);
        as("t.supervisor").get("/api/v1/users").expect(403);
        as("t.admin").get("/api/v1/users").expect(200);
    }

    @Test
    void staffMustBelongToAnActiveBranch() {
        var admin = as("t.admin");
        var body = new HashMap<String, Object>(Map.of("username", "t.no.branch", "displayName", "Không chi nhánh",
                "email", "", "role", "STAFF", "password", PASSWORD));
        assertThat(admin.post("/api/v1/users", body).expect(400).json().path("detail").asString()).contains("chi nhánh");
        String closed = jdbc.sql("insert into branches (code, name, active) values ('TZ' || floor(random() * 100000)::int, 'Đã đóng', false) returning id")
                .query(String.class).single();
        body.put("branchId", closed);
        assertThat(admin.post("/api/v1/users", body).expect(400).json().path("detail").asString()).contains("ngừng hoạt động");
    }

    @Test
    void adminsCannotLockThemselves() {
        var admin = as("t.admin");
        String id = admin.get("/api/v1/session").json().path("user").path("id").asString();
        var body = new HashMap<String, Object>(Map.of("displayName", "Quản trị", "email", "", "role", "ADMIN", "active", false));
        admin.put("/api/v1/users/" + id, body).expect(400);
    }

    @Test
    void retiredDocumentTypesCannotBeChosenForNewUploads() {
        var admin = as("t.admin");
        String code = "T_" + System.nanoTime() % 100000;
        admin.post("/api/v1/document-types", Map.of("code", code, "name", "Loại tạm", "description", "", "hasExpiry", false, "sortOrder", 900))
                .expect(200);
        admin.put("/api/v1/document-types/" + code, Map.of("name", "Loại tạm", "description", "", "hasExpiry", false, "active", false, "sortOrder", 900))
                .expect(200);
        var staff = as("t.staff");
        assertThat(uploadPdf(staff, newDossier(staff, "Công ty Loại ngừng"), "Loai ngung", Map.of("typeCode", code)).expect(400)
                .json().path("detail").asString()).contains("ngừng sử dụng");
    }
}
