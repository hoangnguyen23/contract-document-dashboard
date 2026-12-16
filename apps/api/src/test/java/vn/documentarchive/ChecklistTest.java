package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ChecklistTest extends ApiTest {

    private String typedDossier(ApiClient client, String name, String type) {
        String customer = client.post("/api/v1/customers", Map.of("name", name, "taxCode", randomTaxCode())).expect(200).text("id");
        return client.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "Hồ sơ " + name, "note", "", "typeCode", type))
                .expect(200).text("id");
    }

    @Test
    void checklistShowsWhatIsMissingAndBlocksConfirmation() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = typedDossier(staff, "Công ty Danh mục", "MO_TAI_KHOAN");
        var created = staff.get("/api/v1/dossiers/" + dossier).expect(200).json();
        assertThat(created.path("typeCode").asString()).isEqualTo("MO_TAI_KHOAN");
        assertThat(created.path("requiredTotal").asInt()).isEqualTo(3);
        assertThat(created.path("requiredMet").asInt()).isZero();

        uploadPdf(staff, dossier, "De nghi mo tai khoan", Map.of("typeCode", "DE_NGHI_DICH_VU")).expect(200);
        uploadPdf(staff, dossier, "Dang ky kinh doanh", Map.of("typeCode", "DKKD")).expect(200);
        var checklist = staff.get("/api/v1/dossiers/" + dossier + "/checklist").expect(200).json();
        assertThat(checklist.path("requiredMet").asInt()).isEqualTo(2);
        assertThat(checklist.path("percent").asInt()).isEqualTo(66);
        var missing = checklist.path("items").valueStream().filter(i -> i.path("status").asString().equals("MISSING")
                && i.path("required").asBoolean()).map(i -> i.path("documentTypeCode").asString()).toList();
        assertThat(missing).containsExactly("GIAY_TO_NDD");

        var refused = supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(409);
        assertThat(refused.code()).isEqualTo("DOSSIER_INCOMPLETE");
        assertThat(refused.json().path("detail").asString()).contains("Giấy tờ người đại diện");

        // An expired ID card does not count.
        uploadPdf(staff, dossier, "Can cuoc", Map.of("typeCode", "GIAY_TO_NDD", "expiresOn", LocalDate.now().minusDays(1).toString())).expect(200);
        var item = staff.get("/api/v1/dossiers/" + dossier + "/checklist").json().path("items").valueStream()
                .filter(i -> i.path("documentTypeCode").asString().equals("GIAY_TO_NDD")).findFirst().orElseThrow();
        assertThat(item.path("status").asString()).isEqualTo("EXPIRED");
        assertThat(supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(409).code())
                .isEqualTo("DOSSIER_INCOMPLETE");

        uploadPdf(staff, dossier, "Can cuoc moi", Map.of("typeCode", "GIAY_TO_NDD", "expiresOn", LocalDate.now().plusYears(5).toString())).expect(200);
        assertThat(staff.get("/api/v1/dossiers/" + dossier).json().path("requiredMet").asInt()).isEqualTo(3);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
    }

    @Test
    void dossiersWithoutATypeKeepTheOldRules() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Không loại");
        uploadPdf(staff, dossier, "Bat ky", Map.of()).expect(200);
        var checklist = staff.get("/api/v1/dossiers/" + dossier + "/checklist").expect(200).json();
        assertThat(checklist.path("dossierTypeCode").isNull()).isTrue();
        assertThat(checklist.path("extras").get(0).path("documentTypeCode").asString()).isEqualTo("HOP_DONG");
        as("t.supervisor").post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
    }

    @Test
    void typeIsFixedOnceConfirmedAndUnknownTypesAreRefused() {
        var staff = as("t.staff");
        String customer = staff.post("/api/v1/customers", Map.of("name", "Công ty Loại sai", "taxCode", randomTaxCode())).expect(200).text("id");
        staff.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "X", "note", "", "typeCode", "KHONG_CO")).expect(400);
        String dossier = typedDossier(staff, "Công ty Đổi loại", "THAY_DOI_THONG_TIN");
        staff.put("/api/v1/dossiers/" + dossier, Map.of("title", "Đổi loại", "note", "", "typeCode", "VAY_VON")).expect(200);
        assertThat(staff.get("/api/v1/dossiers/" + dossier).json().path("requiredTotal").asInt()).isEqualTo(8);
        assertThat(staff.get("/api/v1/dossiers?typeCode=VAY_VON&size=100").json().path("items").valueStream()
                .anyMatch(d -> d.path("id").asString().equals(dossier))).isTrue();
    }

    @Test
    void onlyAdminsManageDossierTypes() {
        var body = Map.of("code", "TEST_CHECKLIST", "name", "Loại thử", "requirements",
                List.of(Map.of("documentTypeCode", "DKKD", "required", true), Map.of("documentTypeCode", "UY_QUYEN", "required", false)));
        as("t.supervisor").post("/api/v1/dossier-types", body).expect(403);
        var admin = as("t.admin");
        if (admin.get("/api/v1/dossier-types").json().valueStream().noneMatch(t -> t.path("code").asString().equals("TEST_CHECKLIST")))
            admin.post("/api/v1/dossier-types", body).expect(200);
        var saved = admin.put("/api/v1/dossier-types/TEST_CHECKLIST", Map.of("name", "Loại thử", "requirements",
                List.of(Map.of("documentTypeCode", "DKKD"), Map.of("documentTypeCode", "DKKD")))).expect(400);
        assertThat(saved.json().path("detail").asString()).contains("một dòng");
        var listed = admin.get("/api/v1/dossier-types").json().valueStream()
                .filter(t -> t.path("code").asString().equals("TEST_CHECKLIST")).findFirst().orElseThrow();
        assertThat(listed.path("requirements").size()).isEqualTo(2);
    }
}
