package vn.documentarchive.admin;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.auth.PasswordHash;
import vn.documentarchive.auth.SessionService;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Role;
import vn.documentarchive.common.Text;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {
    public record User(UUID id, String username, String displayName, String email, Role role, UUID branchId,
                       String branchCode, String branchName, boolean active, Instant createdAt, boolean twoFactorEnabled) {}
    record UserRequest(String username, String displayName, String email, Role role, UUID branchId, Boolean active,
                       String password) {}
    record PasswordRequest(String password) {}

    private static final String SELECT = """
            select u.id, u.username, u.display_name, u.email, u.role, u.branch_id, b.code, b.name, u.active, u.created_at, u.totp_secret is not null
            from users u left join branches b on b.id = u.branch_id""";
    private final JdbcClient jdbc;
    private final AuditService audit;

    public UserController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @GetMapping
    List<User> list(Actor actor) {
        actor.requireAdmin();
        return jdbc.sql(SELECT + " order by u.role, u.username").query(this::map).list();
    }

    @PostMapping
    User create(Actor actor, @RequestBody UserRequest body) {
        actor.requireAdmin();
        String username = Text.required(body.username(), "username", 60, "Tên đăng nhập").toLowerCase();
        if (!username.matches("[a-z0-9._-]{3,60}"))
            throw ApiException.badRequest("username", "Tên đăng nhập gồm 3–60 ký tự a-z, 0-9, dấu chấm, gạch ngang hoặc gạch dưới.");
        SessionService.validatePassword(body.password(), "password");
        Role role = role(body);
        UUID id = jdbc.sql("""
                insert into users (username, display_name, email, password_hash, role, branch_id)
                values (?, ?, ?, ?, ?, ?) returning id""")
                .params(username, Text.required(body.displayName(), "displayName", 120, "Họ tên"),
                        Text.optional(body.email(), "email", 200, "Email"), PasswordHash.encode(body.password()),
                        role.name(), branch(role, body.branchId(), null))
                .query(UUID.class).single();
        audit.record(actor, "USER_CREATED", "USER", id, username + " (" + role + ")");
        return find(id);
    }

    @PutMapping("/{id}")
    User update(Actor actor, @PathVariable UUID id, @RequestBody UserRequest body) {
        actor.requireAdmin();
        User existing = find(id);
        Role role = role(body);
        boolean active = body.active() == null || body.active();
        if (id.equals(actor.id()) && (!active || role != Role.ADMIN))
            throw ApiException.badRequest("role", "Bạn không thể tự khóa hoặc hạ quyền tài khoản của mình.");
        jdbc.sql("update users set display_name = ?, email = ?, role = ?, branch_id = ?, active = ? where id = ?")
                .params(Text.required(body.displayName(), "displayName", 120, "Họ tên"),
                        Text.optional(body.email(), "email", 200, "Email"), role.name(), branch(role, body.branchId(), existing.branchId()),
                        active, id)
                .update();
        if (!active) jdbc.sql("delete from sessions where user_id = ?").param(id).update();
        audit.record(actor, "USER_UPDATED", "USER", id, role + (active ? "" : ", đã khóa"));
        return find(id);
    }

    @PostMapping("/{id}/password")
    ResponseEntity<Void> resetPassword(Actor actor, @PathVariable UUID id, @RequestBody PasswordRequest body) {
        actor.requireAdmin();
        find(id);
        SessionService.validatePassword(body.password(), "password");
        jdbc.sql("update users set password_hash = ? where id = ?").params(PasswordHash.encode(body.password()), id).update();
        jdbc.sql("delete from sessions where user_id = ?").param(id).update();
        audit.record(actor, "PASSWORD_RESET", "USER", id, null);
        return ResponseEntity.noContent().build();
    }

    /** For a user who lost their phone: turns two-step sign-in off so they can sign in with the password and set it up again. */
    @PostMapping("/{id}/two-factor/reset")
    ResponseEntity<Void> resetTwoFactor(Actor actor, @PathVariable UUID id) {
        actor.requireAdmin();
        find(id);
        jdbc.sql("update users set totp_secret = null, totp_pending_secret = null, totp_last_step = null where id = ?").param(id).update();
        jdbc.sql("delete from sessions where user_id = ?").param(id).update();
        audit.record(actor, "TWO_FACTOR_RESET", "USER", id, null);
        return ResponseEntity.noContent().build();
    }

    private Role role(UserRequest body) {
        if (body.role() == null) throw ApiException.badRequest("role", "Vai trò là bắt buộc.");
        return body.role();
    }

    /** A closed branch cannot receive new people, but someone already in it can still be edited without being moved. */
    private UUID branch(Role role, UUID branchId, UUID currentBranch) {
        if (role == Role.ADMIN) return branchId;
        if (branchId == null) throw ApiException.badRequest("branchId", "Nhân viên và kiểm soát viên phải thuộc một chi nhánh.");
        if (branchId.equals(currentBranch)) return branchId;
        boolean exists = jdbc.sql("select count(*) from branches where id = ? and active").param(branchId).query(Long.class).single() > 0;
        if (!exists) throw ApiException.badRequest("branchId", "Chi nhánh không tồn tại hoặc đã ngừng hoạt động.");
        return branchId;
    }

    private User find(UUID id) {
        return jdbc.sql(SELECT + " where u.id = ?").param(id).query(this::map).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy người dùng."));
    }

    private User map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new User(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                Role.valueOf(rs.getString(5)), rs.getObject(6, UUID.class), rs.getString(7), rs.getString(8),
                rs.getBoolean(9), rs.getTimestamp(10).toInstant(), rs.getBoolean(11));
    }
}
