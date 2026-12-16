package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.awt.Color;
import java.awt.Font;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.junit.jupiter.api.Test;

/** Splitting a scanned stack, recognising a paper scanned again, and abbreviations in search. */
class ScanAndSearchTest extends ApiTest {
    /** A PDF with one page per entry: text pages carry a text layer, null is a blank page, an image is a scanned page. */
    static byte[] stack(List<Object> pages) throws Exception {
        try (var doc = new PDDocument()) {
            for (Object content : pages) {
                var page = new PDPage(PDRectangle.A4);
                doc.addPage(page);
                if (content == null) continue;
                try (var stream = new PDPageContentStream(doc, page)) {
                    if (content instanceof String text) {
                        stream.beginText();
                        stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 11);
                        stream.newLineAtOffset(60, 780);
                        for (String line : text.split("\n")) {
                            stream.showText(line);
                            stream.newLineAtOffset(0, -16);
                        }
                        stream.endText();
                    } else if (content instanceof BufferedImage image) {
                        var picture = LosslessFactory.createFromImage(doc, image);
                        stream.drawImage(picture, 0, 0, PDRectangle.A4.getWidth(), PDRectangle.A4.getHeight());
                    }
                }
            }
            var out = new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        }
    }

    private static final String CONTRACT_1 = "CONG HOA XA HOI CHU NGHIA VIET NAM\nDoc lap - Tu do - Hanh phuc\nHOP DONG TIN DUNG\nSo: 0217/2026/HDTD\n"
            + "Ha Noi, ngay 15 thang 03 nam 2026\nBen cho vay: Ngan hang\nBen vay: Cong ty Tach Ho So\nSo tien vay 12.500.000.000 dong";
    private static final String CONTRACT_2 = "Dieu 5. Tai san bao dam\nQuyen su dung dat tai thua 112, to ban do 07\nTrang 2/2";
    private static final String POWER = "CONG HOA XA HOI CHU NGHIA VIET NAM\nDoc lap - Tu do - Hanh phuc\nGIAY UY QUYEN\nSo: 45/2026/UQ\n"
            + "Ben uy quyen: Ong Nguyen Van Tach\nBen duoc uy quyen: Ba Tran Thi Ho";

    @Test
    void aStackIsCleanedSplitAtEachPaperAndFiledAsSeparateDocuments() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Tách Hồ Sơ");
        byte[] file = stack(java.util.Arrays.asList(CONTRACT_1, CONTRACT_2, null, POWER));

        as("t.staff.b").upload("/api/v1/dossiers/" + dossier + "/documents/analyze-scan", "xap.pdf", "application/pdf", file, Map.of()).expect(404);
        var analysis = staff.upload("/api/v1/dossiers/" + dossier + "/documents/analyze-scan", "xap.pdf", "application/pdf", file, Map.of())
                .expect(200).json();
        assertThat(analysis.path("originalPages").asInt()).isEqualTo(4);
        assertThat(analysis.path("keptPages").asInt()).isEqualTo(3);
        var pages = analysis.path("pages");
        assertThat(pages.get(2).path("blank").asBoolean()).isTrue();
        assertThat(pages.get(2).path("kept").asBoolean()).isFalse();
        assertThat(pages.get(1).path("startsDocument").asBoolean()).as("page 2/2 continues the contract").isFalse();
        assertThat(pages.get(3).path("startsDocument").asBoolean()).isTrue();
        var segments = analysis.path("segments");
        assertThat(segments).hasSize(2);
        assertThat(segments.get(0).path("fromPage").asInt()).isEqualTo(1);
        assertThat(segments.get(0).path("toPage").asInt()).isEqualTo(2);
        assertThat(segments.get(0).path("fields").path("documentNumber").asString()).isEqualTo("0217/2026/HDTD");
        assertThat(segments.get(1).path("fromPage").asInt()).isEqualTo(3);
        assertThat(segments.get(1).path("text").asString()).contains("GIAY UY QUYEN");

        byte[] cleaned = Base64.getDecoder().decode(analysis.path("pdfBase64").asString());
        String parts = ApiClient.JSON.writeValueAsString(List.of(
                Map.of("fromPage", 1, "toPage", 2, "typeCode", "HOP_DONG", "title", "Hợp đồng tín dụng 0217", "documentNumber", "0217/2026/HDTD",
                        "issuedOn", "2026-03-15"),
                Map.of("fromPage", 3, "toPage", 3, "typeCode", "UY_QUYEN", "title", "Giấy ủy quyền 45")));
        String overlapping = ApiClient.JSON.writeValueAsString(List.of(Map.of("fromPage", 1, "toPage", 2, "typeCode", "HOP_DONG"),
                Map.of("fromPage", 2, "toPage", 3, "typeCode", "UY_QUYEN")));
        staff.upload("/api/v1/dossiers/" + dossier + "/documents/split", "xap.pdf", "application/pdf", cleaned, Map.of("parts", overlapping)).expect(400);
        assertThat(staff.get("/api/v1/documents?dossierId=" + dossier).expect(200).json().path("total").asInt()).isZero();

        var created = staff.upload("/api/v1/dossiers/" + dossier + "/documents/split", "xap.pdf", "application/pdf", cleaned, Map.of("parts", parts))
                .expect(200).json();
        assertThat(created).hasSize(2);
        assertThat(created.get(0).path("document").path("title").asString()).isEqualTo("Hợp đồng tín dụng 0217");
        assertThat(created.get(0).path("document").path("note").asString()).contains("trang 1–2");
        assertThat(created.get(1).path("document").path("typeCode").asString()).isEqualTo("UY_QUYEN");
        assertThat(staff.get("/api/v1/documents?dossierId=" + dossier + "&q=tai+san+bao+dam").expect(200).json().path("total").asInt()).isEqualTo(1);
    }

    @Test
    void pagesAreTurnedUprightAndThePaperIsTrimmedFromAPhoto() throws Exception {
        assumeTrue(Files.isRegularFile(Path.of("../../var/tessdata/vie.traineddata")), "needs the Vietnamese OCR model");
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Ảnh Chụp Ngược");
        // A sheet photographed on a dark desk, upside down.
        var photo = new BufferedImage(1240, 1754, BufferedImage.TYPE_INT_RGB);
        var g = photo.createGraphics();
        g.setColor(new Color(70, 64, 58));
        g.fillRect(0, 0, 1240, 1754);
        g.setColor(new Color(248, 246, 240));
        g.fillRect(130, 160, 980, 1440);
        g.setColor(Color.BLACK);
        g.setRenderingHint(java.awt.RenderingHints.KEY_TEXT_ANTIALIASING, java.awt.RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setFont(new Font("SansSerif", Font.PLAIN, 34));
        String[] lines = {"CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", "Độc lập - Tự do - Hạnh phúc", "", "HỢP ĐỒNG TÍN DỤNG", "Số: 0318/2026/HĐTD",
                "Hôm nay, tại Hà Nội, chúng tôi gồm có:", "Bên cho vay: Ngân hàng thương mại", "Bên vay: Công ty Ảnh Chụp Ngược",
                "Số tiền vay: 3.200.000.000 đồng", "Thời hạn vay: 12 tháng kể từ ngày giải ngân", "Lãi suất: 7,9% một năm"};
        for (int i = 0; i < lines.length; i++) g.drawString(lines[i], 190, 260 + i * 62);
        g.dispose();
        var turned = new BufferedImage(1240, 1754, BufferedImage.TYPE_INT_RGB);
        var t = turned.createGraphics();
        t.rotate(Math.PI, 620, 877);
        t.drawImage(photo, 0, 0, null);
        t.dispose();
        var jpeg = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(turned, "jpg", jpeg);

        var analysis = staff.upload("/api/v1/dossiers/" + dossier + "/documents/analyze-scan", "anh.jpg", "image/jpeg", jpeg.toByteArray(), Map.of())
                .expect(200).json();
        var page = analysis.path("pages").get(0);
        assertThat(page.path("rotation").asInt()).isEqualTo(180);
        assertThat(page.path("cropped").asBoolean()).isTrue();
        assertThat(analysis.path("segments").get(0).path("text").asString().toLowerCase()).as(analysis.path("pages").toString() + analysis.path("segments").toString()).contains("tín dụng", "0318/2026");
    }

    @Test
    void aPaperScannedAgainIsRecognisedAndCanBecomeANewVersion() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Quét Lại");
        String text = "HOP DONG TIN DUNG So 0921/2026/HDTD ngay 02/04/2026 Ben vay Cong ty Quet Lai so tien 4.750.000.000 dong thoi han 24 thang"
                + " lai suat 8,1 phan tram mot nam tai san bao dam la quyen su dung dat tai thua 45 to ban do 12";
        String original = uploadPdf(staff, dossier, text, Map.of()).expect(200).json().path("document").path("id").asString();
        // The same paper read again, with a slip or two and the page number the scanner added.
        String again = text.replace("thoi han", "thoi hon") + " Trang 1";
        var check = staff.upload("/api/v1/dossiers/" + dossier + "/documents/check", "quet-lai.pdf", "application/pdf", pdf(again), Map.of())
                .expect(200).json();
        var near = check.path("nearDuplicates");
        assertThat(near).hasSize(1);
        assertThat(near.get(0).path("documentId").asString()).isEqualTo(original);
        assertThat(near.get(0).path("score").asInt()).isGreaterThanOrEqualTo(80);
        assertThat(near.get(0).path("sameDossier").asBoolean()).isTrue();
        assertThat(near.get(0).path("dossierEditable").asBoolean()).isTrue();

        // Another contract on the same template, with other numbers, is not the same paper.
        String other = text.replace("0921", "0937").replace("02/04/2026", "19/05/2026").replace("4.750.000.000", "2.100.000.000")
                .replace("thua 45", "thua 88").replace("ban do 12", "ban do 31");
        var different = staff.upload("/api/v1/dossiers/" + dossier + "/documents/check", "khac.pdf", "application/pdf", pdf(other), Map.of())
                .expect(200).json();
        assertThat(different.path("nearDuplicates")).isEmpty();

        // Two short one-line papers: their mostly white first pages look alike, but the words differ, so no match.
        uploadPdf(staff, dossier, "Bien nhan giu ho so so 771", Map.of("title", "Bien nhan")).expect(200);
        var shortOther = staff.upload("/api/v1/dossiers/" + dossier + "/documents/check", "giay-moi.pdf", "application/pdf",
                pdf("Giay moi hop hoi dong quan tri"), Map.of()).expect(200).json();
        assertThat(shortOther.path("nearDuplicates").toString()).doesNotContain("Bien nhan");
    }

    @Test
    void abbreviationsWidenTheSearchBothWays() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Viết Tắt");
        String spelled = uploadPdf(staff, dossier, "Hop dong tin dung so VT-01", Map.of("title", "Van ban VT-01")).expect(200).json().path("document").path("id").asString();
        String shortened = uploadPdf(staff, dossier, "HDTD so VT-02 da ky", Map.of("title", "Van ban VT-02")).expect(200).json().path("document").path("id").asString();

        var byAbbreviation = staff.get("/api/v1/documents?dossierId=" + dossier + "&q=" + java.net.URLEncoder.encode("HĐTD", java.nio.charset.StandardCharsets.UTF_8)).expect(200).json();
        assertThat(ids(byAbbreviation)).contains(spelled, shortened);
        var byPhrase = staff.get("/api/v1/documents?dossierId=" + dossier + "&q=" + java.net.URLEncoder.encode("hợp đồng tín dụng", java.nio.charset.StandardCharsets.UTF_8)).expect(200).json();
        assertThat(ids(byPhrase)).contains(spelled, shortened);
        var explained = staff.get("/api/v1/abbreviations/expand?q=" + java.net.URLEncoder.encode("HĐTD", java.nio.charset.StandardCharsets.UTF_8)).expect(200).json();
        assertThat(explained.get(0).path("alsoFinds").asString()).isEqualTo("hợp đồng tín dụng");

        var quick = staff.get("/api/v1/quick-search?q=" + java.net.URLEncoder.encode("Viết Tắt", java.nio.charset.StandardCharsets.UTF_8)).expect(200).json();
        assertThat(quick.path("customers").get(0).path("title").asString()).isEqualTo("Công ty Viết Tắt");
        assertThat(quick.path("dossiers").toString()).contains(dossier);

        staff.post("/api/v1/abbreviations", Map.of("abbreviation", "VT", "expansion", "viết tắt")).expect(403);
        var admin = as("t.admin");
        String key = "zq" + (System.nanoTime() % 1000);
        admin.post("/api/v1/abbreviations", Map.of("abbreviation", key.toUpperCase(), "expansion", "van ban VT")).expect(200);
        admin.post("/api/v1/abbreviations", Map.of("abbreviation", key, "expansion", "khác")).expect(400);
        assertThat(ids(staff.get("/api/v1/documents?dossierId=" + dossier + "&q=" + key).expect(200).json())).contains(spelled, shortened);
        admin.delete("/api/v1/abbreviations/" + key).expect(200);
        assertThat(staff.get("/api/v1/documents?dossierId=" + dossier + "&q=" + key).expect(200).json().path("total").asInt()).isZero();
    }

    private static List<String> ids(tools.jackson.databind.JsonNode page) {
        var out = new java.util.ArrayList<String>();
        for (var item : page.path("items")) out.add(item.path("id").asString());
        return out;
    }
}
