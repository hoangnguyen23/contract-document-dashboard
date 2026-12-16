package vn.documentarchive.insight;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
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

/**
 * Pictures of the archive as a whole, scoped like every list (own branch, or all for an admin): how dossiers flow
 * from their type through review to their status, on which days papers expire, the store room as a map, and the
 * morning list of each person's waiting work. Read-only; nothing is stored or logged.
 */
@RestController
@RequestMapping("/api/v1")
class Reports {
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");

    record FlowNode(String id, String label, int layer, long value, Double avgDays) {}
    record FlowLink(String source, String target, long value) {}
    record Flow(List<FlowNode> nodes, List<FlowLink> links, long dossiers, long reopened) {}

    record ExpiringDoc(UUID id, String title, String typeName, String customerName, UUID dossierId, String dossierCode, String dossierStatus) {}
    record ExpiryDay(LocalDate date, int count, List<ExpiringDoc> documents) {}
    record ExpiryCalendar(LocalDate from, LocalDate to, LocalDate today, int total, int max, List<ExpiryDay> days) {}

    record MapDossier(UUID id, String code, String title, String customerName, String status, String borrowerName, LocalDate dueOn,
                      boolean overdue) {}
    record MapLocation(UUID id, String code, String name, Integer capacity, boolean active, String branchCode, List<MapDossier> dossiers) {}
    record StorageMap(List<MapLocation> locations, List<MapDossier> unfiled) {}

    record WorkItem(String kind, String title, String subtitle, String to, String tone, Instant at, Long days, boolean mine) {}
    record WorkSection(String key, String title, String hint, String tone, long total, List<WorkItem> items) {}
    record MyWork(String greeting, String displayName, LocalDate today, List<WorkSection> sections) {}

    private final JdbcClient jdbc;

