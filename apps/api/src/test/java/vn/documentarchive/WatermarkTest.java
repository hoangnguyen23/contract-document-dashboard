package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Map;
import java.util.zip.ZipInputStream;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;
import vn.documentarchive.document.SignatureInspector;

class WatermarkTest extends ApiTest {

    private static String text(byte[] pdf) throws Exception {
        try (var doc = Loader.loadPDF(pdf)) {
            // Rotated text comes out in pieces; the stamp is checked without line breaks.
            return new PDFTextStripper().getText(doc).replaceAll("\\s+", "");
        }
    }

    @Test
    void viewedAndDownloadedFilesCarryTheViewersName() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Đóng dấu");
        byte[] original = pdf("Noi dung goc");
        String id = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "goc.pdf", "application/pdf", original,
                Map.of("typeCode", "KHAC")).expect(200).json().path("document").path("id").asString();

        byte[] viewed = staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200).body();
        assertThat(text(viewed)).contains("Noidunggoc").contains("t.staff").contains("TA");
        byte[] downloaded = as("t.supervisor").get("/api/v1/documents/" + id + "/versions/1/content?download=true").expect(200).body();
        assertThat(text(downloaded)).contains("t.supervisor");

        // The exact stored file is for supervisors only, and the log says so.
        staff.get("/api/v1/documents/" + id + "/versions/1/content?original=true").expect(403);
        assertThat(as("t.supervisor").get("/api/v1/documents/" + id + "/versions/1/content?original=true").expect(200).body()).isEqualTo(original);
        var history = as("t.supervisor").get("/api/v1/documents/" + id + "/history").json();
        assertThat(history.valueStream().map(e -> e.path("detail").asString())).anyMatch(d -> d.contains("bản gốc"))
                .anyMatch(d -> d.contains("đóng dấu người xem"));

        // The ZIP of the dossier is stamped too.
        var zip = staff.get("/api/v1/dossiers/" + dossier + "/export.zip").expect(200).body();
        try (var in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (var e = in.getNextEntry(); e != null; e = in.getNextEntry()) {
                if (e.getName().endsWith(".pdf")) assertThat(text(in.readAllBytes())).contains("t.staff");
            }
        }
    }

    @Test
    void signedPdfStaysVerifiable() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Ký số đóng dấu");
        String id = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "ky.pdf", "application/pdf", SignatureTest.signedPdf(),
                Map.of("typeCode", "HOP_DONG")).expect(200).json().path("document").path("id").asString();
        byte[] stamped = staff.get("/api/v1/documents/" + id + "/versions/1/content?download=true").expect(200).body();
        assertThat(text(stamped)).contains("t.staff");
        var signatures = SignatureInspector.inspect(stamped);
        assertThat(signatures).hasSize(1);
        assertThat(signatures.get(0).status()).isEqualTo(SignatureInspector.Status.MODIFIED_AFTER);
    }

    @Test
    void imagesAreStampedAndAdminsCanTurnItOffPerType() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Ảnh đóng dấu");
        var image = new BufferedImage(900, 1200, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setColor(java.awt.Color.WHITE);
        g.fillRect(0, 0, 900, 1200);
        g.dispose();
        var png = new ByteArrayOutputStream();
        ImageIO.write(image, "png", png);
        String id = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "anh.png", "image/png", png.toByteArray(),
                Map.of("typeCode", "BIEN_BAN")).expect(200).json().path("document").path("id").asString();
        byte[] stamped = staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200).body();
        var read = ImageIO.read(new ByteArrayInputStream(stamped));
        assertThat(read.getWidth()).isEqualTo(900);
        boolean marked = false;
        for (int x = 0; x < 900 && !marked; x += 3) for (int y = 0; y < 1200 && !marked; y += 3) marked = (read.getRGB(x, y) & 0xFFFFFF) != 0xFFFFFF;
        assertThat(marked).isTrue();

        var admin = as("t.admin");
        var type = admin.get("/api/v1/document-types").json().valueStream().filter(t -> t.path("code").asString().equals("BIEN_BAN")).findFirst().orElseThrow();
        assertThat(type.path("watermark").asBoolean()).isTrue();
        try {
            admin.put("/api/v1/document-types/BIEN_BAN", Map.of("name", type.path("name").asString(), "watermark", false, "sortOrder", 80)).expect(200);
            assertThat(staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200).body()).isEqualTo(png.toByteArray());
        } finally {
            admin.put("/api/v1/document-types/BIEN_BAN", Map.of("name", type.path("name").asString(), "watermark", true, "sortOrder", 80)).expect(200);
        }
    }
}
