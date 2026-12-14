package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.awt.Color;
import java.awt.Font;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Map;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;
import vn.documentarchive.document.OcrEngine;

/** Needs the Vietnamese Tesseract model (var/tessdata locally, the tesseract-ocr-vie package in CI). */
class OcrTest extends ApiTest {
    @Autowired
    OcrEngine engine;

    @Test
    void photosAreReadOnTheServerAndBecomeSearchable() throws Exception {
        assumeTrue(engine.available(), "vie.traineddata not installed");
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Nhận dạng chữ");
        // Letters only: OCR may confuse 0/O or 1/I, which would make the test flaky.
        String letters = "ABCDEFGHKMNPRSTUVXY";
        var random = java.util.concurrent.ThreadLocalRandom.current();
        String word = "KHOANVAY" + random.ints(4, 0, letters.length()).mapToObj(i -> String.valueOf(letters.charAt(i))).reduce("", String::concat);
        var upload = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "anh-chup.png", "image/png",
                png("HOP DONG " + word), Map.of("typeCode", "HOP_DONG", "title", "Ảnh chụp hợp đồng")).expect(200).json();
        String id = upload.path("document").path("id").asString();
        assertThat(upload.path("document").path("ocrStatus").asString()).isEqualTo("PENDING");

        JsonNode document = null;
        for (int i = 0; i < 60; i++) {
            document = staff.get("/api/v1/documents/" + id).expect(200).json().path("document");
            if (!document.path("ocrStatus").asString().equals("PENDING")) break;
            Thread.sleep(1000);
        }
        assertThat(document.path("ocrStatus").asString()).isEqualTo("DONE");
        assertThat(document.path("hasText").asBoolean()).isTrue();
        String text = jdbc.sql("select content_text from document_versions where document_id = ?::uuid").param(id).query(String.class).single();
        assertThat(text).as("OCR text").contains(word);
        var found = staff.get("/api/v1/documents?q=" + word.toLowerCase()).expect(200).json();
        assertThat(found.path("total").asInt()).isEqualTo(1);
        assertThat(found.path("items").get(0).path("snippet").asString()).contains(word);
    }

    @Test
    void pdfsWithATextLayerSkipOcr() {
        var staff = as("t.staff");
        String longText = "Hop dong cung cap dich vu thu ho giua ngan hang va cong ty voi day du dieu khoan thanh toan";
        var document = uploadPdf(staff, newDossier(staff, "Công ty PDF có chữ"), longText, Map.of()).expect(200).json().path("document");
        assertThat(document.path("ocrStatus").asString()).isEqualTo("NONE");
    }

    private static byte[] png(String text) throws Exception {
        var image = new BufferedImage(1400, 220, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0, 0, image.getWidth(), image.getHeight());
        g.setColor(Color.BLACK);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setFont(new Font(Font.SANS_SERIF, Font.BOLD, 72));
        g.drawString(text, 40, 140);
        g.dispose();
        var out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }
}
