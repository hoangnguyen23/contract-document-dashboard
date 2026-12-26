package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class AuthTest extends ApiTest {

    @Test
    void loginReturnsTheUserAndWrongPasswordIsRejected() {
        var client = anonymous();
        assertThat(client.login("t.staff", "wrong-password").expect(401).code()).isEqualTo("INVALID_CREDENTIALS");
        var session = client.login("T.Staff", PASSWORD).expect(200).json();
        assertThat(session.path("authenticated").asBoolean()).isTrue();
        assertThat(session.path("user").path("role").asString()).isEqualTo("STAFF");
        assertThat(session.path("user").path("branchCode").asString()).isEqualTo("TA");
    }

    @Test
    void anonymousCallsAreRejected() {
        anonymous().get("/api/v1/customers").expect(401);
    }

    @Test
    void writesWithoutCsrfTokenAreRejected() {
        var client = as("t.staff");
        client.postWithoutCsrf("/api/v1/customers", Map.of("name", "Không CSRF", "taxCode", randomTaxCode())).expect(403);
    }

    @Test
    void fiveFailedLoginsBlockFurtherAttempts() {
        jdbc.sql("""
                insert into users (username, display_name, role, branch_id, password_hash)
                select 't.locked.out', 'Khóa tạm', 'STAFF', branch_id, password_hash from users where username = 't.staff'
                on conflict (username) do nothing""").update();
        var client = anonymous();
        for (int i = 0; i < 5; i++) client.login("t.locked.out", "wrong-password").expect(401);
        assertThat(client.login("t.locked.out", PASSWORD).expect(429).code()).isEqualTo("RATE_LIMITED");
    }

    /** The refused sign-in must leave its line in the audit log: alerts about repeated failures count these lines. */
    @Test
    void failedLoginsStayInTheAuditLog() {
        String name = "t.unknown." + java.util.UUID.randomUUID().toString().substring(0, 8);
        var client = anonymous();
        client.login(name, "wrong-password").expect(401);
        client.login(name, "wrong-password").expect(401);
        assertThat(jdbc.sql("select count(*) from audit_logs where action = 'LOGIN_FAILED' and username = ?").param(name)
                .query(Long.class).single()).isEqualTo(2);
    }

    @Test
    void lockedAccountsCannotLogInAndOpenSessionsEnd() {
        jdbc.sql("""
                insert into users (username, display_name, role, branch_id, password_hash)
                select 't.to.lock', 'Sẽ bị khóa', 'STAFF', branch_id, password_hash from users where username = 't.staff'
                on conflict (username) do update set active = true""").update();
        var client = as("t.to.lock");
        jdbc.sql("update users set active = false where username = 't.to.lock'").update();
        client.get("/api/v1/customers").expect(401);
        anonymous().login("t.to.lock", PASSWORD).expect(401);
    }

    @Test
    void usersCanChangeTheirOwnPassword() {
        jdbc.sql("""
                insert into users (username, display_name, role, branch_id, password_hash)
                select 't.password', 'Đổi mật khẩu', 'STAFF', branch_id, password_hash from users where username = 't.staff'
                on conflict (username) do nothing""").update();
        var client = as("t.password");
        client.post("/api/v1/session/password", Map.of("currentPassword", "wrong", "newPassword", "New-Password-2")).expect(400);
        client.post("/api/v1/session/password", Map.of("currentPassword", PASSWORD, "newPassword", "short")).expect(400);
        client.post("/api/v1/session/password", Map.of("currentPassword", PASSWORD, "newPassword", "New-Password-2")).expect(204);
        anonymous().login("t.password", "New-Password-2").expect(200);
        jdbc.sql("delete from users where username = 't.password'").update();
    }
}
