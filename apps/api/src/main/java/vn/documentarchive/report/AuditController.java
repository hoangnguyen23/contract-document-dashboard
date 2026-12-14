package vn.documentarchive.report;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.PageResult;
import vn.documentarchive.common.Text;

/** Read-only audit log for supervisors (their branch) and admins (everything). */
@RestController
@RequestMapping("/api/v1/audit-logs")
public class AuditController {
    public record Entry(long id, Instant at, UUID userId, String username, String branchCode, String action,
                       String targetType, String targetId, String detail, String ipAddress) {}

    private static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");
    private final JdbcClient jdbc;

    public AuditController(JdbcClient jdbc) { this.jdbc = jdbc; }

    @GetMapping
    PageResult<Entry> list(Actor actor, @RequestParam(required = false) String action,
                           @RequestParam(required = false) String username,
                           @RequestParam(required = false) String targetType,
                           @RequestParam(required = false) String targetId,
                           @RequestParam(required = false) String from, @RequestParam(required = false) String to,
                           @RequestParam(required = false) UUID branchId,
                           @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size) {
        actor.requireSupervisor();
        List<String> where = new ArrayList<>(List.of("true"));
        List<Object> params = new ArrayList<>();
        UUID branch = actor.scopeBranch(branchId);
        if (branch != null) { where.add("a.branch_id = ?"); params.add(branch); }
        if (action != null && !action.isBlank()) { where.add("a.action = ?"); params.add(action); }
        if (username != null && !username.isBlank()) { where.add("a.username like ?"); params.add(Text.likePattern(username.toLowerCase())); }
        if (targetType != null && !targetType.isBlank()) { where.add("a.target_type = ?"); params.add(targetType); }
        if (targetId != null && !targetId.isBlank()) { where.add("a.target_id = ?"); params.add(targetId); }
        LocalDate fromDate = Text.date(from, "from", "Từ ngày");
        LocalDate toDate = Text.date(to, "to", "Đến ngày");
        if (fromDate != null) { where.add("a.at >= ?"); params.add(java.sql.Timestamp.from(fromDate.atStartOfDay(VIETNAM).toInstant())); }
        if (toDate != null) { where.add("a.at < ?"); params.add(java.sql.Timestamp.from(toDate.plusDays(1).atStartOfDay(VIETNAM).toInstant())); }
        String filter = " where " + String.join(" and ", where);
        int p = PageResult.page(page), s = PageResult.size(size);
        long total = jdbc.sql("select count(*) from audit_logs a" + filter).params(params).query(Long.class).single();
        List<Object> paged = new ArrayList<>(params);
        paged.add(s);
        paged.add(p * s);
        var items = jdbc.sql("""
                select a.id, a.at, a.user_id, a.username, b.code, a.action, a.target_type, a.target_id, a.detail, a.ip_address
                from audit_logs a left join branches b on b.id = a.branch_id""" + filter + " order by a.id desc limit ? offset ?")
                .params(paged)
                .query((rs, n) -> new Entry(rs.getLong(1), rs.getTimestamp(2).toInstant(), rs.getObject(3, UUID.class),
                        rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8),
                        rs.getString(9), rs.getString(10)))
                .list();
        return new PageResult<>(items, total, p, s);
    }
}
