package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.junit.jupiter.api.Test;

/**
 * One or two cases for each kind of situation that can happen in real use and was not covered elsewhere: bad input,
 * broken or oversized files, people reaching outside their branch or role, and two people acting at the same moment.
 */
class ScenarioTest extends ApiTest {

    // ---- Bad input never becomes a server error -------------------------------------------------------------------

    @Test
    void malformedRequestsAreRejectedWithA400() {
        var staff = as("t.staff");
        // Unreadable JSON, a wrong enum value, a broken id in the path or the query, a badly written date.
        assertThat(staff.send("POST", "/api/v1/customers", "{\"name\": ").status()).isEqualTo(400);
        staff.get("/api/v1/dossiers?status=NOT_A_STATUS").expect(400);
        assertThat(staff.get("/api/v1/documents/not-a-uuid").status()).isIn(400, 404);
        staff.get("/api/v1/documents?customerId=xyz").expect(400);
        assertThat(staff.get("/api/v1/documents?issuedFrom=15/12/2026").expect(400).json().path("violations").get(0)
                .path("path").asString()).isEqualTo("/issuedFrom");
        staff.post("/api/v1/dossiers/" + UUID.randomUUID() + "/status", Map.of("status", "ARCHIVED")).expect(403);
        as("t.supervisor").post("/api/v1/dossiers/" + newDossier(staff, "Công ty Trạng thái sai") + "/status",
                Map.of("status", "DONE")).expect(400);
    }

    @Test
    void fieldLimitsAndFormatsAreChecked() {
        var staff = as("t.staff");
        var customer = new HashMap<String, Object>(Map.of("name", "x".repeat(251), "taxCode", randomTaxCode()));
        assertThat(staff.post("/api/v1/customers", customer).expect(400).json().path("violations").get(0).path("path").asString())
                .isEqualTo("/name");
        customer.put("name", "Công ty Email sai");
        customer.put("contactEmail", "khong-phai-email");
        staff.post("/api/v1/customers", customer).expect(400);
        customer.put("contactEmail", "");
        customer.put("taxCode", "0101234567-01");
        staff.post("/api/v1/customers", customer).expect(400);
        // Whitespace around values is trimmed rather than stored.
        customer.put("taxCode", "  " + randomTaxCode() + "  ");
        customer.put("name", "   Công ty Có khoảng trắng   ");
        assertThat(staff.post("/api/v1/customers", customer).expect(200).text("name")).isEqualTo("Công ty Có khoảng trắng");
        // A dossier needs a title and a customer that exists.
        staff.post("/api/v1/dossiers", Map.of("customerId", UUID.randomUUID().toString(), "title", "Không có khách")).expect(400);
    }

    @Test
    void searchTreatsSpecialCharactersLiterallyAndClampsPaging() {
        var staff = as("t.staff");
        for (String q : List.of("%", "_", "\\", "' or 1=1 --", "a".repeat(5000), "%%%___", "  "))
            staff.get("/api/v1/documents?q=" + java.net.URLEncoder.encode(q, StandardCharsets.UTF_8)).expect(200);
        var page = staff.get("/api/v1/documents?page=-3&size=100000").expect(200).json();
        assertThat(page.path("page").asInt()).isZero();
        assertThat(page.path("size").asInt()).isEqualTo(100);
        staff.get("/api/v1/documents?sort=drop%20table&expiry=SOMETIME&days=99999").expect(200);
        staff.get("/api/v1/customers?q=%25&page=999999").expect(200);
    }

    @Test
    void anAdminCannotPutACustomerInABranchThatDoesNotExist() {
        var admin = as("t.admin");
        var body = new HashMap<String, Object>(Map.of("name", "Công ty Chi nhánh ma", "taxCode", randomTaxCode(),
                "branchId", UUID.randomUUID().toString()));
        assertThat(admin.post("/api/v1/customers", body).status()).isEqualTo(400);
        body.put("branchId", branchA.toString());
        String id = admin.post("/api/v1/customers", body).expect(200).text("id");
        body.put("branchId", UUID.randomUUID().toString());
        assertThat(admin.put("/api/v1/customers/" + id, body).status()).isEqualTo(400);
    }

    // ---- Files: broken, protected, oversized, odd names -----------------------------------------------------------

