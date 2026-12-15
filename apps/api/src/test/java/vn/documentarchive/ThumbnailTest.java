package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.util.Map;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class ThumbnailTest extends ApiTest {

    @Test
    void firstPageIsShownSmallAndKeptForNextTime() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Ảnh thu nhỏ");
        String id = uploadPdf(staff, dossier, "Anh thu nho", Map.of()).expect(200).json().path("document").path("id").asString();
        long viewsBefore = jdbc.sql("select count(*) from audit_logs where target_id = ? and action = 'DOCUMENT_VIEWED'").param(id)
                .query(Long.class).single();

        var first = staff.get("/api/v1/documents/" + id + "/thumbnail").expect(200);
        var image = ImageIO.read(new ByteArrayInputStream(first.body()));
        assertThat(image.getWidth()).isEqualTo(200);
        assertThat(image.getHeight()).isBetween(250, 270); // US Letter proportions
        assertThat(staff.get("/api/v1/documents/" + id + "/thumbnail").expect(200).body()).isEqualTo(first.body());

        // Not counted as viewing, and only for people who may see the document.
        assertThat(jdbc.sql("select count(*) from audit_logs where target_id = ? and action = 'DOCUMENT_VIEWED'").param(id)
                .query(Long.class).single()).isEqualTo(viewsBefore);
        as("t.staff.b").get("/api/v1/documents/" + id + "/thumbnail").expect(404);
    }
}
