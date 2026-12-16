package vn.documentarchive.live;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Text;

/**
 * Notes drawn on a page of a document ("số tiền ở đây khác hợp đồng"), seen at once by everyone with the document open.
 * They are working notes beside the file: the stored file itself never changes. Anyone of the dossier's branch may add
 * one; its author or a supervisor may remove it, and anyone may mark it done.
 */
@RestController
@RequestMapping("/api/v1")
class AnnotationController {
    record Annotation(UUID id, UUID documentId, int versionNo, int page, double x, double y, double w, double h, String color,
                      String body, UUID createdById, String createdByName, Instant createdAt, String resolvedByName,
                      Instant resolvedAt, boolean mine) {}
    record AnnotationInput(Integer versionNo, Integer page, Double x, Double y, Double w, Double h, String color, String body) {}
    record ResolveInput(Boolean resolved) {}
    private record Target(UUID documentId, String title, UUID branchId, UUID dossierId, String dossierStatus, int currentVersion) {}

    private static final List<String> COLORS = List.of("amber", "rose", "sky", "emerald");
    private static final String SELECT = """
            select a.id, a.document_id, a.version_no, a.page, a.x, a.y, a.w, a.h, a.color, a.body, a.created_by, cu.display_name,
              a.created_at, ru.display_name, a.resolved_at
            from document_annotations a join users cu on cu.id = a.created_by left join users ru on ru.id = a.resolved_by""";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final AccessGrants access;

