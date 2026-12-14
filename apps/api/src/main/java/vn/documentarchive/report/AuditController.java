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
import org.springframework.http.ResponseEntity;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Spreadsheet;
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
    private final AuditService audit;

    public AuditController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    public record AuditFilter(String action, String username, String targetType, String targetId, String from, String to,
                              UUID branchId) {}

    @GetMapping
    PageResult<Entry> list(Actor actor, AuditFilter filter, @RequestParam(required = false) Integer page,
                           @RequestParam(required = false) Integer size) {
        return query(actor, filter, PageResult.page(page), PageResult.size(size));
    }

    /** The filtered log as an Excel file, newest first, up to 10000 rows. Exporting is itself logged. */
    @GetMapping("/export.xlsx")
    ResponseEntity<byte[]> export(Actor actor, AuditFilter filter) {
        var result = query(actor, filter, 0, EXPORT_LIMIT);
        var columns = List.of(new Spreadsheet.Column("Thời điểm", 17), new Spreadsheet.Column("Người thực hiện", 22),
                new Spreadsheet.Column("Chi nhánh", 10), new Spreadsheet.Column("Hành động", 24), new Spreadsheet.Column("Đối tượng", 14),
                new Spreadsheet.Column("Mã đối tượng", 38), new Spreadsheet.Column("Chi tiết", 60), new Spreadsheet.Column("Địa chỉ IP", 16));
        var rows = result.items().stream().map(e -> java.util.Arrays.<Object>asList(e.at(), e.username(), e.branchCode(), e.action(),
                e.targetType(), e.targetId(), e.detail(), e.ipAddress())).toList();
        audit.record(actor, "AUDIT_EXPORTED", "AUDIT", null, rows.size() + " dòng nhật ký");
        return Spreadsheet.response("nhat-ky-" + Spreadsheet.today() + ".xlsx", Spreadsheet.build("Nhật ký", columns, rows));
    }

    private static final int EXPORT_LIMIT = 10_000;

    private PageResult<Entry> query(Actor actor, AuditFilter f, int p, int s) {
        String action = f.action(), username = f.username(), targetType = f.targetType(), targetId = f.targetId(),
                from = f.from(), to = f.to();
        UUID branchId = f.branchId();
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