    Reports(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Sankey of business dossiers: dossier type → whether any document was sent back during review → status now.
     * The average days from opening to confirmation is given for each status reached through confirmation.
     */
    @GetMapping("/reports/flow")
    Flow flow(Actor actor, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        var rows = jdbc.sql("""
                select coalesce(dt.name, 'Chưa phân loại'), d.status,
                  exists (select 1 from audit_logs a join documents doc on doc.id::text = a.target_id
                          where a.target_type = 'DOCUMENT' and a.action = 'DOCUMENT_REVIEWED' and a.detail like '%: Trả lại%'
                            and doc.dossier_id = d.id),
                  extract(epoch from (d.completed_at - d.created_at)) / 86400.0,
                  (select count(*) from audit_logs a where a.target_type = 'DOSSIER' and a.target_id = d.id::text
                     and a.action = 'DOSSIER_STATUS' and a.detail like '%→ Đang bổ sung')
                from dossiers d left join dossier_types dt on dt.code = d.type_code
                where d.kind = 'BUSINESS'""" + (branch == null ? "" : " and d.branch_id = ?"))
                .params(branch == null ? List.of() : List.of(branch))
                .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getBoolean(3), rs.getObject(4) == null ? null : rs.getDouble(4),
                        rs.getLong(5)}).list();
        Map<String, Long> nodeValue = new LinkedHashMap<>();
        Map<String, double[]> nodeDays = new LinkedHashMap<>();
        Map<String, Long> links = new LinkedHashMap<>();
        long reopened = 0;
        for (Object[] r : rows) {
            String type = "type:" + r[0];
            String review = (Boolean) r[2] ? "review:rejected" : "review:clean";
            String status = "status:" + r[1];
            if ((Long) r[4] > 0) reopened++;
            nodeValue.merge(type, 1L, Long::sum);
            nodeValue.merge(review, 1L, Long::sum);
            nodeValue.merge(status, 1L, Long::sum);
            links.merge(type + "|" + review, 1L, Long::sum);
            links.merge(review + "|" + status, 1L, Long::sum);
            if (r[3] != null) {
                double[] acc = nodeDays.computeIfAbsent(status, k -> new double[2]);
                acc[0] += (Double) r[3];
                acc[1]++;
            }
        }
        var nodes = new ArrayList<FlowNode>();
        for (var e : nodeValue.entrySet()) {
            String id = e.getKey();
            int layer = id.startsWith("type:") ? 0 : id.startsWith("review:") ? 1 : 2;
            String label = switch (id) {
                case "review:rejected" -> "Có tài liệu bị trả lại";
                case "review:clean" -> "Không bị trả lại";
                case "status:IN_PROGRESS" -> "Đang bổ sung";
                case "status:COMPLETE" -> "Đã đủ, chờ lưu trữ";
                case "status:ARCHIVED" -> "Lưu trữ";
                case "status:DISPOSED" -> "Đã tiêu hủy";
                default -> id.substring(id.indexOf(':') + 1);
            };
            double[] days = nodeDays.get(id);
            nodes.add(new FlowNode(id, label, layer, e.getValue(), days == null || days[1] == 0 ? null : Math.round(days[0] / days[1] * 10) / 10.0));
        }
        var linkList = links.entrySet().stream().map(e -> {
            String[] p = e.getKey().split("\\|");
            return new FlowLink(p[0], p[1], e.getValue());
        }).toList();
        return new Flow(nodes, linkList, rows.size(), reopened);
    }

    /** Documents expiring per day, from three months back to a year ahead, for a calendar heat map. */
    @GetMapping("/reports/expiry-calendar")
    ExpiryCalendar expiryCalendar(Actor actor, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        LocalDate today = LocalDate.now(VN);
        LocalDate from = today.minusDays(90), to = today.plusDays(365);
        Map<LocalDate, List<ExpiringDoc>> byDay = new LinkedHashMap<>();
        jdbc.sql("""
                select doc.expires_on, doc.id, doc.title, t.name, c.name, d.id, d.code, d.status
                from documents doc join dossiers d on d.id = doc.dossier_id join customers c on c.id = d.customer_id
                  join document_types t on t.code = doc.type_code
                where doc.deleted_at is null and d.status <> 'DISPOSED' and doc.expires_on between ? and ?"""
                        + (branch == null ? "" : " and d.branch_id = ?") + " order by doc.expires_on, doc.title")
                .params(branch == null ? List.of(from, to) : List.of(from, to, branch))
                .query((rs, n) -> {
                    byDay.computeIfAbsent(rs.getObject(1, LocalDate.class), k -> new ArrayList<>())
                            .add(new ExpiringDoc(rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
                                    rs.getObject(6, UUID.class), rs.getString(7), rs.getString(8)));
                    return 0;
                }).list();
        var days = byDay.entrySet().stream().map(e -> new ExpiryDay(e.getKey(), e.getValue().size(), e.getValue())).toList();
        int total = days.stream().mapToInt(ExpiryDay::count).sum();
        int max = days.stream().mapToInt(ExpiryDay::count).max().orElse(0);
        return new ExpiryCalendar(from, to, today, total, max, days);
    }

    /** Every store-room location with the folders it holds and which of them are out on loan. */
    @GetMapping("/storage-map")
    StorageMap storageMap(Actor actor, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        List<Object> params = branch == null ? List.of() : List.of(branch);
        Map<UUID, List<MapDossier>> byLocation = new LinkedHashMap<>();
        var unfiled = new ArrayList<MapDossier>();
        jdbc.sql("""
                select d.id, d.code, d.title, c.name, d.status, o.borrower_name, o.due_on,
                  o.id is not null and o.due_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date, d.location_id
                from dossiers d join customers c on c.id = d.customer_id
                  left join dossier_loans o on o.dossier_id = d.id and o.returned_at is null
                where d.kind = 'BUSINESS' and d.status <> 'DISPOSED'""" + (branch == null ? "" : " and d.branch_id = ?") + " order by d.code")
                .params(params)
                .query((rs, n) -> {
                    var dossier = new MapDossier(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                            rs.getString(6), rs.getObject(7, LocalDate.class), rs.getBoolean(8));
                    UUID location = rs.getObject(9, UUID.class);
                    if (location == null) unfiled.add(dossier);
                    else byLocation.computeIfAbsent(location, k -> new ArrayList<>()).add(dossier);
                    return 0;
                }).list();
        var locations = jdbc.sql("select l.id, l.code, l.name, l.capacity, l.active, b.code from storage_locations l join branches b on b.id = l.branch_id"
                        + (branch == null ? "" : " where l.branch_id = ?") + " order by b.code, l.code")
                .params(params)
                .query((rs, n) -> new MapLocation(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), (Integer) rs.getObject(4),
                        rs.getBoolean(5), rs.getString(6), byLocation.getOrDefault(rs.getObject(1, UUID.class), List.of())))
                .list();
        return new StorageMap(locations, unfiled);
    }

    /** The morning list: what is waiting for this person, most urgent kinds first; the user's own items lead each kind. */
    @GetMapping("/my-work")
    MyWork myWork(Actor actor) {
        UUID branch = actor.scopeBranch(null);
        String scope = branch == null ? "" : " and d.branch_id = '" + branch + "'";
        String me = "'" + actor.id() + "'";
        var sections = new ArrayList<WorkSection>();
        int hour = java.time.LocalTime.now(VN).getHour();
        String greeting = hour < 11 ? "Chào buổi sáng" : hour < 14 ? "Chào buổi trưa" : hour < 18 ? "Chào buổi chiều" : "Chào buổi tối";

        sections.add(section("rejected", "Tài liệu bị trả lại cần sửa", "Kiểm soát viên đã trả lại, kèm lý do. Sửa rồi tải phiên bản mới.", "rose", """
                select 'DOCUMENT', doc.title, d.code || ' · ' || coalesce(doc.review_note, ''), '/dossiers/' || d.id || '?doc=' || doc.id,
                  doc.reviewed_at, null::bigint, doc.created_by = %s
                from documents doc join dossiers d on d.id = doc.dossier_id
                where doc.deleted_at is null and doc.review_status = 'REJECTED' and d.status = 'IN_PROGRESS'%s
                order by doc.created_by = %s desc, doc.reviewed_at""".formatted(me, scope, me)));
        if (actor.isSupervisorOrAdmin()) {
            sections.add(section("ready", "Hồ sơ đủ giấy tờ, chờ xác nhận", "Danh mục đã đủ và không còn tài liệu bị trả lại.", "emerald", """
                    select 'DOSSIER', d.code || ' – ' || d.title, c.name, '/dossiers/' || d.id, d.updated_at, null::bigint, false
                    from dossiers d join customers c on c.id = d.customer_id cross join lateral dossier_checklist_counts(d.id) cl
                    where d.kind = 'BUSINESS' and d.status = 'IN_PROGRESS' and cl.total > 0 and cl.met = cl.total
                      and not exists (select 1 from documents doc where doc.dossier_id = d.id and doc.deleted_at is null and doc.review_status = 'REJECTED')%s
                    order by d.updated_at""".formatted(scope)));
            sections.add(section("review", "Tài liệu chưa rà soát", "Tài liệu mới trong hồ sơ đang bổ sung, chưa ai đánh dấu đạt hay trả lại.", "indigo", """
                    select 'DOCUMENT', doc.title, d.code || ' · ' || c.name, '/dossiers/' || d.id || '?doc=' || doc.id, doc.updated_at,
                      (current_date - doc.updated_at::date)::bigint, false
                    from documents doc join dossiers d on d.id = doc.dossier_id join customers c on c.id = d.customer_id
                    where doc.deleted_at is null and doc.review_status = 'PENDING' and d.status = 'IN_PROGRESS' and d.kind = 'BUSINESS'%s
                    order by doc.updated_at""".formatted(scope)));
        }
        sections.add(section("stale", "Hồ sơ treo lâu", "Đang bổ sung nhưng hơn 7 ngày không có thay đổi nào.", "amber", """
                select 'DOSSIER', d.code || ' – ' || d.title, c.name || ' · còn thiếu ' || (cl.total - cl.met) || ' loại giấy tờ',
                  '/dossiers/' || d.id, d.updated_at, (current_date - d.updated_at::date)::bigint, d.created_by = %s
                from dossiers d join customers c on c.id = d.customer_id cross join lateral dossier_checklist_counts(d.id) cl
                where d.kind = 'BUSINESS' and d.status = 'IN_PROGRESS' and d.updated_at < now() - interval '7 days'%s
                order by d.created_by = %s desc, d.updated_at""".formatted(me, scope, me)));
        sections.add(section("unreadable", "Tệp đọc chữ lỗi hoặc bị chặn", "Máy không đọc được chữ hoặc tệp bị nhiễm mã độc; nên chụp/quét lại.", "rose", """
                select 'DOCUMENT', doc.title, d.code || ' · ' || case when v.scan_status = 'INFECTED' then 'nhiễm mã độc' else 'không đọc được chữ' end,
                  '/dossiers/' || d.id || '?doc=' || doc.id, v.uploaded_at, null::bigint, v.uploaded_by = %s
                from documents doc join dossiers d on d.id = doc.dossier_id
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                where doc.deleted_at is null and d.status <> 'DISPOSED' and (v.ocr_status = 'FAILED' or v.scan_status = 'INFECTED')%s
                order by v.uploaded_at desc""".formatted(me, scope)));
        sections.add(section("expiring", "Giấy tờ sắp hết hạn (30 ngày)", "Nhắc khách hàng bổ sung bản mới trước khi hết hiệu lực.", "amber", """
                select 'DOCUMENT', doc.title, d.code || ' · ' || c.name, '/dossiers/' || d.id || '?doc=' || doc.id, null::timestamptz,
                  (doc.expires_on - current_date)::bigint, false
                from documents doc join dossiers d on d.id = doc.dossier_id join customers c on c.id = d.customer_id
                where doc.deleted_at is null and d.status <> 'DISPOSED' and doc.expires_on between current_date and current_date + 30%s
                order by doc.expires_on""".formatted(scope)));
        sections.add(section("loans", "Hồ sơ giấy quá hạn trả", "Liên hệ người mượn để nhận lại bản gốc.", "rose", """
                select 'DOSSIER', d.code || ' – ' || o.borrower_name, coalesce(o.borrower_unit, '') || ' · hạn ' || to_char(o.due_on, 'DD/MM/YYYY'),
                  '/dossiers/' || d.id, o.lent_at, ((now() at time zone 'Asia/Ho_Chi_Minh')::date - o.due_on)::bigint, o.lent_by = %s
                from dossier_loans o join dossiers d on d.id = o.dossier_id
                where o.returned_at is null and o.due_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date%s
                order by o.due_on""".formatted(me, scope)));
        if (actor.isSupervisorOrAdmin()) {
            sections.add(section("access", "Yêu cầu xem hồ sơ chờ duyệt", "Chi nhánh khác xin quyền xem tạm thời.", "indigo", """
                    select 'ACCESS', d.code || ' – ' || coalesce(u.display_name, ''), g.reason, '/access-requests', g.created_at, null::bigint, false
                    from access_grants g join dossiers d on d.id = g.dossier_id left join users u on u.id = g.requester_id
                    where g.status = 'PENDING'%s order by g.created_at""".formatted(scope)));
        }
        sections.add(section("notes", "Ghi chú chưa xử lý trên tài liệu", "Ghi chú đồng nghiệp đánh dấu trên trang tài liệu, chưa ai bấm \"Đã xử lý\".", "sky", """
                select 'DOCUMENT', doc.title, 'Trang ' || a.page || ' · ' || u.display_name || ': ' || a.body,
                  '/dossiers/' || d.id || '?doc=' || doc.id, a.created_at, null::bigint, doc.created_by = %s
                from document_annotations a join documents doc on doc.id = a.document_id join dossiers d on d.id = doc.dossier_id
                  join users u on u.id = a.created_by
                where a.deleted_at is null and a.resolved_at is null and doc.deleted_at is null and d.status = 'IN_PROGRESS'
                  and a.created_by <> %s%s
                order by doc.created_by = %s desc, a.created_at desc""".formatted(me, me, scope, me)));
        return new MyWork(greeting, actor.displayName(), LocalDate.now(VN), sections);
    }

    private WorkSection section(String key, String title, String hint, String tone, String sql) {
        long total = jdbc.sql("select count(*) from (" + sql + ") x").query(Long.class).single();
        var items = jdbc.sql(sql + " limit 8").query((rs, n) -> new WorkItem(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4),
                tone, rs.getTimestamp(5) == null ? null : rs.getTimestamp(5).toInstant(), (Long) rs.getObject(6), rs.getBoolean(7))).list();
        return new WorkSection(key, title, hint, tone, total, items);
    }
}
