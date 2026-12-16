package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class ConsistencyTest extends ApiTest {

    private List<String> codes(JsonNode report) {
        return report.path("findings").valueStream().map(f -> f.path("code").asString()).toList();
    }

    @Test
    void findsContradictionsBetweenDocuments() {
        var staff = as("t.staff");
        String taxCode = randomTaxCode();
        String customer = staff.post("/api/v1/customers", Map.of("name", "Cong ty Doi chieu", "taxCode", taxCode,
                "address", "So 12 Tran Hung Dao, Ha Noi")).expect(200).text("id");
        String dossier = staff.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "Vay von", "note", "")).expect(200).text("id");

        uploadPdf(staff, dossier, "Giay chung nhan dang ky doanh nghiep Ma so doanh nghiep: " + taxCode
                + " Dia chi tru so chinh: So 12 Tran Hung Dao, Ha Noi Von dieu le: 15.000.000.000 dong"
                + " Nguoi dai dien theo phap luat cua cong ty Ho va ten: TRAN THI BICH Chuc danh: Giam doc",
                Map.of("typeCode", "DKKD", "issuedOn", "2026-06-01")).expect(200);
        uploadPdf(staff, dossier, "Dieu le cong ty Von dieu le cua cong ty la 10.000.000.000 dong", Map.of("typeCode", "DIEU_LE")).expect(200);
        // Granted by the former director, before the representative changed; expired before the contract was signed.
        uploadPdf(staff, dossier, "Giay uy quyen BEN UY QUYEN Ong/Ba: Nguyen Van An - Chuc vu: Giam doc"
                + " BEN DUOC UY QUYEN Ong/Ba: Le Van Cuong - Chuc vu: Pho giam doc",
                Map.of("typeCode", "UY_QUYEN", "issuedOn", "2026-01-05", "expiresOn", "2026-06-30")).expect(200);
        uploadPdf(staff, dossier, "Hop dong tin dung Ben vay Nguoi dai dien: Ong/Ba Le Van Cuong - Chuc vu: Pho giam doc",
                Map.of("typeCode", "HOP_DONG", "issuedOn", "2026-08-01")).expect(200);
        uploadPdf(staff, dossier, "Bien ban hop Ma so thue: 0309999999", Map.of("typeCode", "BIEN_BAN")).expect(200);

        var report = staff.get("/api/v1/dossiers/" + dossier + "/consistency").expect(200).json();
        assertThat(report.path("facts").path("legalRepresentative").asString()).isEqualTo("Tran Thi Bich");
        assertThat(report.path("facts").path("charterCapital").asLong()).isEqualTo(15_000_000_000L);
        assertThat(codes(report)).contains("TAX_CODE_MISMATCH", "GRANTOR_NOT_REPRESENTATIVE", "CONTRACT_SIGNER_UNKNOWN",
                "POWER_OF_ATTORNEY_EXPIRED", "CAPITAL_MISMATCH").doesNotContain("ADDRESS_DIFFERS");
        // Errors first.
        assertThat(report.path("findings").get(0).path("severity").asString()).isEqualTo("ERROR");
        var grantor = report.path("findings").valueStream().filter(f -> f.path("code").asString().equals("GRANTOR_NOT_REPRESENTATIVE")).findFirst().orElseThrow();
        assertThat(grantor.path("message").asString()).contains("Nguyen Van An", "Tran Thi Bich", "đã thay đổi");
    }

    @Test
    void consistentDossierHasNoFindings() {
        var staff = as("t.staff");
        String taxCode = randomTaxCode();
        String customer = staff.post("/api/v1/customers", Map.of("name", "Cong ty Nhat quan", "taxCode", taxCode)).expect(200).text("id");
        String dossier = staff.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "Mo tai khoan", "note", "")).expect(200).text("id");
        uploadPdf(staff, dossier, "Giay chung nhan Ma so doanh nghiep: " + taxCode
                + " Nguoi dai dien theo phap luat Ho va ten: PHAM MINH DUC Gioi tinh: Nam", Map.of("typeCode", "DKKD")).expect(200);
        uploadPdf(staff, dossier, "Can cuoc cong dan Ho va ten: Pham Minh Duc", Map.of("typeCode", "GIAY_TO_NDD",
                "expiresOn", LocalDate.now().plusYears(3).toString())).expect(200);
        uploadPdf(staff, dossier, "Hop dong dich vu Dai dien: Ong Pham Minh Duc - Giam doc", Map.of("typeCode", "HOP_DONG")).expect(200);
        var report = staff.get("/api/v1/dossiers/" + dossier + "/consistency").expect(200).json();
        assertThat(codes(report)).isEmpty();
        assertThat(report.path("documentsChecked").asInt()).isEqualTo(3);
        as("t.staff.b").get("/api/v1/dossiers/" + dossier + "/consistency").expect(404);
    }
}
