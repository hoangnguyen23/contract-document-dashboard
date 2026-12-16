package vn.documentarchive.security;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.PageResult;
import vn.documentarchive.common.Text;

/** Unusual-access alerts for supervisors (their branch) and admins (all), and the rules that raise them. */
@RestController
@RequestMapping("/api/v1")
public class AlertController {
    public record Alert(UUID id, String ruleCode, String ruleName, UUID userId, String username, String displayName,
                        String branchCode, Instant windowStart, Instant windowEnd, Instant firstAt, Instant lastAt, int eventCount,
                        String detail, String status, String resolutionNote, String resolvedByName, Instant resolvedAt) {}
    public record Rule(String code, String name, String description, boolean enabled, int threshold, int windowMinutes) {}
    record ResolveRequest(String status, String note) {}
    record RuleRequest(Boolean enabled, Integer threshold, Integer windowMinutes) {}
    public record ScanResult(int changed, long open) {}

    private static final String SELECT = """
            select a.id, a.rule_code, r.name, a.user_id, a.username, u.display_name, b.code, a.window_start, a.window_end,
              a.first_at, a.last_at, a.event_count, a.detail, a.status, a.resolution_note, ru.display_name, a.resolved_at
            from access_alerts a join access_alert_rules r on r.code = a.rule_code
              left join users u on u.id = a.user_id left join branches b on b.id = a.branch_id
              left join users ru on ru.id = a.resolved_by""";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final AlertDetector detector;

    public AlertController(JdbcClient jdbc, AuditService audit, AlertDetector detector) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.detector = detector;
    }

    @GetMapping("/access-alerts")
    PageResult<Alert> list(Actor actor, @RequestParam(required = false) String status,
                           @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size) {
        actor.requireSupervisor();
        var where = new ArrayList<String>();
        var params = new ArrayList<Object>();
        // Supervisors see alerts about people of their branch; alerts about admins (no branch) are for admins.
        if (!actor.isAdmin()) { where.add("a.branch_id = ?"); params.add(actor.branchId()); }
        if (status != null && !status.isBlank()) { where.add("a.status = ?"); params.add(status); }
        String filter = where.isEmpty() ? "" : " where " + String.join(" and ", where);
        int p = PageResult.page(page), s = PageResult.size(size);
        long total = jdbc.sql("select count(*) from access_alerts a" + filter).params(params).query(Long.class).single();
        var paged = new ArrayList<>(params);
        paged.add(s);
        paged.add(p * s);
        var items = jdbc.sql(SELECT + filter + " order by a.status = 'OPEN' desc, a.last_at desc limit ? offset ?").params(paged).query(this::map).list();
        return new PageResult<>(items, total, p, s);
    }

    /** Closes an alert: looked into and handled, or not a concern. Nobody closes an alert about themselves. */
    @PostMapping("/access-alerts/{id}/resolve")
    @Transactional
    Alert resolve(Actor actor, @PathVariable UUID id, @RequestBody ResolveRequest body) {
        actor.requireSupervisor();
        Alert alert = find(actor, id);
        if (!List.of("RESOLVED", "DISMISSED").contains(body.status() == null ? "" : body.status()))
            throw ApiException.badRequest("status", "Kết quả phải là Đã xử lý hoặc Không đáng ngại.");
        String note = Text.required(body.note(), "note", 1000, "Ghi chú xử lý");
        if (actor.username().equals(alert.username()))
            throw ApiException.forbidden("Cảnh báo về chính bạn phải do người khác xem xét.");
        if (!alert.status().equals("OPEN")) throw ApiException.conflict("ALERT_CLOSED", "Cảnh báo này đã được xử lý.");
        jdbc.sql("update access_alerts set status = ?, resolution_note = ?, resolved_by = ?, resolved_at = now(), updated_at = now() where id = ?")
                .params(body.status(), note, actor.id(), id).update();
        audit.record(actor, "ACCESS_ALERT_RESOLVED", "ACCESS_ALERT", id, alert.ruleName() + " – " + alert.username() + ": "
                + (body.status().equals("RESOLVED") ? "Đã xử lý" : "Không đáng ngại") + " – " + note);
        return find(actor, id);
    }

    /** Runs the detector now instead of waiting for the next run. */
    @PostMapping("/access-alerts/scan")
    ScanResult scan(Actor actor) {
        actor.requireSupervisor();
        int changed = detector.detect();
        long open = jdbc.sql("select count(*) from access_alerts where status = 'OPEN'" + (actor.isAdmin() ? "" : " and branch_id = ?"))
                .params(actor.isAdmin() ? List.of() : List.of(actor.branchId())).query(Long.class).single();
        return new ScanResult(changed, open);
    }

    @GetMapping("/access-alert-rules")
    List<Rule> rules(Actor actor) {
        actor.requireSupervisor();
        return jdbc.sql("select code, name, description, enabled, threshold, window_minutes from access_alert_rules order by sort_order")
                .query((rs, n) -> new Rule(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBoolean(4), rs.getInt(5), rs.getInt(6)))
                .list();
    }

    @PutMapping("/access-alert-rules/{code}")
    Rule updateRule(Actor actor, @PathVariable String code, @RequestBody RuleRequest body) {
        actor.requireAdmin();
        Rule current = rules(actor).stream().filter(r -> r.code().equals(code)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy quy tắc cảnh báo."));
        int threshold = body.threshold() == null ? current.threshold() : body.threshold();
        int window = body.windowMinutes() == null ? current.windowMinutes() : body.windowMinutes();
        if (threshold < 1 || threshold > 100_000) throw ApiException.badRequest("threshold", "Ngưỡng phải từ 1 trở lên.");
        if (window < 5 || window > 1440) throw ApiException.badRequest("windowMinutes", "Khoảng thời gian phải từ 5 đến 1440 phút.");
        boolean enabled = body.enabled() == null ? current.enabled() : body.enabled();
        jdbc.sql("update access_alert_rules set enabled = ?, threshold = ?, window_minutes = ? where code = ?")
                .params(enabled, threshold, window, code).update();
        audit.record(actor, "ACCESS_ALERT_RULES_UPDATED", "ACCESS_ALERT_RULE", code,
                current.name() + ": " + (enabled ? "bật" : "tắt") + ", ngưỡng " + threshold + ", " + window + " phút");
        return rules(actor).stream().filter(r -> r.code().equals(code)).findFirst().orElseThrow();
    }

    private Alert find(Actor actor, UUID id) {
        Alert alert = jdbc.sql(SELECT + " where a.id = ?").param(id).query(this::map).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy cảnh báo."));
        UUID branch = jdbc.sql("select branch_id from access_alerts where id = ?").param(id).query(UUID.class).optional().orElse(null);
        if (!actor.isAdmin() && !actor.branchId().equals(branch)) throw ApiException.notFound("Không tìm thấy cảnh báo.");
        return alert;
    }

    private Alert map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Alert(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5),
                rs.getString(6), rs.getString(7), rs.getTimestamp(8).toInstant(), rs.getTimestamp(9).toInstant(),
                rs.getTimestamp(10).toInstant(), rs.getTimestamp(11).toInstant(), rs.getInt(12), rs.getString(13), rs.getString(14),
                rs.getString(15), rs.getString(16), rs.getTimestamp(17) == null ? null : rs.getTimestamp(17).toInstant());
    }
}
