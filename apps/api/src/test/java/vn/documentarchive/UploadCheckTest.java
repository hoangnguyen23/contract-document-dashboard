package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class UploadCheckTest extends ApiTest {

    @Test
    void readsTheFileBeforeUploadToFillTheForm() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Điền sẵn");
        String path = "/api/v1/dossiers/" + dossier + "/documents/check";
        var check = staff.upload(path, "hop-dong.pdf", "application/pdf",
                pdf("So: 12/2026/HDTD Ha Noi, ngay 01 thang 02 nam 2026. MST: 0101234567. Hieu luc den 01/02/2027"), Map.of())
                .expect(200).json();
        assertThat(check.path("source").asString()).isEqualTo("PDF");
        var fields = check.path("fields");
        assertThat(fields.path("documentNumber").asString()).isEqualTo("12/2026/HDTD");
        assertThat(fields.path("issuedOn").asString()).isEqualTo("2026-02-01");
        assertThat(fields.path("expiresOn").asString()).isEqualTo("2027-02-01");
        assertThat(fields.path("taxCode").asString()).isEqualTo("0101234567");

        // Nothing is stored, and other branches cannot use a dossier they do not see.
        assertThat(jdbc.sql("select count(*) from documents where dossier_id = ?::uuid").param(dossier).query(Long.class).single()).isZero();
        as("t.staff.b").upload(path, "a.pdf", "application/pdf", pdf("x"), Map.of()).expect(404);
        staff.upload(path, "a.txt", "text/plain", "hello".getBytes(), Map.of()).expect(400);
    }
}
