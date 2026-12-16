package vn.documentarchive.insight;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.document.PartyExtractor;

/**
 * Two views of history built from what the archive already records (the tables and the audit log), nothing new
 * is stored: the 360° timeline of a customer (dossiers, papers signed and expiring, changes of representative,
 * powers of attorney, paper folders lent), and the replay of one dossier, from which the browser rebuilds the
 * dossier as it stood at any moment ("time machine").
 */
@RestController
@RequestMapping("/api/v1")
class Timelines {
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern REVIEW = Pattern.compile(": (Đạt|Trả lại|Chưa rà soát)(?: – (.*))?$");
    private static final Map<String, String> STATUS_BY_LABEL = Map.of("Đang bổ sung", "IN_PROGRESS", "Đã đủ", "COMPLETE",
            "Lưu trữ", "ARCHIVED", "Đã tiêu hủy", "DISPOSED");

    /** at is an instant; day is set instead for things that happen on a calendar day (signed, expires). */
    record Event(String id, Instant at, LocalDate day, String lane, String kind, String title, String detail, String tone,
                 UUID dossierId, String dossierCode, UUID documentId, String by) {}
    record CustomerTimeline(UUID customerId, String customerName, LocalDate today, List<String> lanes, List<Event> events) {}

    record ReplayVersion(int versionNo, Instant uploadedAt, String uploadedByName, String originalName) {}
    record ReplayDocument(UUID id, String title, String typeCode, String typeName, Instant createdAt, String createdByName,
                          Instant deletedAt, boolean linked, Instant linkedAt, LocalDate expiresOn, List<ReplayVersion> versions) {}
    record ReplayEvent(long seq, Instant at, String kind, String title, String detail, String by, UUID documentId, String from,
                       String to, Integer versionNo) {}
    record Replay(UUID dossierId, String code, String title, String kind, Instant createdAt, Instant now, String currentStatus,
                  List<ReplayDocument> documents, List<ReplayEvent> events) {}

    private final JdbcClient jdbc;
    private final AccessGrants access;

