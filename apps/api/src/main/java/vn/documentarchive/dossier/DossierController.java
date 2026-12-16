package vn.documentarchive.dossier;

import java.time.Instant;
import java.time.Year;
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
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.PageResult;
import vn.documentarchive.common.Text;

/**
 * A dossier groups the documents of one customer for one purpose.
 * Lifecycle: IN_PROGRESS → COMPLETE → ARCHIVED; a supervisor may reopen a COMPLETE dossier.
 */
@RestController
@RequestMapping("/api/v1/dossiers")
public class DossierController {
    public enum Status { IN_PROGRESS, COMPLETE, ARCHIVED, DISPOSED }

    public record Dossier(UUID id, String code, UUID customerId, String customerName, String customerTaxCode,
                          UUID branchId, String branchCode, String branchName, String title, Status status, String note,
                          long documentCount, String createdByName, Instant createdAt, Instant updatedAt,
                          String completedByName, Instant completedAt, String archivedByName, Instant archivedAt,
                          String typeCode, String typeName, int requiredTotal, int requiredMet, String kind, long linkedCount) {}
    record DossierRequest(UUID customerId, String title, String note, String typeCode) {}
    record StatusRequest(Status status) {}

    private static final String SELECT = """
            select d.id, d.code, d.customer_id, c.name, c.tax_code, d.branch_id, b.code, b.name, d.title, d.status, d.note,
              (select count(*) from documents doc where doc.dossier_id = d.id and doc.deleted_at is null),
              cu.display_name, d.created_at, d.updated_at, co.display_name, d.completed_at, ar.display_name, d.archived_at,
              d.type_code, dt.name, cl.total, cl.met, d.kind,
              (select count(*) from dossier_document_links l join documents ld on ld.id = l.document_id
                 where l.dossier_id = d.id and ld.deleted_at is null)
            from dossiers d
              left join dossier_types dt on dt.code = d.type_code
              left join lateral dossier_checklist_counts(d.id) cl on true
              join customers c on c.id = d.customer_id
              join branches b on b.id = d.branch_id
              left join users cu on cu.id = d.created_by
              left join users co on co.id = d.completed_by
              left join users ar on ar.id = d.archived_by""";
    private final JdbcClient jdbc;
    private final AuditService audit;
    private final Checklist checklist;
    private final Consistency consistency;
    private final AccessGrants access;
    private final DossierSeals seals;

    public DossierController(JdbcClient jdbc, AuditService audit, Checklist checklist, Consistency consistency, AccessGrants access,
                             DossierSeals seals) {
        this.seals = seals;
        this.access = access;
        this.jdbc = jdbc;
        this.audit = audit;
        this.checklist = checklist;
        this.consistency = consistency;
    }

    @GetMapping
    PageResult<Dossier> list(Actor actor, @RequestParam(required = false) String q,
                             @RequestParam(required = false) Status status,
                             @RequestParam(required = false) UUID customerId,
                             @RequestParam(required = false) UUID branchId,
                             @RequestParam(required = false) String typeCode,
                             @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size) {
        // Customers' shared legal dossiers are reached from the customer page, not listed with business dossiers.
        List<String> where = new ArrayList<>(List.of("d.kind = 'BUSINESS'"));
        List<Object> params = new ArrayList<>();
        UUID branch = actor.scopeBranch(branchId);
        if (branch != null) { where.add("d.branch_id = ?"); params.add(branch); }
        if (status != null) { where.add("d.status = ?"); params.add(status.name()); }
        if (customerId != null) { where.add("d.customer_id = ?"); params.add(customerId); }
        if (typeCode != null && !typeCode.isBlank()) { where.add("d.type_code = ?"); params.add(typeCode); }
        if (q != null && !q.isBlank()) {
            where.add("(unaccent(lower(d.title)) like unaccent(lower(?)) or lower(d.code) like lower(?) "
                    + "or unaccent(lower(c.name)) like unaccent(lower(?)) or c.tax_code like ?)");
            String like = Text.likePattern(q);
            params.addAll(List.of(like, like, like, like));
        }
        String filter = where.isEmpty() ? "" : " where " + String.join(" and ", where);
        int p = PageResult.page(page), s = PageResult.size(size);
        long total = jdbc.sql("select count(*) from dossiers d join customers c on c.id = d.customer_id" + filter)
                .params(params).query(Long.class).single();
        List<Object> paged = new ArrayList<>(params);
        paged.add(s);
        paged.add(p * s);
        var items = jdbc.sql(SELECT + filter + " order by d.updated_at desc limit ? offset ?").params(paged).query(this::map).list();
        return new PageResult<>(items, total, p, s);
    }

