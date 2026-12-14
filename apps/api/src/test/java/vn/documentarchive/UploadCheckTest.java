package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Map;
import org.junit.jupiter.api.Test;

class UploadCheckTest extends ApiTest {

    @Test
    void readsTheFileBeforeUploadToFillTheForm() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Điền sẵn");
        String path = "/api/v1/dossiers/" + dossier + "/documents/check";
        var check = staff.upload(path, "hop-dong.pdf", "application/pdf",
                pdf("So: 12/2026/HDTD Ha Noi, ngay 01 thang 02 nam 2026. Hieu luc den 01/02/2027"), Map.of())
                .expect(200).json();
        assertThat(check.path("source").asString()).isEqualTo("PDF");
        var fields = check.path("fields");
        assertThat(fields.path("documentNumber").asString()).isEqualTo("12/2026/HDTD");
        assertThat(fields.path("issuedOn").asString()).isEqualTo("2026-02-01");
        assertThat(fields.path("expiresOn").asString()).isEqualTo("2027-02-01");
        assertThat(check.path("warnings").size()).isZero();

        // Nothing is stored, and other branches cannot use a dossier they do not see.
        assertThat(jdbc.sql("select count(*) from documents where dossier_id = ?::uuid").param(dossier).query(Long.class).single()).isZero();
        as("t.staff.b").upload(path, "a.pdf", "application/pdf", pdf("x"), Map.of()).expect(404);
        staff.upload(path, "a.txt", "text/plain", "hello".getBytes(), Map.of()).expect(400);
    }

    @Test
    void warnsWhenTheFileDoesNotFitTheDossier() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty TNHH Cảnh Báo Lệch");
        String tax = jdbc.sql("select c.tax_code from dossiers d join customers c on c.id = d.customer_id where d.id = ?::uuid")
                .param(dossier).query(String.class).single();
        String path = "/api/v1/dossiers/" + dossier + "/documents/check";

        assertThat(codes(staff.upload(path, "a.pdf", "application/pdf", pdf("Ma so thue: 0100000001 Cong ty khac"), Map.of())
                .expect(200).json())).containsExactly("TAX_CODE_MISMATCH");
        assertThat(codes(staff.upload(path, "b.pdf", "application/pdf", pdf("Ma so thue: " + tax + "-002"), Map.of())
                .expect(200).json())).isEmpty();
        assertThat(codes(staff.upload(path, "c.pdf", "application/pdf",
                pdf("Ten doanh nghiep: CONG TY CO PHAN HOAN TOAN KHAC NHAU"), Map.of()).expect(200).json()))
                .containsExactly("COMPANY_MISMATCH");
        assertThat(codes(staff.upload(path, "d.pdf", "application/pdf",
                pdf("Ben vay: CONG TY CANH BAO LECH, dia chi Ha Noi"), Map.of()).expect(200).json())).isEmpty();

        // The same bytes uploaded again are flagged, but only to people who can see the first copy.
        byte[] file = pdf("Ban sao trung lap 4711");
        assertThat(codes(staff.upload(path, "e.pdf", "application/pdf", file, Map.of()).expect(200).json())).isEmpty();
        staff.upload("/api/v1/dossiers/" + dossier + "/documents", "e.pdf", "application/pdf", file, Map.of("typeCode", "HOP_DONG"))
                .expect(200);
        var again = staff.upload(path, "e2.pdf", "application/pdf", file, Map.of()).expect(200).json();
        assertThat(codes(again)).containsExactly("DUPLICATE_FILE");
        assertThat(again.path("warnings").get(0).path("message").asString()).contains("trong hồ sơ HS-");

        var other = as("t.staff.b");
        String otherDossier = newDossier(other, "Công ty Chi nhánh khác");
        assertThat(codes(other.upload("/api/v1/dossiers/" + otherDossier + "/documents/check", "e.pdf", "application/pdf", file,
                Map.of()).expect(200).json())).isEmpty();
    }

    private static java.util.List<String> codes(tools.jackson.databind.JsonNode check) {
        var out = new ArrayList<String>();
        check.path("warnings").forEach(w -> out.add(w.path("code").asString()));
        return out;
    }
}
