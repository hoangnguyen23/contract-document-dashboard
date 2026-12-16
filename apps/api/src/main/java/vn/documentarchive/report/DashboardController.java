package vn.documentarchive.report;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;

/** Headline numbers for the home page, limited to the user's branch unless they are an admin. */
@RestController
@RequestMapping("/api/v1/dashboard")
public class DashboardController {
    public record BranchRow(UUID branchId, String branchCode, String branchName, long customers, long dossiers, long documents) {}
    public record TypeRow(String typeCode, String typeName, long documents) {}
    /** One calendar month (Vietnam time), first day as yyyy-MM-01. */
    public record MonthRow(String month, long count) {}

    private final JdbcClient jdbc;

    public DashboardController(JdbcClient jdbc) { this.jdbc = jdbc; }

    @GetMapping
    Map<String, Object> summary(Actor actor, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        String dossierScope = branch == null ? "" : " and d.branch_id = '" + branch + "'";
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("customers", count("select count(*) from customers c where true"
                + (branch == null ? "" : " and c.branch_id = '" + branch + "'")));
        Map<String, Long> dossiers = new LinkedHashMap<>();
        for (String status : List.of("IN_PROGRESS", "COMPLETE", "ARCHIVED"))
            dossiers.put(status, count("select count(*) from dossiers d where d.kind = 'BUSINESS' and d.status = '" + status + "'" + dossierScope));
        body.put("dossiers", dossiers);
        String docs = " from documents doc join dossiers d on d.id = doc.dossier_id where doc.deleted_at is null" + dossierScope;
        body.put("documents", count("select count(*)" + docs));
        body.put("documentsThisMonth", count("select count(*)" + docs + " and doc.created_at >= date_trunc('month', now())"));
        body.put("expiringSoon", count("select count(*)" + docs + " and doc.expires_on between current_date and current_date + 30"));
        body.put("expired", count("select count(*)" + docs + " and doc.expires_on < current_date"));
        body.put("pendingScan", count("""
                select count(*) from documents doc join dossiers d on d.id = doc.dossier_id
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                where doc.deleted_at is null and v.scan_status = 'PENDING'""" + dossierScope));
        // Work waiting for someone, shown as links at the top of the home page; every count is scoped like the rest.
        Map<String, Long> todo = new LinkedHashMap<>();
        todo.put("rejectedDocuments", count("select count(*)" + docs + " and doc.review_status = 'REJECTED' and d.status = 'IN_PROGRESS'"));
        todo.put("overdueLoans", count("select count(*) from dossier_loans o join dossiers d on d.id = o.dossier_id"
                + " where o.returned_at is null and o.due_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date" + dossierScope));
        if (actor.isSupervisorOrAdmin()) {
            todo.put("retentionDue", count("select count(*) from dossiers d where d.status = 'ARCHIVED' and not d.legal_hold"
                    + " and dossier_retention_until(d.id) <= current_date"
                    + " and not exists (select 1 from dossier_disposals x where x.dossier_id = d.id and x.status = 'PROPOSED')" + dossierScope));
            if (actor.isAdmin()) todo.put("pendingDisposals", count("select count(*) from dossier_disposals where status = 'PROPOSED'"));
            todo.put("pendingAccessRequests", count("select count(*) from access_grants g join dossiers d on d.id = g.dossier_id"
                    + " where g.status = 'PENDING'" + dossierScope));
            todo.put("openAlerts", count("select count(*) from access_alerts where status = 'OPEN'"
                    + (actor.isAdmin() ? "" : " and branch_id = '" + actor.branchId() + "'")));
        }
        body.put("todo", todo);
        body.put("byType", jdbc.sql("""
                select t.code, t.name, count(x.id) from document_types t
                  left join (select doc.id, doc.type_code""" + docs + """
                  ) x on x.type_code = t.code
                group by t.code, t.name, t.sort_order order by t.sort_order""")
                .query((rs, n) -> new TypeRow(rs.getString(1), rs.getString(2), rs.getLong(3))).list());
        List<BranchRow> branches = new ArrayList<>();
        if (actor.isAdmin()) {
            branches = jdbc.sql("""
                    select b.id, b.code, b.name,
                      (select count(*) from customers c where c.branch_id = b.id),
                      (select count(*) from dossiers d where d.branch_id = b.id and d.kind = 'BUSINESS'),
                      (select count(*) from documents doc join dossiers d on d.id = doc.dossier_id
                         where d.branch_id = b.id and doc.deleted_at is null)
                    from branches b order by b.code""")
                    .query((rs, n) -> new BranchRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                            rs.getLong(4), rs.getLong(5), rs.getLong(6))).list();
        }
        body.put("byBranch", branches);
        // Counted per calendar month in Vietnam time, in one pass over the last 12 months of rows.
        String since = " >= (date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') - interval '11 months') at time zone 'Asia/Ho_Chi_Minh'";
        body.put("uploadsByMonth", lastTwelveMonths("""
                select date_trunc('month', v.uploaded_at at time zone 'Asia/Ho_Chi_Minh') as month, count(*) as n
                from document_versions v join documents doc on doc.id = v.document_id join dossiers d on d.id = doc.dossier_id
                where v.uploaded_at""" + since + dossierScope + " group by 1"));
        // Every document target in the log is a document that still exists (documents are only soft-deleted), so
        // without a branch scope there is no need to join them.
        body.put("openedByMonth", lastTwelveMonths(
                "select date_trunc('month', a.at at time zone 'Asia/Ho_Chi_Minh') as month, count(*) as n from audit_logs a"
                + (branch == null ? "" : " join documents doc on doc.id::text = a.target_id join dossiers d on d.id = doc.dossier_id")
                + " where a.target_type = 'DOCUMENT' and a.action in ('DOCUMENT_VIEWED', 'DOCUMENT_DOWNLOADED') and a.at"
                + since + dossierScope + " group by 1"));
        body.put("expiringByMonth", months("select to_char(m, 'YYYY-MM-DD'), (select count(*)" + docs
                + " and doc.expires_on >= greatest(m::date, current_date) and doc.expires_on < (m + interval '1 month')::date)"
                + " from generate_series(date_trunc('month', current_date), date_trunc('month', current_date) + interval '11 months',"
                + " interval '1 month') m"));
        body.put("storedBytes", count("""
                select coalesce(sum(v.size_bytes), 0) from document_versions v join documents doc on doc.id = v.document_id
                  join dossiers d on d.id = doc.dossier_id where doc.deleted_at is null""" + dossierScope));
        return body;
    }

    /** Each of the last 12 months, oldest first, with its n from a query grouped by month (missing months are 0). */
    private List<MonthRow> lastTwelveMonths(String groupedSql) {
        return months("select to_char(m, 'YYYY-MM-DD'), coalesce(x.n, 0) from generate_series("
                + "date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') - interval '11 months', "
                + "date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh'), interval '1 month') m "
                + "left join (" + groupedSql + ") x on x.month = m order by m");
    }

    private List<MonthRow> months(String sql) {
        return jdbc.sql(sql).query((rs, n) -> new MonthRow(rs.getString(1), rs.getLong(2))).list();
    }

    private long count(String sql) {
        return jdbc.sql(sql).query(Long.class).single();
    }
}
