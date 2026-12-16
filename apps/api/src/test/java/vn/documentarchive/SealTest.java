package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import vn.documentarchive.document.BlobStore;
import vn.documentarchive.document.SignatureInspector;

class SealTest extends ApiTest {
    @Autowired
    BlobStore blobs;

    @Test
    void archivingSealsTheDossierAndTheCheckCatchesAChangedFile() throws Exception {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Niêm Phong");
        String document = uploadPdf(staff, dossier, "Hop dong niem phong", Map.of()).expect(200).json().path("document").path("id").asString();
        uploadPdf(staff, dossier, "Phu luc niem phong", Map.of()).expect(200);
        String seal = "/api/v1/dossiers/" + dossier + "/seal";

        assertThat(staff.get(seal).expect(200).json().path("sealed").asBoolean()).isFalse();
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "ARCHIVED")).expect(200);

        var info = staff.get(seal).expect(200).json();
        assertThat(info.path("sealed").asBoolean()).isTrue();
        assertThat(info.path("documentCount").asInt()).isEqualTo(2);
        assertThat(info.path("sealedByName").asString()).isNotBlank();

        // The record is a signed PDF that names the dossier and prints the manifest hash.
        byte[] pdf = staff.get(seal + "/record.pdf").expect(200).body();
        var signatures = SignatureInspector.inspect(pdf);
        assertThat(signatures).hasSize(1);
        assertThat(signatures.get(0).status()).isEqualTo(SignatureInspector.Status.VALID);
        try (var doc = Loader.loadPDF(pdf)) {
            String text = new PDFTextStripper().getText(doc);
            assertThat(text).contains("BIÊN BẢN NIÊM PHONG").contains("Công ty Niêm Phong");
            assertThat(text.replaceAll("\\s", "")).contains(info.path("manifestSha256").asString());
        }

        var ok = staff.post(seal + "/verify", Map.of()).expect(200).json();
        assertThat(ok.path("valid").asBoolean()).isTrue();
        assertThat(ok.path("signatureStatus").asString()).isEqualTo("VALID");
        assertThat(ok.path("auditEntryIntact").asBoolean()).isTrue();
        assertThat(ok.path("files")).hasSize(2);

        // Someone replaces a stored file behind the application's back.
        UUID versionId = jdbc.sql("select id from document_versions where document_id = ?::uuid").param(document).query(UUID.class).single();
        blobs.write(versionId, pdf("Hop dong da bi thay"));
        var broken = staff.post(seal + "/verify", Map.of()).expect(200).json();
        assertThat(broken.path("valid").asBoolean()).isFalse();
        assertThat(broken.path("problems").get(0).asString()).contains("đã khác với lúc niêm phong");
        boolean changed = false;
        for (var f : broken.path("files")) changed |= f.path("status").asString().equals("CHANGED");
        assertThat(changed).isTrue();
        assertThat(staff.get(seal).expect(200).json().path("lastVerifiedOk").asBoolean()).isFalse();

        // Other branches cannot see the seal; sealing twice is refused.
        as("t.staff.b").get(seal).expect(404);
        assertThat(supervisor.post(seal, Map.of()).expect(409).code()).isEqualTo("DOSSIER_ALREADY_SEALED");
    }

    @Test
    void aDossierArchivedBeforeSealingExistedCanBeSealedLater() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Lưu Trữ Cũ");
        uploadPdf(staff, dossier, "Ho so cu", Map.of()).expect(200);
        String seal = "/api/v1/dossiers/" + dossier + "/seal";
        assertThat(supervisor.post(seal, Map.of()).expect(409).code()).isEqualTo("DOSSIER_NOT_ARCHIVED");
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).expect(200);
        supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "ARCHIVED")).expect(200);
        jdbc.sql("delete from dossier_seals where dossier_id = ?::uuid").param(dossier).update();

        staff.post(seal, Map.of()).expect(403);
        assertThat(supervisor.post(seal, Map.of()).expect(200).json().path("sealed").asBoolean()).isTrue();
        assertThat(staff.post(seal + "/verify", Map.of()).expect(200).json().path("valid").asBoolean()).isTrue();
    }
}