    @Test
    void brokenAndPasswordProtectedPdfsAreRefused() throws Exception {
        var staff = as("t.staff");
        String path = "/api/v1/dossiers/" + newDossier(staff, "Công ty Tệp hỏng") + "/documents";
        byte[] truncated = java.util.Arrays.copyOf(pdf("Cat ngang"), 60);
        assertThat(staff.upload(path, "cut.pdf", "application/pdf", truncated, Map.of("typeCode", "KHAC")).expect(400)
                .json().path("detail").asString()).contains("Không đọc được tệp PDF");
        assertThat(staff.upload(path, "locked.pdf", "application/pdf", protectedPdf(), Map.of("typeCode", "KHAC")).expect(400)
                .json().path("detail").asString()).contains("mật khẩu");
        // A file renamed to .pdf that is really a PNG is stored as what it is.
        var png = staff.upload(path, "anh-doi-ten.pdf", "application/pdf", png(), Map.of("typeCode", "KHAC")).expect(200).json();
        assertThat(png.path("document").path("contentType").asString()).isEqualTo("image/png");
        // Nothing half-made is left behind by the refused uploads.
        assertThat(staff.get(path.replace("/documents", "")).expect(200).json().path("documentCount").asInt()).isEqualTo(1);
    }

    @Test
    void filesOverTenMegabytesAreRefusedWithAClearMessage() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Tệp lớn");
        byte[] big = new byte[10 * 1024 * 1024 + 10];
        System.arraycopy("%PDF-1.4\n".getBytes(StandardCharsets.US_ASCII), 0, big, 0, 9);
        var response = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "lon.pdf", "application/pdf", big,
                Map.of("typeCode", "KHAC"));
        assertThat(response.status()).isEqualTo(413);
        assertThat(response.code()).isEqualTo("FILE_TOO_LARGE");
        // The session still works afterwards.
        staff.get("/api/v1/dossiers/" + dossier).expect(200);
    }

    @Test
    void fileNamesCannotCarryPathsOrBreakTheDownloadHeader() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Tên tệp lạ");
        var doc = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "..\\..\\windows\\evil\".pdf", "application/pdf",
                pdf("Ten tep la"), Map.of("typeCode", "KHAC")).expect(200).json().path("document");
        assertThat(doc.path("originalName").asString()).isEqualTo("evil.pdf");
        var file = staff.get("/api/v1/documents/" + doc.path("id").asString() + "/versions/1/content?download=true").expect(200);
        String disposition = file.raw().headers().firstValue("Content-Disposition").orElse("");
        assertThat(disposition).startsWith("attachment").doesNotContain("..").doesNotContain("\\");
        // A Vietnamese file name survives the round trip.
        var vn = staff.upload("/api/v1/dossiers/" + dossier + "/documents", "Giấy ủy quyền số 5.pdf", "application/pdf",
                pdf("Uy quyen"), Map.of("typeCode", "UY_QUYEN")).expect(200).json().path("document");
        assertThat(vn.path("title").asString()).isEqualTo("Giấy ủy quyền số 5");
    }

    @Test
    void uploadsWithoutAFileOrToAMissingDossierFailCleanly() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Thiếu tệp");
        staff.send("POST", "/api/v1/dossiers/" + dossier + "/documents", "{}").expect(415);
        staff.send("PATCH", "/api/v1/customers", "{}").expect(405);
        uploadPdf(staff, UUID.randomUUID().toString(), "Khong co ho so", Map.of()).expect(404);
        staff.upload("/api/v1/documents/" + UUID.randomUUID() + "/versions", "a.pdf", "application/pdf", pdf("x"), Map.of()).expect(404);
    }

    // ---- Permissions: other branches see nothing, roles stay in their lane ----------------------------------------

    @Test
    void anotherBranchGetsNotFoundOnEveryDocumentAddress() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Bí mật chi nhánh");
        String id = uploadPdf(staff, dossier, "Bi mat", Map.of()).expect(200).json().path("document").path("id").asString();
        var other = as("t.staff.b");
        var otherSupervisor = as("t.supervisor.b");
        String doc = "/api/v1/documents/" + id;
        for (String path : List.of(doc, doc + "/versions/1/content", doc + "/versions/1/text", doc + "/versions/1/signatures",
                doc + "/thumbnail", "/api/v1/dossiers/" + dossier, "/api/v1/dossiers/" + dossier + "/export.zip"))
            other.get(path).expect(404);
        otherSupervisor.get(doc + "/history").expect(404);
        other.put(doc, Map.of("typeCode", "KHAC", "title", "Sửa trộm")).expect(404);
        other.delete(doc).expect(404);
        other.upload(doc + "/versions", "v.pdf", "application/pdf", pdf("Ghi de"), Map.of()).expect(404);
        uploadPdf(other, dossier, "Chen vao", Map.of()).expect(404);
        other.put("/api/v1/dossiers/" + dossier, Map.of("title", "Đổi tên trộm", "note", "")).expect(404);
        // Nothing changed for the owner.
        assertThat(staff.get(doc).expect(200).json().path("document").path("title").asString()).isEqualTo("Tài liệu Bi mat");
    }

    @Test
    void rolesCannotGoBeyondWhatTheyMayDo() {
        var staff = as("t.staff");
        String id = uploadPdf(staff, newDossier(staff, "Công ty Vai trò"), "Vai tro", Map.of()).expect(200)
                .json().path("document").path("id").asString();
        staff.get("/api/v1/documents/" + id + "/history").expect(403);
        staff.get("/api/v1/audit-logs/export.xlsx").expect(403);
        staff.get("/api/v1/audit-logs/verify").expect(403);
        as("t.supervisor").get("/api/v1/audit-logs/verify").expect(403);
        as("t.supervisor").post("/api/v1/users/" + UUID.randomUUID() + "/password", Map.of("password", "Abcdefgh1")).expect(403);
        // A staff member cannot move a customer to another branch by sending a branch id.
        String taxCode = randomTaxCode();
        String customer = staff.post("/api/v1/customers", Map.of("name", "Công ty Không chuyển", "taxCode", taxCode,
                "branchId", branchB.toString())).expect(200).text("id");
        assertThat(staff.get("/api/v1/customers/" + customer).text("branchId")).isEqualTo(branchA.toString());
        staff.put("/api/v1/customers/" + customer, Map.of("name", "Công ty Không chuyển", "taxCode", taxCode,
                "branchId", branchB.toString())).expect(200);
        assertThat(staff.get("/api/v1/customers/" + customer).text("branchId")).isEqualTo(branchA.toString());
        // Signed out, nothing is readable.
        anonymous().get("/api/v1/documents/" + id + "/versions/1/content").expect(401);
    }

    @Test
    void aSignedOutOrForgedSessionIsRejected() {
        var staff = as("t.staff");
        staff.post("/api/v1/session/logout", Map.of()).expect(204);
        staff.get("/api/v1/customers").expect(401);
        var http = HttpClient.newHttpClient();
        var forged = send(http, HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1/customers"))
                .header("Cookie", "da-session=" + "A".repeat(43)).GET());
        assertThat(forged.statusCode()).isEqualTo(401);
        var huge = send(http, HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1/customers"))
                .header("Cookie", "da-session=" + "A".repeat(5000)).GET());
        assertThat(huge.statusCode()).isEqualTo(401);
    }

    @Test
    void editingAUserWhoseBranchWasClosedStillWorks() {
        var admin = as("t.admin");
        String code = "TC" + (System.nanoTime() % 100000);
        String branch = admin.post("/api/v1/branches", Map.of("code", code.toLowerCase(), "name", "Sắp đóng")).expect(200).text("id");
        assertThat(admin.get("/api/v1/branches").json().valueStream().anyMatch(b -> b.path("code").asString().equals(code))).isTrue();
        admin.post("/api/v1/branches", Map.of("code", code, "name", "Trùng mã")).expect(409);
        String username = "t.closed." + UUID.randomUUID().toString().substring(0, 6);
        String user = admin.post("/api/v1/users", Map.of("username", username, "displayName", "Ở chi nhánh đóng", "role", "STAFF",
                "branchId", branch, "password", PASSWORD)).expect(200).text("id");
        admin.put("/api/v1/branches/" + branch, Map.of("name", "Sắp đóng", "active", false)).expect(200);
        // Renaming someone who stays in their (now closed) branch is fine; moving someone into it is not.
        admin.put("/api/v1/users/" + user, Map.of("displayName", "Đã đổi tên", "role", "STAFF", "branchId", branch, "active", true))
                .expect(200);
        String other = admin.post("/api/v1/users", Map.of("username", username + "x", "displayName", "Khác", "role", "STAFF",
                "branchId", branchA.toString(), "password", PASSWORD)).expect(200).text("id");
        admin.put("/api/v1/users/" + other, Map.of("displayName", "Khác", "role", "STAFF", "branchId", branch, "active", true))
                .expect(400);
        admin.post("/api/v1/users", Map.of("username", username, "displayName", "Trùng", "role", "STAFF",
                "branchId", branchA.toString(), "password", PASSWORD)).expect(409);
    }

    // ---- Two people at the same moment -----------------------------------------------------------------------------

    @Test
    void twoNewVersionsAtOnceBothGetTheirOwnNumber() throws Exception {
        var staff = as("t.staff");
        String id = uploadPdf(staff, newDossier(staff, "Công ty Cùng lúc"), "Ban goc", Map.of()).expect(200)
                .json().path("document").path("id").asString();
        var other = as("t.staff");
        var results = together(
                () -> staff.upload("/api/v1/documents/" + id + "/versions", "a.pdf", "application/pdf", pdf("Ban A"), Map.of()).status(),
                () -> other.upload("/api/v1/documents/" + id + "/versions", "b.pdf", "application/pdf", pdf("Ban B"), Map.of()).status());
        assertThat(results).containsOnly(200);
        var detail = staff.get("/api/v1/documents/" + id).expect(200).json();
        assertThat(detail.path("document").path("currentVersion").asInt()).isEqualTo(3);
        assertThat(detail.path("versions").size()).isEqualTo(3);
    }

    @Test
    void anUploadRacingTheConfirmationNeverLandsInACompleteDossier() throws Exception {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        for (int i = 0; i < 5; i++) {
            int round = i;
            String dossier = newDossier(staff, "Công ty Tranh chấp " + round);
            uploadPdf(staff, dossier, "Tai lieu dau", Map.of()).expect(200);
            var results = together(
                    () -> uploadPdf(staff, dossier, "Tai lieu chen " + round, Map.of()).status(),
                    () -> supervisor.post("/api/v1/dossiers/" + dossier + "/status", Map.of("status", "COMPLETE")).status());
            var state = staff.get("/api/v1/dossiers/" + dossier).expect(200).json();
            // Every upload must be written before the confirmation, never after it (the log keeps the order of writes).
            long added = jdbc.sql("""
                    select count(*) from audit_logs up join documents doc on doc.id::text = up.target_id
                    where up.action = 'DOCUMENT_UPLOADED' and doc.dossier_id = ?::uuid and up.id > (
                      select min(st.id) from audit_logs st where st.action = 'DOSSIER_STATUS' and st.target_id = ?)""")
                    .params(dossier, dossier).query(Long.class).single();
            assertThat(added).as("documents added after the dossier was confirmed, results %s", results).isZero();
            assertThat(state.path("status").asString()).isEqualTo("COMPLETE");
            assertThat(results.get(0) == 200 || results.get(0) == 409).isTrue();
        }
    }

    @Test
    void twoCustomersWithTheSameTaxCodeAtOnceOnlyOneIsCreated() throws Exception {
        String taxCode = randomTaxCode();
        var a = as("t.staff");
        var b = as("t.staff.b");
        var results = together(
                () -> a.post("/api/v1/customers", Map.of("name", "Công ty Đồng thời A", "taxCode", taxCode)).status(),
                () -> b.post("/api/v1/customers", Map.of("name", "Công ty Đồng thời B", "taxCode", taxCode)).status());
        assertThat(results).containsExactlyInAnyOrder(200, 409);
    }

    // ---- helpers ---------------------------------------------------------------------------------------------------

    @SafeVarargs
    private static List<Integer> together(Callable<Integer>... tasks) throws Exception {
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(tasks.length)) {
            var futures = new ArrayList<java.util.concurrent.Future<Integer>>();
            for (var task : tasks) futures.add(pool.submit(() -> { start.await(); return task.call(); }));
            start.countDown();
            var out = new ArrayList<Integer>();
            for (var f : futures) out.add(f.get());
            return out;
        }
    }

    private static HttpResponse<String> send(HttpClient http, HttpRequest.Builder request) {
        try {
            return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static byte[] protectedPdf() throws Exception {
        try (var doc = new PDDocument()) {
            doc.addPage(new PDPage());
            var policy = new StandardProtectionPolicy("owner-secret", "user-secret", new AccessPermission());
            policy.setEncryptionKeyLength(128);
            doc.protect(policy);
            var out = new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        }
    }

    private static byte[] png() throws Exception {
        var image = new java.awt.image.BufferedImage(40, 40, java.awt.image.BufferedImage.TYPE_INT_RGB);
        var out = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(image, "png", out);
        return out.toByteArray();
    }
}
