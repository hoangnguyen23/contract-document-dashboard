package vn.documentarchive.security;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Looks through the last two days of the audit log for unusual access and records one alert per rule, person and
 * time window. Windows are fixed (for example 10:00–11:00, or a calendar day in Vietnam time), so running again only
 * updates the count of an alert that is still open; a closed alert is not reopened for the same window.
 */
@Service
public class AlertDetector {
    private static final String VIEWS = "a.action in ('DOCUMENT_VIEWED', 'DOCUMENT_DOWNLOADED')";
    private static final String RECENT = "a.at > now() - interval '48 hours' and a.username is not null";
    private static final String DAY = "date_trunc('day', a.at at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh'";

    private final JdbcClient jdbc;

    public AlertDetector(JdbcClient jdbc) { this.jdbc = jdbc; }

    @Scheduled(fixedDelay = 5 * 60 * 1000, initialDelay = 60 * 1000)
    public void scheduled() {
        detect();
    }

    /** Runs every enabled rule; returns how many alerts were created or updated. */
    @Transactional
    public int detect() {
        int changed = 0;
        var rules = jdbc.sql("select code, threshold, window_minutes from access_alert_rules where enabled")
                .query((rs, n) -> new Object[] {rs.getString(1), rs.getInt(2), rs.getInt(3)}).list();
        for (Object[] rule : rules) {
            String code = (String) rule[0];
            int threshold = (Integer) rule[1], minutes = (Integer) rule[2];
            String bin = "date_bin(make_interval(mins => " + minutes + "), a.at, timestamptz '2000-01-01 00:00:00+07')";
            String sql = switch (code) {
                case "BULK_ACCESS" -> grouped(bin, minutes, "count(*)", VIEWS, "lượt xem/tải tài liệu");
                case "OFF_HOURS" -> grouped(DAY, 1440, "count(*)", VIEWS + " and (extract(hour from a.at at time zone 'Asia/Ho_Chi_Minh') not between 7 and 18"
                        + " or extract(isodow from a.at at time zone 'Asia/Ho_Chi_Minh') = 7)", "lượt xem/tải ngoài giờ");
                case "MANY_CUSTOMERS" -> grouped(DAY, 1440, "count(distinct d.customer_id)", VIEWS, "khách hàng khác nhau");
                case "BULK_EXPORT" -> grouped(bin, minutes, "count(*)", "a.action in ('DOSSIER_EXPORTED', 'DOCUMENTS_EXPORTED', 'AUDIT_EXPORTED')",
                        "lần xuất dữ liệu");
                case "LOGIN_FAILURES" -> grouped(bin, minutes, "count(*)", "a.action = 'LOGIN_FAILED'", "lần đăng nhập sai");
                default -> null;
            };
            if (sql == null) continue;
            changed += jdbc.sql(sql).params(code, threshold).update();
        }
        return changed;
    }

    /**
     * An insert-or-update of alerts from the log grouped by person and window. The branch is the person's branch, from
     * the log entry or, for failed sign-ins (which have no user yet), from the user with that name.
     */
    private static String grouped(String window, int minutes, String measure, String condition, String unit) {
        boolean customers = measure.contains("customer_id");
        String from = "audit_logs a left join users u on u.username = a.username"
                + (customers ? " join documents doc on doc.id::text = a.target_id join dossiers d on d.id = doc.dossier_id" : "");
        return """
                insert into access_alerts (rule_code, user_id, username, branch_id, window_start, window_end, first_at, last_at, event_count, detail)
                select ?, max(u.id::text)::uuid, a.username, coalesce(max(a.branch_id::text), max(u.branch_id::text))::uuid,
                  %s, %s + make_interval(mins => %d), min(a.at), max(a.at), %s,
                  %s || ' %s'
                from %s
                where %s and %s
                group by a.username, %s
                having %s >= ?
                on conflict (rule_code, username, window_start) do update set
                  event_count = excluded.event_count, last_at = excluded.last_at, detail = excluded.detail, updated_at = now()
                where access_alerts.status = 'OPEN' and access_alerts.event_count <> excluded.event_count"""
                .formatted(window, window, minutes, measure, measure + "::text", unit, from, RECENT, condition, window, measure);
    }
}
