package vn.documentarchive.common;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import vn.documentarchive.live.LiveEvents;

/** Append-only record of who did what; never updated or deleted by the application. */
@Service
public class AuditService {
    private final JdbcClient jdbc;
    private final LiveEvents live;

    public AuditService(JdbcClient jdbc, LiveEvents live) {
        this.jdbc = jdbc;
        this.live = live;
    }

    public void record(Actor actor, String action, String targetType, Object targetId, String detail) {
        record(actor == null ? null : actor.id(), actor == null ? null : actor.username(),
                actor == null ? null : actor.branchId(), action, targetType, targetId, detail,
                actor == null ? null : actor.ipAddress(), actor == null ? null : actor.displayName());
    }

    public void record(UUID userId, String username, UUID branchId, String action, String targetType,
                       Object targetId, String detail, String ip) {
        record(userId, username, branchId, action, targetType, targetId, detail, ip, username);
    }

    private void record(UUID userId, String username, UUID branchId, String action, String targetType,
                        Object targetId, String detail, String ip, String displayName) {
        String text = detail == null ? null : detail.length() > 1000 ? detail.substring(0, 1000) : detail;
        jdbc.sql("""
                insert into audit_logs (user_id, username, branch_id, action, target_type, target_id, detail, ip_address)
                values (?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(userId, username, branchId, action, targetType, targetId == null ? null : targetId.toString(), text, ip)
                .update();
        // What changed is also pushed to the colleagues who have the app open (see LiveEvents).
        live.changed(action, targetType, targetId, username, displayName, text, branchId);
    }
}
