package vn.documentarchive.common;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Append-only record of who did what; never updated or deleted by the application. */
@Service
public class AuditService {
    private final JdbcClient jdbc;

    public AuditService(JdbcClient jdbc) { this.jdbc = jdbc; }

    public void record(Actor actor, String action, String targetType, Object targetId, String detail) {
        record(actor == null ? null : actor.id(), actor == null ? null : actor.username(),
                actor == null ? null : actor.branchId(), action, targetType, targetId, detail,
                actor == null ? null : actor.ipAddress());
    }

    public void record(UUID userId, String username, UUID branchId, String action, String targetType,
                       Object targetId, String detail, String ip) {
        String text = detail == null ? null : detail.length() > 1000 ? detail.substring(0, 1000) : detail;
        jdbc.sql("""
                insert into audit_logs (user_id, username, branch_id, action, target_type, target_id, detail, ip_address)
                values (?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(userId, username, branchId, action, targetType, targetId == null ? null : targetId.toString(), text, ip)
                .update();
    }
}
