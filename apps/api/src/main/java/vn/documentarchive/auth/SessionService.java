package vn.documentarchive.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Role;

/** Opaque database sessions; the browser keeps only a random token in an HttpOnly cookie. */
@Service
public class SessionService {
    public record Session(String tokenDigest, String csrfToken, UUID userId, Instant expiresAt) {}
    public record Issued(Session session, String token) {}
    public record SessionUser(UUID id, String username, String displayName, String email, Role role,
                              UUID branchId, String branchCode, String branchName, boolean active, boolean twoFactorEnabled) {}

    private static final Duration ANONYMOUS = Duration.ofHours(1);
    private final JdbcClient jdbc;
    private final AuditService audit;
    private final LoginRateLimiter limiter;
    private final Duration lifetime;
    private final Duration idle;

    public SessionService(JdbcClient jdbc, AuditService audit, LoginRateLimiter limiter,
                          @Value("${archive.session-hours:8}") int hours,
                          @Value("${archive.idle-minutes:30}") int idleMinutes) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.limiter = limiter;
        this.lifetime = Duration.ofHours(hours);
        this.idle = Duration.ofMinutes(idleMinutes);
    }

    public Optional<Session> resolve(String token) {
        if (token == null || token.length() > 100) return Optional.empty();
        // A signed-in session also ends after "idle" without requests; the timestamp is refreshed at most once a minute.
        var found = jdbc.sql("""
                select token_digest, csrf_token, user_id, expires_at, last_seen_at < now() - interval '1 minute' from sessions
                where token_digest = ? and expires_at > now() and (user_id is null or last_seen_at > now() - ?::interval)""")
                .params(PasswordHash.digest(token), idle.toSeconds() + " seconds")
                .query((rs, n) -> new Object[] {new Session(rs.getString(1), rs.getString(2), rs.getObject(3, UUID.class),
                        rs.getTimestamp(4).toInstant()), rs.getBoolean(5)})
                .optional();
        found.filter(f -> (Boolean) f[1]).ifPresent(f -> jdbc.sql("update sessions set last_seen_at = now() where token_digest = ?")
                .param(((Session) f[0]).tokenDigest()).update());
        return found.map(f -> (Session) f[0]);
    }

    public Issued issue(UUID userId) {
        String token = PasswordHash.randomToken();
        Instant expires = Instant.now().plus(userId == null ? ANONYMOUS : lifetime);
        Session session = new Session(PasswordHash.digest(token), PasswordHash.randomToken(), userId, expires);
        jdbc.sql("insert into sessions (token_digest, csrf_token, user_id, expires_at) values (?, ?, ?, ?)")
                .params(session.tokenDigest(), session.csrfToken(), userId, java.sql.Timestamp.from(expires)).update();
        return new Issued(session, token);
    }

    public Optional<SessionUser> user(UUID userId) {
        if (userId == null) return Optional.empty();
        return jdbc.sql("""
                select u.id, u.username, u.display_name, u.email, u.role, u.branch_id, b.code, b.name, u.active, u.totp_secret is not null
                from users u left join branches b on b.id = u.branch_id where u.id = ?""")
                .param(userId)
                .query((rs, n) -> new SessionUser(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4), Role.valueOf(rs.getString(5)), rs.getObject(6, UUID.class), rs.getString(7),
                        rs.getString(8), rs.getBoolean(9), rs.getBoolean(10)))
                .optional();
    }

    /** A refused sign-in is still committed: rolling back would also remove its line from the audit log. */
    @Transactional(noRollbackFor = ApiException.class)
    public Issued login(Session current, String username, String password, String code, String ip) {
        String name = username == null ? "" : username.strip().toLowerCase();
        String key = name + "|" + ip;
        limiter.check(key);
        var found = jdbc.sql("select id, password_hash, active, branch_id, totp_secret, totp_last_step from users where username = ?")
                .param(name)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getObject(4, UUID.class),
                        rs.getString(5), rs.getObject(6, Long.class)})
                .optional();
        if (found.isEmpty() || password == null || !PasswordHash.matches(password, (String) found.get()[1]) || !(Boolean) found.get()[2]) {
            limiter.failed(key);
            audit.record(null, name.isEmpty() ? null : name, null, "LOGIN_FAILED", "USER", null, null, ip);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS",
                    "Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản đã bị khóa.", null);
        }
        UUID userId = (UUID) found.get()[0];
        String secret = (String) found.get()[4];
        if (secret != null) {
            // Second step: the password was right, now the code from the user's authenticator app.
            if (code == null || code.isBlank())
                throw new ApiException(HttpStatus.UNAUTHORIZED, "TWO_FACTOR_REQUIRED", "Nhập mã 6 số trong ứng dụng xác thực.", null);
            long step = Totp.verify(secret, code, Instant.now().getEpochSecond(), (Long) found.get()[5]);
            if (step < 0) {
                limiter.failed(key);
                audit.record(userId, name, (UUID) found.get()[3], "LOGIN_FAILED", "USER", userId, "Sai mã xác thực 2 lớp", ip);
                throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_TWO_FACTOR_CODE", "Mã xác thực không đúng hoặc đã hết hạn.", null);
            }
            jdbc.sql("update users set totp_last_step = ? where id = ?").params(step, userId).update();
        }
        limiter.succeeded(key);
        // Rotate the token so a pre-login session cannot be reused after authentication.
        if (current != null) jdbc.sql("delete from sessions where token_digest = ?").param(current.tokenDigest()).update();
        Issued issued = issue(userId);
        audit.record(userId, name, (UUID) found.get()[3], "LOGIN", "USER", userId, null, ip);
        return issued;
    }

    public void logout(Session current) {
        if (current != null) jdbc.sql("delete from sessions where token_digest = ?").param(current.tokenDigest()).update();
    }

    public void changePassword(UUID userId, String currentPassword, String newPassword) {
        String hash = jdbc.sql("select password_hash from users where id = ?").param(userId).query(String.class).single();
        if (currentPassword == null || !PasswordHash.matches(currentPassword, hash))
            throw ApiException.badRequest("currentPassword", "Mật khẩu hiện tại không đúng.");
        validatePassword(newPassword, "newPassword");
        jdbc.sql("update users set password_hash = ? where id = ?").params(PasswordHash.encode(newPassword), userId).update();
    }

    /** Starts turning on two-step sign-in: a new secret waits until the user proves their app shows the right code. */
    public Map<String, String> startTwoFactor(UUID userId) {
        var user = user(userId).orElseThrow();
        String secret = Totp.newSecret();
        jdbc.sql("update users set totp_pending_secret = ? where id = ?").params(secret, userId).update();
        return Map.of("secret", secret, "uri", Totp.uri("Kho hồ sơ", user.username(), secret));
    }

    public void enableTwoFactor(UUID userId, String code) {
        var row = jdbc.sql("select totp_pending_secret from users where id = ?").param(userId).query(String.class).optional();
        String pending = row.orElse(null);
        if (pending == null) throw ApiException.badRequest("code", "Hãy bắt đầu lại bước thiết lập.");
        long step = Totp.verify(pending, code, Instant.now().getEpochSecond(), null);
        if (step < 0) throw ApiException.badRequest("code", "Mã không đúng. Kiểm tra giờ trên điện thoại và thử mã mới.");
        jdbc.sql("update users set totp_secret = totp_pending_secret, totp_pending_secret = null, totp_last_step = ? where id = ?")
                .params(step, userId).update();
    }

    public void disableTwoFactor(UUID userId, String password) {
        String hash = jdbc.sql("select password_hash from users where id = ?").param(userId).query(String.class).single();
        if (password == null || !PasswordHash.matches(password, hash))
            throw ApiException.badRequest("password", "Mật khẩu không đúng.");
        jdbc.sql("update users set totp_secret = null, totp_pending_secret = null, totp_last_step = null where id = ?").param(userId).update();
    }

    public static void validatePassword(String password, String field) {
        if (password == null || password.length() < 8 || password.length() > 128)
            throw ApiException.badRequest(field, "Mật khẩu phải từ 8 đến 128 ký tự.");
    }

    public Map<String, Object> representation(Session session) {
        Map<String, Object> body = new LinkedHashMap<>();
        var user = user(session.userId());
        body.put("authenticated", user.isPresent());
        body.put("csrfToken", session.csrfToken());
        body.put("expiresAt", session.expiresAt());
        body.put("idleMinutes", idle.toMinutes());
        body.put("user", user.map(u -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", u.id());
            m.put("username", u.username());
            m.put("displayName", u.displayName());
            m.put("email", u.email());
            m.put("role", u.role());
            m.put("roles", java.util.List.of(u.role()));
            m.put("branchId", u.branchId());
            m.put("branchCode", u.branchCode());
            m.put("branchName", u.branchName());
            m.put("active", u.active());
            m.put("twoFactorEnabled", u.twoFactorEnabled());
            return m;
        }).orElse(null));
        return body;
    }

    @Scheduled(fixedDelay = 15 * 60 * 1000)
    void purgeExpired() {
        jdbc.sql("delete from sessions where expires_at < now()").update();
    }
}