    AnnotationController(JdbcClient jdbc, AuditService audit, AccessGrants access) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.access = access;
    }

    @GetMapping("/documents/{id}/annotations")
    List<Annotation> list(Actor actor, @PathVariable UUID id, @RequestParam(required = false) Integer versionNo) {
        Target doc = target(id);
        access.requireReadDocument(actor, doc.branchId(), doc.dossierId(), id);
        return jdbc.sql(SELECT + " where a.document_id = ? and a.deleted_at is null" + (versionNo == null ? "" : " and a.version_no = ?")
                        + " order by a.page, a.y, a.created_at")
                .params(versionNo == null ? List.of(id) : List.of(id, versionNo))
                .query((rs, n) -> map(rs, actor)).list();
    }

    @PostMapping("/documents/{id}/annotations")
    @Transactional
    Annotation add(Actor actor, @PathVariable UUID id, @RequestBody AnnotationInput body) {
        Target doc = target(id);
        actor.requireBranch(doc.branchId());
        if ("DISPOSED".equals(doc.dossierStatus())) throw ApiException.conflict("DOSSIER_DISPOSED", "Hồ sơ đã tiêu hủy.");
        int version = body.versionNo() == null ? doc.currentVersion() : body.versionNo();
        boolean exists = jdbc.sql("select count(*) from document_versions where document_id = ? and version_no = ?")
                .params(id, version).query(Long.class).single() > 0;
        if (!exists) throw ApiException.badRequest("versionNo", "Phiên bản không tồn tại.");
        if (body.page() == null || body.page() < 1 || body.page() > 2000) throw ApiException.badRequest("page", "Trang không hợp lệ.");
        double x = fraction(body.x(), "x"), y = fraction(body.y(), "y");
        double w = Math.min(size(body.w(), "w"), 1 - x), h = Math.min(size(body.h(), "h"), 1 - y);
        if (w <= 0 || h <= 0) throw ApiException.badRequest("w", "Vùng đánh dấu nằm ngoài trang.");
        String color = body.color() == null || body.color().isBlank() ? "amber" : body.color();
        if (!COLORS.contains(color)) throw ApiException.badRequest("color", "Màu không hợp lệ.");
        String text = Text.required(body.body(), "body", 1000, "Nội dung ghi chú");
        UUID annotation = jdbc.sql("""
                insert into document_annotations (document_id, version_no, page, x, y, w, h, color, body, created_by)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning id""")
                .params(id, version, body.page(), round(x), round(y), round(w), round(h), color, text, actor.id())
                .query(UUID.class).single();
        audit.record(actor, "ANNOTATION_ADDED", "DOCUMENT", id, doc.title() + " – trang " + body.page() + ": " + text);
        return find(annotation, actor);
    }

    @PostMapping("/annotations/{id}/resolve")
    @Transactional
    Annotation resolve(Actor actor, @PathVariable UUID id, @RequestBody ResolveInput body) {
        Annotation current = find(id, actor);
        Target doc = target(current.documentId());
        actor.requireBranch(doc.branchId());
        boolean resolved = body == null || body.resolved() == null || body.resolved();
        jdbc.sql("update document_annotations set resolved_by = ?, resolved_at = ? where id = ?")
                .params(resolved ? actor.id() : null, resolved ? java.sql.Timestamp.from(Instant.now()) : null, id).update();
        audit.record(actor, resolved ? "ANNOTATION_RESOLVED" : "ANNOTATION_REOPENED", "DOCUMENT", doc.documentId(),
                doc.title() + " – trang " + current.page() + ": " + current.body());
        return find(id, actor);
    }

    @DeleteMapping("/annotations/{id}")
    @Transactional
    Map<String, Object> delete(Actor actor, @PathVariable UUID id) {
        Annotation current = find(id, actor);
        Target doc = target(current.documentId());
        actor.requireBranch(doc.branchId());
        if (!current.mine() && !actor.isSupervisorOrAdmin())
            throw ApiException.forbidden("Chỉ người viết ghi chú hoặc kiểm soát viên được xóa ghi chú.");
        jdbc.sql("update document_annotations set deleted_at = now() where id = ?").param(id).update();
        audit.record(actor, "ANNOTATION_DELETED", "DOCUMENT", doc.documentId(), doc.title() + " – trang " + current.page() + ": " + current.body());
        return Map.of("deleted", true);
    }

    private Annotation find(UUID id, Actor actor) {
        Annotation found = jdbc.sql(SELECT + " where a.id = ? and a.deleted_at is null").param(id).query((rs, n) -> map(rs, actor))
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy ghi chú."));
        Target doc = target(found.documentId());
        access.requireReadDocument(actor, doc.branchId(), doc.dossierId(), doc.documentId());
        return found;
    }

    private Target target(UUID documentId) {
        return jdbc.sql("""
                select doc.id, doc.title, d.branch_id, d.id, d.status, doc.current_version
                from documents doc join dossiers d on d.id = doc.dossier_id where doc.id = ? and doc.deleted_at is null""")
                .param(documentId)
                .query((rs, n) -> new Target(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class), rs.getString(5), rs.getInt(6)))
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy tài liệu."));
    }

    private static double fraction(Double value, String field) {
        if (value == null || value.isNaN() || value < 0 || value > 1) throw ApiException.badRequest(field, "Vị trí phải nằm trong trang.");
        return value;
    }

    private static double size(Double value, String field) {
        if (value == null || value.isNaN() || value <= 0 || value > 1) throw ApiException.badRequest(field, "Kích thước vùng không hợp lệ.");
        return Math.max(value, 0.005);
    }

    private static BigDecimal round(double value) {
        return BigDecimal.valueOf(value).setScale(5, java.math.RoundingMode.HALF_UP);
    }

    private static Annotation map(java.sql.ResultSet rs, Actor actor) throws java.sql.SQLException {
        UUID author = rs.getObject(11, UUID.class);
        var resolvedAt = rs.getTimestamp(15);
        return new Annotation(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getInt(3), rs.getInt(4), rs.getDouble(5),
                rs.getDouble(6), rs.getDouble(7), rs.getDouble(8), rs.getString(9), rs.getString(10), author, rs.getString(12),
                rs.getTimestamp(13).toInstant(), rs.getString(14), resolvedAt == null ? null : resolvedAt.toInstant(),
                author.equals(actor.id()));
    }
}
