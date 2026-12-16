package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;

class LegalDocumentsTest extends ApiTest {

    @Test
    void sharedPapersAreLinkedCountedAndTracked() throws Exception {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String customer = staff.post("/api/v1/customers", Map.of("name", "Công ty Pháp lý chung", "taxCode", randomTaxCode())).expect(200).text("id");
        var legal = staff.get("/api/v1/customers/" + customer + "/legal").expect(200).json();
        assertThat(legal.path("kind").asString()).isEqualTo("LEGAL");
        assertThat(legal.path("code").asString()).startsWith("PL-");
        // Opening it again returns the same dossier.
        assertThat(staff.get("/api/v1/customers/" + customer + "/legal").text("id")).isEqualTo(legal.path("id").asString());
        String legalId = legal.path("id").asString();

        String registration = uploadPdf(staff, legalId, "Dang ky kinh doanh", Map.of("typeCode", "DKKD")).expect(200)
                .json().path("document").path("id").asString();
        uploadPdf(staff, legalId, "Can cuoc", Map.of("typeCode", "GIAY_TO_NDD")).expect(200);

        String dossier = staff.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "Mở tài khoản", "note", "",
                "typeCode", "MO_TAI_KHOAN")).expect(200).text("id");
        uploadPdf(staff, dossier, "De nghi", Map.of("typeCode", "DE_NGHI_DICH_VU")).expect(200);
        staff.post("/api/v1/dossiers/" + dossier + "/links", Map.of("documentId", registration)).expect(200);
        assertThat(staff.get("/api/v1/dossiers/" + dossier).json().path("requiredMet").asInt()).isEqualTo(2);

        // Only the customer's own legal papers can be linked.
        String other = newDossier(staff, "Công ty Khác");
        String foreign = uploadPdf(staff, other, "Khac", Map.of("typeCode", "DKKD")).expect(200).json().path("document").path("id").asString();
        staff.post("/api/v1/dossiers/" + dossier + "/links", Map.of("documentId", foreign)).expect(400);

        String card = staff.get("/api/v1/documents?dossierId=" + legalId + "&typeCode=GIAY_TO_NDD").json().path("items").get(0).path("id").asString();
        staff.post("/api/v1/dossiers/" + dossier + "/links", Map.of("documentId", card)).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
        staff.post("/api/v1/dossiers/" + dossier + "/links", Map.of("documentId", card)).expect(409);

        // The ZIP holds the linked papers too.
        var zip = staff.get("/api/v1/dossiers/" + dossier + "/export.zip").expect(200);
        int files = 0;
        try (var in = new ZipInputStream(new java.io.ByteArrayInputStream(zip.body()))) {
            while (in.getNextEntry() != null) files++;
        }
        assertThat(files).isEqualTo(4);

        // A newer registration shows up as newer than what was checked; the legal dossier stays editable.
        staff.upload("/api/v1/documents/" + registration + "/versions", "moi.pdf", "application/pdf", pdf("Dang ky moi"), Map.of()).expect(200);
        var link = staff.get("/api/v1/dossiers/" + dossier + "/links").json().valueStream()
                .filter(l -> l.path("documentId").asString().equals(registration)).findFirst().orElseThrow();
        assertThat(link.path("linkedVersion").asInt()).isEqualTo(1);
        assertThat(link.path("newerVersion").asBoolean()).isTrue();
        var usages = staff.get("/api/v1/documents/" + registration + "/usages").expect(200).json();
        assertThat(usages.get(0).path("dossierId").asString()).isEqualTo(dossier);

        assertThat(supervisor.post("/api/v1/dossiers/" + legalId + "/status", Map.of("status", "COMPLETE")).expect(409).code())
                .isEqualTo("LEGAL_DOSSIER");
        // Legal dossiers are not listed with business dossiers.
        assertThat(staff.get("/api/v1/dossiers?customerId=" + customer).json().path("total").asInt()).isEqualTo(1);
        as("t.staff.b").get("/api/v1/customers/" + customer + "/legal").expect(404);
    }

    @Test
    void unlinkingRemovesThePaper() {
        var staff = as("t.staff");
        String customer = staff.post("/api/v1/customers", Map.of("name", "Công ty Bỏ liên kết", "taxCode", randomTaxCode())).expect(200).text("id");
        String legalId = staff.get("/api/v1/customers/" + customer + "/legal").text("id");
        String paper = uploadPdf(staff, legalId, "Dieu le", Map.of("typeCode", "DIEU_LE")).expect(200).json().path("document").path("id").asString();
        String dossier = staff.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "X", "note", "")).expect(200).text("id");
        staff.post("/api/v1/dossiers/" + dossier + "/links", Map.of("documentId", paper)).expect(200);
        staff.delete("/api/v1/dossiers/" + dossier + "/links/" + paper).expect(204);
        staff.delete("/api/v1/dossiers/" + dossier + "/links/" + paper).expect(404);
        assertThat(staff.get("/api/v1/dossiers/" + dossier + "/links").json().size()).isZero();
    }
}