    Timelines(JdbcClient jdbc, AccessGrants access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    @GetMapping("/customers/{id}/timeline")
    CustomerTimeline customer(Actor actor, @PathVariable UUID id) {
        var customer = jdbc.sql("select name, branch_id, created_at from customers where id = ?").param(id)
                .query((rs, n) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getTimestamp(3).toInstant()})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy khách hàng."));
        actor.requireBranch((UUID) customer[1]);
        var events = new ArrayList<Event>();
        events.add(new Event("customer", (Instant) customer[2], null, "Hồ sơ", "CUSTOMER_CREATED", "Tiếp nhận khách hàng",
                customer[0].toString(), "indigo", null, null, null, null));

        // Dossiers: opened, confirmed, archived, reopened, disposed.
        var dossiers = jdbc.sql("""
                select d.id, d.code, d.title, d.kind, d.created_at, d.completed_at, d.archived_at, d.status, cu.display_name, dt.name
                from dossiers d left join users cu on cu.id = d.created_by left join dossier_types dt on dt.code = d.type_code
                where d.customer_id = ? order by d.created_at""").param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getTimestamp(5).toInstant(), instant(rs.getTimestamp(6)), instant(rs.getTimestamp(7)), rs.getString(8), rs.getString(9),
                        rs.getString(10)}).list();
        Map<UUID, String> codes = new HashMap<>();
        for (Object[] d : dossiers) {
            UUID dossier = (UUID) d[0];
            String code = (String) d[1];
            codes.put(dossier, code);
            boolean legal = "LEGAL".equals(d[3]);
            events.add(new Event("dossier:" + dossier, (Instant) d[4], null, "Hồ sơ", "DOSSIER_CREATED",
                    legal ? "Lập hồ sơ pháp lý dùng chung" : "Mở hồ sơ " + (d[9] == null ? "" : ((String) d[9]).toLowerCase()),
                    code + " · " + d[2], "indigo", dossier, code, null, (String) d[8]));
        }
        audit(id).forEach(a -> {
            UUID dossier = UUID.fromString(a.targetId());
            String code = codes.get(dossier);
            switch (a.action()) {
                case "DOSSIER_STATUS" -> {
                    String to = a.detail() == null ? "" : a.detail().replaceAll("^.*→ ", "");
                    String tone = switch (to) { case "Đã đủ" -> "emerald"; case "Lưu trữ" -> "slate"; case "Đang bổ sung" -> "amber"; default -> "indigo"; };
                    String title = switch (to) {
                        case "Đã đủ" -> "Kiểm soát viên xác nhận đủ";
                        case "Lưu trữ" -> "Chuyển vào lưu trữ";
                        case "Đang bổ sung" -> "Mở lại để bổ sung";
                        default -> a.detail();
                    };
                    events.add(new Event("a" + a.id(), a.at(), null, "Hồ sơ", "DOSSIER_STATUS", title, code, tone, dossier, code, null, a.by()));
                }
                case "DOSSIER_DISPOSED" -> events.add(new Event("a" + a.id(), a.at(), null, "Hồ sơ", "DOSSIER_DISPOSED", "Tiêu hủy hồ sơ hết hạn lưu trữ",
                        code, "rose", dossier, code, null, a.by()));
                case "DOSSIER_LENT" -> events.add(new Event("a" + a.id(), a.at(), null, "Hồ sơ giấy", "DOSSIER_LENT", "Cho mượn hồ sơ giấy",
                        code + (a.detail() == null ? "" : " · " + a.detail()), "amber", dossier, code, null, a.by()));
                case "DOSSIER_RETURNED" -> events.add(new Event("a" + a.id(), a.at(), null, "Hồ sơ giấy", "DOSSIER_RETURNED", "Trả hồ sơ giấy về kho",
                        code, "emerald", dossier, code, null, a.by()));
                case "DOSSIER_LOCATION_SET" -> events.add(new Event("a" + a.id(), a.at(), null, "Hồ sơ giấy", "DOSSIER_LOCATION_SET", "Cất hồ sơ giấy vào kho",
                        code + (a.detail() == null ? "" : " · " + a.detail()), "slate", dossier, code, null, a.by()));
                default -> { }
            }
        });

        // Papers: uploaded, signed, expiring; sent back by a supervisor.
        var docs = jdbc.sql("""
                select doc.id, doc.dossier_id, doc.type_code, t.name, doc.title, doc.issued_on, doc.expires_on, doc.created_at, cu.display_name,
                  doc.details::text, left(v.content_text, 30000)
                from documents doc join dossiers d on d.id = doc.dossier_id join document_types t on t.code = doc.type_code
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                  left join users cu on cu.id = doc.created_by
                where d.customer_id = ? and doc.deleted_at is null order by doc.created_at""").param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDate.class), rs.getTimestamp(8).toInstant(),
                        rs.getString(9), details(rs.getString(10)), rs.getString(11)}).list();
        LocalDate today = LocalDate.now(VN);
        record Rep(LocalDate on, String name, UUID doc, UUID dossier) {}
        var reps = new ArrayList<Rep>();
        for (Object[] d : docs) {
            UUID doc = (UUID) d[0], dossier = (UUID) d[1];
            String type = (String) d[2], title = (String) d[4], code = codes.get(dossier);
            LocalDate issued = (LocalDate) d[5], expires = (LocalDate) d[6];
            @SuppressWarnings("unchecked") Map<String, String> details = (Map<String, String>) d[9];
            String text = (String) d[10];
            events.add(new Event("upload:" + doc, (Instant) d[7], null, "Giấy tờ", "DOCUMENT_UPLOADED", "Lưu " + d[3].toString().toLowerCase(),
                    title, "sky", dossier, code, doc, (String) d[8]));
            if (issued != null) {
                String what = switch (type) {
                    case "HOP_DONG" -> "Ký hợp đồng";
                    case "PHU_LUC" -> "Ký phụ lục hợp đồng";
                    case "UY_QUYEN" -> "Lập giấy ủy quyền";
                    case "BAO_LANH" -> "Phát hành bảo lãnh";
                    case "DKKD" -> "Đăng ký doanh nghiệp";
                    case "GIAY_TO_NDD" -> "Cấp căn cước người đại diện";
                    case "BIEN_BAN" -> "Lập biên bản";
                    case "BAO_CAO_TAI_CHINH" -> "Lập báo cáo tài chính";
                    default -> "Ngày văn bản";
                };
                String detail = title;
                if (type.equals("UY_QUYEN")) {
                    String grantor = name(details.get("grantor"), PartyExtractor.grantor(text));
                    String grantee = name(details.get("grantee"), PartyExtractor.grantee(text));
                    if (grantor != null || grantee != null) detail = (grantor == null ? "?" : grantor) + " ủy quyền cho " + (grantee == null ? "?" : grantee);
                }
                if (details.containsKey("amount")) detail += " · " + money(details.get("amount"));
                events.add(new Event("issued:" + doc, null, issued, "Hiệu lực", "DOCUMENT_ISSUED", what, detail, "indigo", dossier, code, doc, null));
            }
            if (expires != null) {
                long left = java.time.temporal.ChronoUnit.DAYS.between(today, expires);
                String tone = left < 0 ? "rose" : left <= 30 ? "amber" : "slate";
                String what = switch (type) {
                    case "UY_QUYEN" -> "Giấy ủy quyền hết hạn";
                    case "GIAY_TO_NDD" -> "Căn cước người đại diện hết hạn";
                    case "BAO_LANH" -> "Bảo lãnh hết hiệu lực";
                    case "HOP_DONG" -> "Hợp đồng đến hạn";
                    default -> "Giấy tờ hết hạn";
                };
                events.add(new Event("expires:" + doc, null, expires, "Hiệu lực", "DOCUMENT_EXPIRES", what, title, tone, dossier, code, doc, null));
            }
            if (type.equals("DKKD")) {
                String rep = name(details.get("representative"), PartyExtractor.legalRepresentative(text));
                if (rep != null) reps.add(new Rep(issued != null ? issued : ((Instant) d[7]).atZone(VN).toLocalDate(), rep, doc, dossier));
            }
        }
        reps.sort(Comparator.comparing(Rep::on));
        String before = null;
        for (Rep r : reps) {
            String folded = PartyExtractor.foldName(r.name());
            if (before == null) {
                events.add(new Event("rep:" + r.doc(), null, r.on(), "Người đại diện", "REPRESENTATIVE", "Người đại diện theo pháp luật",
                        r.name(), "indigo", r.dossier(), codes.get(r.dossier()), r.doc(), null));
            } else if (!before.equals(folded)) {
                events.add(new Event("rep:" + r.doc(), null, r.on(), "Người đại diện", "REPRESENTATIVE_CHANGED", "Đổi người đại diện",
                        r.name(), "amber", r.dossier(), codes.get(r.dossier()), r.doc(), null));
            }
            before = folded;
        }
        jdbc.sql("""
                select a.id, a.at, a.username, a.detail, doc.id, doc.dossier_id from audit_logs a
                  join documents doc on doc.id::text = a.target_id join dossiers d on d.id = doc.dossier_id
                where a.target_type = 'DOCUMENT' and a.action = 'DOCUMENT_REVIEWED' and d.customer_id = ? and a.detail like '%: Trả lại%'
                order by a.id""").param(id)
                .query((rs, n) -> new Event("a" + rs.getLong(1), rs.getTimestamp(2).toInstant(), null, "Kiểm soát", "DOCUMENT_REJECTED",
                        "Tài liệu bị trả lại", rs.getString(4), "rose", rs.getObject(6, UUID.class), codes.get(rs.getObject(6, UUID.class)),
                        rs.getObject(5, UUID.class), rs.getString(3)))
                .list().forEach(events::add);
        jdbc.sql("""
                select o.id, o.due_on, d.id, d.code, o.borrower_name from dossier_loans o join dossiers d on d.id = o.dossier_id
                where d.customer_id = ? and o.returned_at is null""").param(id)
                .query((rs, n) -> {
                    LocalDate due = rs.getObject(2, LocalDate.class);
                    return new Event("due:" + rs.getObject(1, UUID.class), null, due, "Hồ sơ giấy", "LOAN_DUE",
                            due.isBefore(today) ? "Quá hạn trả hồ sơ giấy" : "Hạn trả hồ sơ giấy", rs.getString(4) + " · " + rs.getString(5),
                            due.isBefore(today) ? "rose" : "amber", rs.getObject(3, UUID.class), rs.getString(4), null, null);
                }).list().forEach(events::add);

        events.sort(Comparator.comparing(Timelines::sortKey));
        return new CustomerTimeline(id, customer[0].toString(), today,
                List.of("Hồ sơ", "Giấy tờ", "Hiệu lực", "Người đại diện", "Kiểm soát", "Hồ sơ giấy"), events);
    }

    /** Everything needed to rebuild the dossier at any moment of its life, oldest first. */
    @GetMapping("/dossiers/{id}/replay")
    Replay replay(Actor actor, @PathVariable UUID id) {
        var dossier = jdbc.sql("select d.code, d.title, d.kind, d.created_at, d.branch_id, d.status, cu.display_name from dossiers d left join users cu on cu.id = d.created_by where d.id = ?")
                .param(id).query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant(),
                        rs.getObject(5, UUID.class), rs.getString(6), rs.getString(7)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        access.requireRead(actor, (UUID) dossier[4], id);
        var versions = new HashMap<UUID, List<ReplayVersion>>();
        jdbc.sql("""
                select v.document_id, v.version_no, v.uploaded_at, u.display_name, v.original_name from document_versions v
                  join documents doc on doc.id = v.document_id left join users u on u.id = v.uploaded_by
                where doc.dossier_id = ? or doc.id in (select document_id from dossier_document_links where dossier_id = ?)
                order by v.version_no""").params(id, id)
                .query((rs, n) -> {
                    versions.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                            .add(new ReplayVersion(rs.getInt(2), rs.getTimestamp(3).toInstant(), rs.getString(4), rs.getString(5)));
                    return 0;
                }).list();
        var documents = jdbc.sql("""
                select doc.id, doc.title, doc.type_code, t.name, doc.created_at, cu.display_name, doc.deleted_at, l.linked_at, doc.expires_on
                from documents doc join document_types t on t.code = doc.type_code left join users cu on cu.id = doc.created_by
                  left join dossier_document_links l on l.document_id = doc.id and l.dossier_id = ?
                where doc.dossier_id = ? or l.dossier_id is not null order by doc.created_at""").params(id, id)
                .query((rs, n) -> {
                    UUID doc = rs.getObject(1, UUID.class);
                    var linkedAt = rs.getTimestamp(8);
                    return new ReplayDocument(doc, rs.getString(2), rs.getString(3), rs.getString(4), rs.getTimestamp(5).toInstant(),
                            rs.getString(6), instant(rs.getTimestamp(7)), linkedAt != null, instant(linkedAt), rs.getObject(9, LocalDate.class),
                            versions.getOrDefault(doc, List.of()));
                }).list();
        var events = new ArrayList<ReplayEvent>();
        events.add(new ReplayEvent(0, (Instant) dossier[3], "DOSSIER_CREATED", "Lập hồ sơ", dossier[0] + " – " + dossier[1], (String) dossier[6],
                null, null, "IN_PROGRESS", null));
        var titles = new HashMap<UUID, String>();
        documents.forEach(d -> titles.put(d.id(), d.title()));
        String docIds = documents.stream().map(d -> "'" + d.id() + "'").reduce((a, b) -> a + "," + b).orElse("null");
        jdbc.sql("""
                select a.id, a.at, a.action, a.detail, coalesce(u.display_name, a.username), a.target_type, a.target_id from audit_logs a
                  left join users u on u.id = a.user_id
                where (a.target_type = 'DOSSIER' and a.target_id = ?) or (a.target_type = 'DOCUMENT' and a.target_id in (""" + docIds + "))"
                        + " order by a.id")
                .param(id.toString())
                .query((rs, n) -> {
                    String action = rs.getString(3), detail = rs.getString(4);
                    UUID doc = rs.getString(6).equals("DOCUMENT") ? UUID.fromString(rs.getString(7)) : null;
                    String title = doc == null ? null : titles.get(doc);
                    Instant at = rs.getTimestamp(2).toInstant();
                    long seq = rs.getLong(1);
                    String by = rs.getString(5);
                    return switch (action) {
                        case "DOSSIER_STATUS" -> {
                            String[] parts = detail == null ? new String[0] : detail.split(" → ");
                            yield parts.length == 2 ? new ReplayEvent(seq, at, "STATUS", "Đổi trạng thái", detail, by, null,
                                    STATUS_BY_LABEL.get(parts[0]), STATUS_BY_LABEL.get(parts[1]), null) : null;
                        }
                        case "DOSSIER_DISPOSED" -> new ReplayEvent(seq, at, "STATUS", "Tiêu hủy hồ sơ", detail, by, null, "ARCHIVED", "DISPOSED", null);
                        case "DOSSIER_SEALED" -> new ReplayEvent(seq, at, "SEALED", "Niêm phong số", detail, by, null, null, null, null);
                        case "DOSSIER_UPDATED" -> new ReplayEvent(seq, at, "DOSSIER_UPDATED", "Sửa thông tin hồ sơ", detail, by, null, null, null, null);
                        case "DOSSIER_LENT", "DOSSIER_RETURNED", "DOSSIER_LOCATION_SET" -> new ReplayEvent(seq, at, "PAPER",
                                action.equals("DOSSIER_LENT") ? "Cho mượn hồ sơ giấy" : action.equals("DOSSIER_RETURNED") ? "Trả hồ sơ giấy" : "Cất vào kho",
                                detail, by, null, null, null, null);
                        case "DOCUMENT_LINKED", "DOCUMENT_UNLINKED" -> new ReplayEvent(seq, at, action.equals("DOCUMENT_LINKED") ? "LINKED" : "UNLINKED",
                                action.equals("DOCUMENT_LINKED") ? "Liên kết giấy tờ dùng chung" : "Bỏ liên kết giấy tờ", detail, by, null, null, null, null);
                        case "DOCUMENT_UPLOADED" -> new ReplayEvent(seq, at, "DOC_ADDED", "Thêm tài liệu", title, by, doc, null, null, 1);
                        case "DOCUMENT_VERSION_ADDED" -> new ReplayEvent(seq, at, "VERSION_ADDED", "Thêm phiên bản mới", title + " · " + detail, by, doc,
                                null, null, versionOf(detail));
                        case "DOCUMENT_UPDATED" -> new ReplayEvent(seq, at, "DOC_UPDATED", "Sửa thông tin tài liệu", title, by, doc, null, null, null);
                        case "DOCUMENT_DELETED" -> new ReplayEvent(seq, at, "DOC_DELETED", "Xóa tài liệu", title, by, doc, null, null, null);
                        case "DOCUMENT_REVIEWED" -> {
                            var m = detail == null ? null : REVIEW.matcher(detail);
                            if (m == null || !m.find()) yield null;
                            String status = switch (m.group(1)) { case "Đạt" -> "ACCEPTED"; case "Trả lại" -> "REJECTED"; default -> "PENDING"; };
                            yield new ReplayEvent(seq, at, "REVIEW", status.equals("REJECTED") ? "Trả lại tài liệu" : status.equals("ACCEPTED")
                                    ? "Rà soát: đạt" : "Bỏ kết quả rà soát", title + (m.group(2) == null ? "" : " – " + m.group(2)), by, doc, null, status, null);
                        }
                        case "ANNOTATION_ADDED" -> new ReplayEvent(seq, at, "NOTE", "Ghi chú trên tài liệu", detail, by, doc, null, null, null);
                        default -> null;
                    };
                }).list().stream().filter(java.util.Objects::nonNull).forEach(events::add);
        // Linked papers: their place in the dossier starts when they were linked.
        return new Replay(id, (String) dossier[0], (String) dossier[1], (String) dossier[2], (Instant) dossier[3], Instant.now(),
                (String) dossier[5], documents, events);
    }

    private record AuditRow(long id, Instant at, String action, String detail, String targetId, String by) {}

    private List<AuditRow> audit(UUID customerId) {
        return jdbc.sql("""
                select a.id, a.at, a.action, a.detail, a.target_id, coalesce(u.display_name, a.username) from audit_logs a
                  left join users u on u.id = a.user_id
                where a.target_type = 'DOSSIER' and a.action in ('DOSSIER_STATUS', 'DOSSIER_DISPOSED', 'DOSSIER_LENT', 'DOSSIER_RETURNED', 'DOSSIER_LOCATION_SET')
                  and a.target_id in (select id::text from dossiers where customer_id = ?)
                order by a.id""").param(customerId)
                .query((rs, n) -> new AuditRow(rs.getLong(1), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6))).list();
    }

    private static Integer versionOf(String detail) {
        var m = detail == null ? null : Pattern.compile("Phiên bản (\\d+)").matcher(detail);
        return m != null && m.find() ? Integer.valueOf(m.group(1)) : null;
    }

    private static String sortKey(Event e) {
        Instant at = e.at() != null ? e.at() : e.day().atTime(12, 0).atZone(VN).toInstant();
        return String.format("%020d", at.toEpochMilli() + 10_000_000_000_000L) + e.id();
    }

    private static String name(String confirmed, String fromText) {
        if (confirmed != null && !confirmed.isBlank()) return confirmed.strip();
        if (fromText == null) return null;
        var out = new StringBuilder();
        for (String word : fromText.split(" ")) {
            if (word.isEmpty()) continue;
            if (!out.isEmpty()) out.append(' ');
            out.append(Character.toUpperCase(word.charAt(0))).append(word.substring(1));
        }
        return out.toString();
    }

    private static String money(String digits) {
        try {
            return String.format(java.util.Locale.forLanguageTag("vi-VN"), "%,d đồng", Long.parseLong(digits.replaceAll("\\D", "")));
        } catch (NumberFormatException ex) {
            return digits;
        }
    }

    private static Instant instant(java.sql.Timestamp t) {
        return t == null ? null : t.toInstant();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, String> details(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            Map<String, Object> raw = JSON.readValue(json, Map.class);
            var out = new HashMap<String, String>();
            raw.forEach((k, v) -> { if (v != null) out.put(k, v.toString()); });
            return out;
        } catch (RuntimeException ex) {
            return Map.of();
        }
    }
}
