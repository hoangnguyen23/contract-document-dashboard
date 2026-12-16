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

    /** Where the chain first breaks: the entry whose content or link no longer matches. */
    public record Break(long chainNo, long id, Instant at, String action, String reason) {}
    public record Verification(boolean intact, long entries, Long lastChainNo, String lastHash, Break firstBreak, Boolean anchorMatches,
                               Instant checkedAt) {}

    /**
     * Recomputes every entry's hash and checks that each one points at the one before. A changed entry, a deleted one
     * or a reordering shows up as the first break. Removing the newest entries leaves a shorter valid chain, so the
     * result also gives the last entry number and hash, and checks an earlier one (the anchor) when it is passed back.
     */
    @GetMapping("/verify")
    Verification verify(Actor actor, @RequestParam(required = false) Long anchorNo, @RequestParam(required = false) String anchorHash) {
        actor.requireAdmin();
        var stats = jdbc.sql("select count(*), max(chain_no) from audit_logs")
                .query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
        Break broken = jdbc.sql("""
                select chain_no, id, at, action,
                  case when chain_no <> coalesce(before_no, 0) + 1 then 'MISSING'
                       when hash <> expected then 'CHANGED'
                       else 'LINK' end
                from (select a.*, lag(chain_no) over w as before_no, lag(hash) over w as before_hash, audit_entry_hash(a) as expected
                      from audit_logs a window w as (order by chain_no)) a
                where chain_no <> coalesce(before_no, 0) + 1 or hash <> expected
                   or prev_hash is distinct from before_hash
                order by chain_no limit 1""")
                .query((rs, n) -> new Break(rs.getLong(1), rs.getLong(2), rs.getTimestamp(3).toInstant(), rs.getString(4),
                        switch (rs.getString(5)) {
                            case "MISSING" -> "Thiếu dòng nhật ký ngay trước dòng này (đã bị xóa).";
                            case "CHANGED" -> "Nội dung dòng này đã bị sửa sau khi ghi.";
                            default -> "Liên kết tới dòng trước không khớp (dòng trước đã bị sửa hoặc thay thế).";
                        }))
                .optional().orElse(null);
        String lastHash = stats[0] == 0 ? null : jdbc.sql("select hash from audit_logs where chain_no = ?").param(stats[1])
                .query(String.class).single();
        Boolean anchorMatches = anchorNo == null || anchorHash == null ? null : jdbc.sql("select hash from audit_logs where chain_no = ?")
                .param(anchorNo).query(String.class).optional().map(h -> h.equals(anchorHash.strip().toLowerCase())).orElse(false);
        boolean intact = broken == null && !Boolean.FALSE.equals(anchorMatches);
        var result = new Verification(intact, stats[0], stats[0] == 0 ? null : stats[1], lastHash, broken, anchorMatches, Instant.now());
        audit.record(actor, "AUDIT_VERIFIED", "AUDIT", null, intact
                ? "Toàn vẹn: " + stats[0] + " dòng, dòng cuối số " + stats[1]
                : broken != null ? "Phát hiện sai lệch từ dòng số " + broken.chainNo() : "Mốc kiểm tra lần trước (dòng số " + anchorNo + ") không còn khớp");
        return result;
    }

    /** One link of the chain with exactly the fields its hash covers, so the browser can recompute it on its own. */
    public record ChainEntry(long chainNo, long id, String atUtc, Instant at, String userId, String username, String branchId,
                             String branchCode, String action, String targetType, String targetId, String detail, String ipAddress,
                             String prevHash, String hash, boolean valid) {}
    public record Chain(List<ChainEntry> entries, long lastChainNo, String separator) {}

    /**
     * A stretch of the chain (newest first, or ending before a chain number), for the chain view: each entry with the
     * values its SHA-256 is computed from. valid says whether the stored hash still matches; the browser checks again
     * itself and also that each entry points at the hash of the one before.
     */
    @GetMapping("/chain")
    Chain chain(Actor actor, @RequestParam(required = false) Long before, @RequestParam(required = false) Integer limit) {
        actor.requireAdmin();
        int size = limit == null ? 24 : Math.clamp(limit, 2, 200);
        long last = jdbc.sql("select coalesce(max(chain_no), 0) from audit_logs").query(Long.class).single();
        var entries = jdbc.sql("""
                select a.chain_no, a.id, to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), a.at, coalesce(a.user_id::text, ''),
                  coalesce(a.username, ''), coalesce(a.branch_id::text, ''), b.code, a.action, coalesce(a.target_type, ''),
                  coalesce(a.target_id, ''), coalesce(a.detail, ''), coalesce(a.ip_address, ''), coalesce(a.prev_hash, ''), a.hash,
                  a.hash = audit_entry_hash(a)
                from audit_logs a left join branches b on b.id = a.branch_id
                where a.chain_no < ? order by a.chain_no desc limit ?""")
                .params(before == null ? Long.MAX_VALUE : before, size)
                .query((rs, n) -> new ChainEntry(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getTimestamp(4).toInstant(), rs.getString(5),
                        rs.getString(6), rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12),
                        rs.getString(13), rs.getString(14), rs.getString(15), rs.getBoolean(16)))
                .list();
        return new Chain(entries, last, "\u001f");
    }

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
