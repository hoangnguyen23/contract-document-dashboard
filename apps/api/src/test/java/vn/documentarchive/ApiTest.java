package vn.documentarchive;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import vn.documentarchive.auth.PasswordHash;

/**
 * Starts the real API on a random port against a throwaway PostgreSQL, the same engine as production.
 * The container and Spring context are shared by every test class; tests create their own data with
 * unique names so they do not depend on each other.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class ApiTest {
    public static final String PASSWORD = "Test-Password-1";
    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:18.6");

    static {
        POSTGRES.start();
    }

    /** Where the test API stores files, and the key it encrypts them with. */
    protected static Path STORAGE;
    protected static final String STORAGE_KEY = java.util.Base64.getEncoder().encodeToString(new byte[32]).replace("AAAA", "AQID");

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) throws Exception {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        STORAGE = Files.createTempDirectory("archive-test");
        registry.add("archive.storage-root", STORAGE::toString);
        registry.add("archive.storage-key", () -> STORAGE_KEY);
        registry.add("archive.scanner.enabled", () -> "false");
        // A stand-in for the Gemini API, so tests never need a key or send anything out.
        registry.add("archive.ai.url", FakeGemini::url);
        registry.add("archive.ai.model", () -> FakeGemini.MODEL);
        registry.add("archive.ai.key", () -> FakeGemini.KEY);
    }

    @LocalServerPort
    int port;

    @Autowired
    protected JdbcClient jdbc;

    protected UUID branchA;
    protected UUID branchB;

    /** Two branches and one user per role; created once, reused by every test. */
    @BeforeEach
    void seed() {
        branchA = branch("TA", "Chi nhánh kiểm thử A");
        branchB = branch("TB", "Chi nhánh kiểm thử B");
        String hash = jdbc.sql("select password_hash from users where username = 't.admin'").query(String.class).optional()
                .orElseGet(() -> PasswordHash.encode(PASSWORD));
        user("t.staff", "STAFF", branchA, hash);
        user("t.supervisor", "SUPERVISOR", branchA, hash);
        user("t.staff.b", "STAFF", branchB, hash);
        user("t.supervisor.b", "SUPERVISOR", branchB, hash);
        user("t.admin", "ADMIN", null, hash);
    }

    private UUID branch(String code, String name) {
        jdbc.sql("insert into branches (code, name) values (?, ?) on conflict (code) do nothing").params(code, name).update();
        return jdbc.sql("select id from branches where code = ?").param(code).query(UUID.class).single();
    }

    private void user(String username, String role, UUID branch, String hash) {
        jdbc.sql("""
                insert into users (username, display_name, role, branch_id, password_hash) values (?, ?, ?, ?, ?)
                on conflict (username) do nothing""")
                .params(username, "Người dùng " + username, role, branch, hash).update();
    }

    protected ApiClient anonymous() {
        return new ApiClient(port).open();
    }

    protected ApiClient as(String username) {
        ApiClient client = anonymous();
        client.login(username, PASSWORD).expect(200);
        return client;
    }

    protected static String randomTaxCode() {
        return String.format("%010d", ThreadLocalRandom.current().nextLong(1_000_000_000L, 9_999_999_999L));
    }

    /** Creates a customer and an in-progress dossier as `client`; returns the dossier id. */
    protected String newDossier(ApiClient client, String customerName) {
        String customer = client.post("/api/v1/customers", Map.of("name", customerName, "taxCode", randomTaxCode()))
                .expect(200).text("id");
        return client.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "Hồ sơ " + customerName, "note", ""))
                .expect(200).text("id");
    }

    protected ApiClient.Response uploadPdf(ApiClient client, String dossierId, String text, Map<String, String> fields) {
        var all = new java.util.HashMap<>(Map.of("typeCode", "HOP_DONG", "title", "Tài liệu " + text));
        all.putAll(fields);
        return client.upload("/api/v1/dossiers/" + dossierId + "/documents", "tai-lieu.pdf", "application/pdf", pdf(text), all);
    }

    /** A valid one-page PDF whose text layer contains `text` (ASCII only, as the standard font requires). */
    public static byte[] pdf(String text) {
        String stream = "BT /F1 18 Tf 72 720 Td (" + text + ") Tj ET";
        String[] objects = {
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            "<< /Length " + stream.length() + " >>\nstream\n" + stream + "\nendstream",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        };
        StringBuilder out = new StringBuilder("%PDF-1.4\n");
        var offsets = new ArrayList<Integer>();
        for (int i = 0; i < objects.length; i++) {
            offsets.add(out.length());
            out.append(i + 1).append(" 0 obj\n").append(objects[i]).append("\nendobj\n");
        }
        int xref = out.length();
        out.append("xref\n0 ").append(objects.length + 1).append("\n0000000000 65535 f \n");
        for (int offset : offsets) out.append(String.format("%010d 00000 n \n", offset));
        out.append("trailer\n<< /Size ").append(objects.length + 1).append(" /Root 1 0 R >>\nstartxref\n").append(xref).append("\n%%EOF");
        return out.toString().getBytes(StandardCharsets.ISO_8859_1);
    }
}
