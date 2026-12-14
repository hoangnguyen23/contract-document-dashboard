package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class DocumentTest extends ApiTest {

    @Test
    void uploadValidatesFileAndMetadata() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Kiểm tra tệp");
        String path = "/api/v1/dossiers/" + dossier + "/documents";
        // The real content decides the type, not the extension.
        staff.upload(path, "gia.pdf", "application/pdf", "not a pdf".getBytes(StandardCharsets.UTF_8), Map.of("typeCode", "KHAC")).expect(400);
        staff.upload(path, "rong.pdf", "application/pdf", new byte[0], Map.of("typeCode", "KHAC")).expect(400);
        uploadPdf(staff, dossier, "Loai sai", Map.of("typeCode", "KHONG_CO")).expect(400);
        uploadPdf(staff, dossier, "Ngay sai", Map.of("issuedOn", "2026-05-01", "expiresOn", "2026-04-01")).expect(400);
        var tags = String.join(",", java.util.Collections.nCopies(11, "x").stream().map(s -> s + Math.random()).toList());
        uploadPdf(staff, dossier, "Qua nhieu the", Map.of("tags", tags)).expect(400);

        JsonNode doc = uploadPdf(staff, dossier, "Noi dung hop le", Map.of("tags", "Bản gốc, bản gốc, Thu hộ")).expect(200)
                .json().path("document");
        assertThat(doc.path("hasText").asBoolean()).isTrue();
        assertThat(doc.path("scanStatus").asString()).isEqualTo("SKIPPED");
        assertThat(doc.path("tags").toString()).isEqualTo("[\"bản gốc\",\"thu hộ\"]");
    }

    @Test
    void newVersionsKeepTheOldOnes() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Phiên bản");
        String id = uploadPdf(staff, dossier, "Ban dau phienbanmot", Map.of("title", "Hop dong goc")).expect(200).json().path("document").path("id").asString();
        var detail = staff.upload("/api/v1/documents/" + id + "/versions", "v2.pdf", "application/pdf", pdf("Ban sua doi"), Map.of())
                .expect(200).json();
        assertThat(detail.path("document").path("currentVersion").asInt()).isEqualTo(2);
        assertThat(detail.path("versions").size()).isEqualTo(2);
        var v1 = staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200);
        assertThat(new String(v1.body(), StandardCharsets.ISO_8859_1)).contains("Ban dau");
        // Each version keeps its own text, for reading and comparing versions; other branches cannot read it.
        assertThat(staff.get("/api/v1/documents/" + id + "/versions/1/text").expect(200).json().path("text").asString()).contains("phienbanmot");
        assertThat(staff.get("/api/v1/documents/" + id + "/versions/2/text").json().path("text").asString()).contains("Ban sua doi");
        staff.get("/api/v1/documents/" + id + "/versions/3/text").expect(404);
        as("t.staff.b").get("/api/v1/documents/" + id + "/versions/1/text").expect(404);
        // Search uses the current version's text only. Scoped to this dossier: search is typo-tolerant, so documents
        // from other tests ("vong doi") can match "sua doi" depending on the order the tests run in.
        String inDossier = "&dossierId=" + dossier;
        assertThat(staff.get("/api/v1/documents?q=sua+doi" + inDossier).expect(200).json().path("total").asInt()).isEqualTo(1);
        assertThat(staff.get("/api/v1/documents?q=phienbanmot" + inDossier).expect(200).json().path("total").asInt()).isZero();
    }

    @Test
    void deletedDocumentsDisappearFromSearchButStayInTheDatabase() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Xóa mềm");
        String marker = "xoamem" + System.nanoTime();
        String id = uploadPdf(staff, dossier, marker, Map.of()).expect(200).json().path("document").path("id").asString();
        assertThat(search(staff, marker).path("total").asInt()).isEqualTo(1);
        staff.delete("/api/v1/documents/" + id).expect(204);
        assertThat(search(staff, marker).path("total").asInt()).isZero();
        staff.get("/api/v1/documents/" + id).expect(404);
        assertThat(jdbc.sql("select count(*) from documents where id = ?::uuid and deleted_at is not null").param(id)
                .query(Long.class).single()).isEqualTo(1);
    }

    @Test
    void searchIgnoresDiacriticsToleratesTyposAndRanksTitlesFirst() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Tìm kiếm Ánh Dương");
        String marker = "quyetdinh" + (System.nanoTime() % 100000);
        uploadPdf(staff, dossier, "Noi dung co nhac " + marker, Map.of("title", "Biên bản họp")).expect(200);
        uploadPdf(staff, dossier, "Van ban khac", Map.of("title", "Giấy ủy quyền " + marker)).expect(200);

        JsonNode exact = search(staff, marker);
        assertThat(exact.path("total").asInt()).isEqualTo(2);
        assertThat(exact.path("items").get(0).path("title").asString()).startsWith("Giấy ủy quyền");
        assertThat(exact.path("items").get(1).path("snippet").asString()).contains(marker);

        assertThat(search(staff, "giay UY QUYEN " + marker).path("total").asInt()).isEqualTo(1);
        assertThat(search(staff, "anh duong " + marker).path("total").asInt()).isEqualTo(2);
        // One wrong letter in a long word still finds the document.
        String typo = marker.substring(0, 3) + "x" + marker.substring(4);
        assertThat(search(staff, typo).path("total").asInt()).isGreaterThanOrEqualTo(1);
        // Renaming the customer updates the search text through the database triggers.
        var first = exact.path("items").get(0);
        String customer = first.path("customerId").asString();
        staff.put("/api/v1/customers/" + customer, Map.of("name", "Công ty Bình Minh", "taxCode", first.path("customerTaxCode").asString()))
                .expect(200);
        assertThat(search(staff, "binh minh " + marker).path("total").asInt()).isEqualTo(2);
    }

    @Test
    void searchIsLimitedToTheUsersBranch() {
        var staff = as("t.staff");
        String marker = "phamvi" + System.nanoTime();
        uploadPdf(staff, newDossier(staff, "Công ty Phạm vi"), marker, Map.of()).expect(200);
        assertThat(search(staff, marker).path("total").asInt()).isEqualTo(1);
        assertThat(search(as("t.staff.b"), marker).path("total").asInt()).isZero();
        assertThat(search(as("t.admin"), marker).path("total").asInt()).isEqualTo(1);
    }

    @Test
    void viewingAndDownloadingAreAudited() {
        var staff = as("t.staff");
        String id = uploadPdf(staff, newDossier(staff, "Công ty Nhật ký"), "Nhat ky", Map.of()).expect(200)
                .json().path("document").path("id").asString();
        staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200);
        staff.get("/api/v1/documents/" + id + "/versions/1/content?download=true").expect(200);
        staff.get("/api/v1/audit-logs").expect(403);
        var log = as("t.supervisor").get("/api/v1/audit-logs?targetId=" + id).expect(200).json();
        var actions = log.path("items").valueStream().map(e -> e.path("action").asString()).toList();
        assertThat(actions).contains("DOCUMENT_UPLOADED", "DOCUMENT_VIEWED", "DOCUMENT_DOWNLOADED");
        assertThat(as("t.supervisor.b").get("/api/v1/audit-logs?targetId=" + id).expect(200).json().path("total").asInt()).isZero();
    }

    private static JsonNode search(ApiClient client, String q) {
        return client.get("/api/v1/documents?q=" + java.net.URLEncoder.encode(q, StandardCharsets.UTF_8)).expect(200).json();
    }
}
