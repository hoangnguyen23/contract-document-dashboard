package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import vn.documentarchive.auth.Totp;

class SecurityTest extends ApiTest {

    @Test
    void storedFilesAreEncryptedAtRest() throws Exception {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Mã hóa");
        String id = uploadPdf(staff, dossier, "Bimatkinhdoanh", Map.of()).expect(200).json().path("document").path("id").asString();
        UUID version = jdbc.sql("select id from document_versions where document_id = ?::uuid").param(id).query(UUID.class).single();
        String v = version.toString();
        byte[] onDisk = Files.readAllBytes(STORAGE.resolve(v.substring(0, 2)).resolve(v + ".bin"));
        assertThat(new String(onDisk, 0, 4, StandardCharsets.US_ASCII)).isEqualTo("DAE1");
        assertThat(new String(onDisk, StandardCharsets.ISO_8859_1)).doesNotContain("Bimatkinhdoanh").doesNotContain("%PDF");
        // Opening it through the API still gives the original file.
        assertThat(new String(staff.get("/api/v1/documents/" + id + "/versions/1/content").expect(200).body(), StandardCharsets.ISO_8859_1))
                .startsWith("%PDF").contains("Bimatkinhdoanh");
    }

    @Test
    void twoStepSignInWithAnAuthenticatorApp() {
        String username = "t.2fa." + UUID.randomUUID().toString().substring(0, 8);
        as("t.admin").post("/api/v1/users", Map.of("username", username, "displayName", "Thử 2 lớp", "role", "STAFF",
                "branchId", branchA.toString(), "password", PASSWORD)).expect(200);
        var user = as(username);
        String secret = user.post("/api/v1/session/two-factor/setup", Map.of()).expect(200).text("secret");
        user.post("/api/v1/session/two-factor/enable", Map.of("code", "000000")).expect(400);
        user.post("/api/v1/session/two-factor/enable", Map.of("code", now(secret))).expect(204);
        assertThat(user.get("/api/v1/session").json().path("user").path("twoFactorEnabled").asBoolean()).isTrue();

        // The password alone is no longer enough; the code is asked for as a second step.
        var client = anonymous();
        assertThat(client.login(username, PASSWORD).expect(401).code()).isEqualTo("TWO_FACTOR_REQUIRED");
        assertThat(client.post("/api/v1/session/login", Map.of("username", username, "password", PASSWORD, "code", "123456"))
                .expect(401).code()).isEqualTo("INVALID_TWO_FACTOR_CODE");
        // The code used when turning it on cannot be replayed; wait for the next one instead of sleeping.
        jdbc.sql("update users set totp_last_step = totp_last_step - 2 where username = ?").param(username).update();
        client.post("/api/v1/session/login", Map.of("username", username, "password", PASSWORD, "code", now(secret))).expect(200);
        assertThat(anonymous().post("/api/v1/session/login", Map.of("username", username, "password", PASSWORD, "code", now(secret)))
                .expect(401).code()).isEqualTo("INVALID_TWO_FACTOR_CODE");

        // Lost phone: an admin turns it off and the password works again.
        String id = client.get("/api/v1/session").json().path("user").path("id").asString();
        as("t.staff").post("/api/v1/users/" + id + "/two-factor/reset", Map.of()).expect(403);
        as("t.admin").post("/api/v1/users/" + id + "/two-factor/reset", Map.of()).expect(204);
        client.get("/api/v1/dossiers").expect(401);
        as(username).post("/api/v1/session/two-factor/disable", Map.of("password", "sai")).expect(400);
    }

    @Test
    void idleSessionsEnd() {
        var staff = as("t.staff");
        staff.get("/api/v1/dossiers").expect(200);
        assertThat(staff.get("/api/v1/session").json().path("idleMinutes").asInt()).isEqualTo(30);
        jdbc.sql("update sessions set last_seen_at = now() - interval '31 minutes' where user_id = (select id from users where username = 't.staff')").update();
        staff.get("/api/v1/dossiers").expect(401);
        assertThat(staff.get("/api/v1/session").json().path("authenticated").asBoolean()).isFalse();
    }

    private static String now(String secret) {
        return Totp.code(secret, Totp.step(Instant.now().getEpochSecond()));
    }
}