    @GetMapping("/{id}")
    Dossier get(Actor actor, @PathVariable UUID id) {
        Dossier dossier = find(id);
        access.requireRead(actor, dossier.branchId(), id);
        return dossier;
    }

    @PostMapping
    Dossier create(Actor actor, @RequestBody DossierRequest body) {
        if (body.customerId() == null) throw ApiException.badRequest("customerId", "Hãy chọn khách hàng.");
        var customer = jdbc.sql("select c.branch_id, b.code from customers c join branches b on b.id = c.branch_id where c.id = ?")
                .param(body.customerId())
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)})
                .optional().orElseThrow(() -> ApiException.badRequest("customerId", "Khách hàng không tồn tại."));
        UUID branch = (UUID) customer[0];
        actor.requireBranch(branch);
        String title = Text.required(body.title(), "title", 250, "Tên hồ sơ");
        String note = Text.optional(body.note(), "note", 1000, "Ghi chú");
        String type = dossierType(body.typeCode());
        // Numbers are taken only once the input is valid, so a rejected form does not leave a gap in the dossier codes.
        long seq = jdbc.sql("select nextval('dossier_code_seq')").query(Long.class).single();
        String code = "HS-%s-%d-%05d".formatted(customer[1], Year.now().getValue(), seq);
        UUID id = jdbc.sql("""
                insert into dossiers (code, customer_id, branch_id, title, note, created_by, type_code)
                values (?, ?, ?, ?, ?, ?, ?) returning id""")
                .params(code, body.customerId(), branch, title, note, actor.id(), type)
                .query(UUID.class).single();
        audit.record(actor, "DOSSIER_CREATED", "DOSSIER", id, code + " – " + title);
        return find(id);
    }

    @PutMapping("/{id}")
    @Transactional
    Dossier update(Actor actor, @PathVariable UUID id, @RequestBody DossierRequest body) {
        lock(id);
        Dossier current = get(actor, id);
        actor.requireBranch(current.branchId());
        if (current.status() == Status.ARCHIVED || current.status() == Status.DISPOSED)
            throw ApiException.conflict("DOSSIER_ARCHIVED", "Hồ sơ đã lưu trữ, không thể sửa.");
        // The type decides what a complete dossier must hold, so it cannot change once the dossier is confirmed.
        String type = current.status() != Status.IN_PROGRESS || java.util.Objects.equals(body.typeCode(), current.typeCode())
                ? current.typeCode() : dossierType(body.typeCode());
        jdbc.sql("update dossiers set title = ?, note = ?, type_code = ?, updated_at = now() where id = ?")
                .params(Text.required(body.title(), "title", 250, "Tên hồ sơ"),
                        Text.optional(body.note(), "note", 1000, "Ghi chú"), type, id)
                .update();
        audit.record(actor, "DOSSIER_UPDATED", "DOSSIER", id, body.title());
        return find(id);
    }

    @PostMapping("/{id}/status")
    @Transactional
    Dossier changeStatus(Actor actor, @PathVariable UUID id, @RequestBody StatusRequest body) {
        actor.requireSupervisor();
        lock(id);
        Dossier current = get(actor, id);
        actor.requireBranch(current.branchId());
        Status target = body.status();
        if (target == null) throw ApiException.badRequest("status", "Trạng thái là bắt buộc.");
        Status from = current.status();
        boolean allowed = (from == Status.IN_PROGRESS && target == Status.COMPLETE)
                || (from == Status.COMPLETE && (target == Status.IN_PROGRESS || target == Status.ARCHIVED));
        if (current.kind().equals("LEGAL"))
            throw ApiException.conflict("LEGAL_DOSSIER", "Hồ sơ pháp lý của khách hàng luôn mở để cập nhật, không xác nhận hay lưu trữ.");
        if (!allowed) throw ApiException.conflict("INVALID_TRANSITION", "Không thể chuyển hồ sơ từ " + label(from) + " sang " + label(target) + ".");
        if (target == Status.COMPLETE) {
            if (current.documentCount() + current.linkedCount() == 0) throw ApiException.conflict("DOSSIER_EMPTY", "Hồ sơ chưa có tài liệu nào.");
            long infected = jdbc.sql("select count(*) from" + Checklist.source() + " doc join document_versions v"
                    + " on v.document_id = doc.id and v.version_no = doc.current_version where v.scan_status in ('INFECTED', 'PENDING')")
                    .param(id).query(Long.class).single();
            if (infected > 0) throw ApiException.conflict("DOSSIER_NOT_CLEAN", "Còn tài liệu đang quét virus hoặc bị nhiễm mã độc.");
            long rejected = jdbc.sql("select count(*) from" + Checklist.source() + " doc where doc.review_status = 'REJECTED'")
                    .param(id).query(Long.class).single();
            if (rejected > 0) throw ApiException.conflict("DOSSIER_HAS_REJECTED",
                    "Còn " + rejected + " tài liệu bị trả lại chưa được sửa. Nhân viên cần bổ sung, rồi rà soát lại.");
            checklist.requireComplete(id);
            jdbc.sql("update dossiers set status = 'COMPLETE', completed_by = ?, completed_at = now(), updated_at = now() where id = ?")
                    .params(actor.id(), id).update();
            // The supervisor checked the shared papers as they are now; a later version shows up as "newer than checked".
            jdbc.sql("""
                    update dossier_document_links l set linked_version = doc.current_version
                    from documents doc where doc.id = l.document_id and l.dossier_id = ?""").param(id).update();
        } else if (target == Status.ARCHIVED) {
            jdbc.sql("update dossiers set status = 'ARCHIVED', archived_by = ?, archived_at = now(), updated_at = now() where id = ?")
                    .params(actor.id(), id).update();
        } else {
            jdbc.sql("update dossiers set status = 'IN_PROGRESS', completed_by = null, completed_at = null, updated_at = now() where id = ?")
                    .param(id).update();
        }
        audit.record(actor, "DOSSIER_STATUS", "DOSSIER", id, label(from) + " → " + label(target));
        if (target == Status.ARCHIVED) {
            seals.seal(id, actor.id());
            audit.record(actor, "DOSSIER_SEALED", "DOSSIER", id, "Niêm phong số khi lưu trữ");
        }
        return find(id);
    }

    /** The dossier's checklist: each kind of document its type requires, and whether the dossier has it. */
    @GetMapping("/{id}/checklist")
    Checklist.Result checklist(Actor actor, @PathVariable UUID id) {
        get(actor, id);
        return checklist.of(id);
    }

    /**
     * Cross-check of the dossier's documents: who signs, whether powers of attorney were valid, capital, tax codes.
     * Reading the extracted text here is part of reviewing the dossier and is not logged as viewing each document.
     */
    @GetMapping("/{id}/consistency")
    Consistency.Report consistency(Actor actor, @PathVariable UUID id) {
        get(actor, id);
        return consistency.check(id);
    }

    /** A dossier type that can be chosen, or null when none was given. */
    private String dossierType(String code) {
        if (code == null || code.isBlank()) return null;
        Boolean active = jdbc.sql("select active from dossier_types where code = ?").param(code.strip()).query(Boolean.class).optional().orElse(null);
        if (active == null || !active) throw ApiException.badRequest("typeCode", "Loại hồ sơ không tồn tại hoặc đã ngừng sử dụng.");
        return code.strip();
    }

    private static String label(Status status) {
        return switch (status) {
            case IN_PROGRESS -> "Đang bổ sung";
            case COMPLETE -> "Đã đủ";
            case ARCHIVED -> "Lưu trữ";
            case DISPOSED -> "Đã tiêu hủy";
        };
    }

    /** Holds the dossier row until the transaction ends, so status changes and document changes happen one after the other. */
    private void lock(UUID id) {
        jdbc.sql("select id from dossiers where id = ? for update").param(id).query(UUID.class).optional();
    }

    Dossier find(UUID id) {
        return jdbc.sql(SELECT + " where d.id = ?").param(id).query(this::map).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
    }

    private Dossier map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Dossier(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
                rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7), rs.getString(8), rs.getString(9),
                Status.valueOf(rs.getString(10)), rs.getString(11), rs.getLong(12), rs.getString(13),
                rs.getTimestamp(14).toInstant(), rs.getTimestamp(15).toInstant(), rs.getString(16), instant(rs, 17),
                rs.getString(18), instant(rs, 19), rs.getString(20), rs.getString(21), rs.getInt(22), rs.getInt(23),
                rs.getString(24), rs.getLong(25));
    }

    private static Instant instant(java.sql.ResultSet rs, int column) throws java.sql.SQLException {
        var value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
