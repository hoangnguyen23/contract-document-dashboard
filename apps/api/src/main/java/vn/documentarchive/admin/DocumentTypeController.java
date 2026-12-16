package vn.documentarchive.admin;

import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Text;

/** Catalog of document kinds used to classify uploads. */
@RestController
@RequestMapping("/api/v1/document-types")
public class DocumentTypeController {
    public record DocumentType(String code, String name, String description, boolean hasExpiry, boolean active,
                               int sortOrder, long documentCount, boolean watermark, Integer retentionYears) {}
    record TypeRequest(String code, String name, String description, Boolean hasExpiry, Boolean active, Integer sortOrder,
                       Boolean watermark, Integer retentionYears) {}

    private final JdbcClient jdbc;
    private final AuditService audit;

    public DocumentTypeController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @GetMapping
    List<DocumentType> list(Actor actor) {
        return jdbc.sql("""
                select t.code, t.name, t.description, t.has_expiry, t.active, t.sort_order,
                  (select count(*) from documents d where d.type_code = t.code and d.deleted_at is null), t.watermark, t.retention_years
                from document_types t order by t.sort_order, t.name""")
                .query((rs, n) -> new DocumentType(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBoolean(4),
                        rs.getBoolean(5), rs.getInt(6), rs.getLong(7), rs.getBoolean(8), (Integer) rs.getObject(9)))
                .list();
    }

    @PostMapping
    DocumentType create(Actor actor, @RequestBody TypeRequest body) {
        actor.requireAdmin();
        String code = Text.required(body.code(), "code", 40, "Mã loại").toUpperCase();
        checkRetention(body.retentionYears());
        if (!code.matches("[A-Z0-9_]+")) throw ApiException.badRequest("code", "Mã loại chỉ gồm chữ in hoa, số và dấu gạch dưới.");
        jdbc.sql("insert into document_types (code, name, description, has_expiry, sort_order, watermark) values (?, ?, ?, ?, ?, ?)")
                .params(code, Text.required(body.name(), "name", 200, "Tên loại"),
                        Text.optional(body.description(), "description", 500, "Mô tả"),
                        Boolean.TRUE.equals(body.hasExpiry()), body.sortOrder() == null ? 100 : body.sortOrder(),
                        body.watermark() == null || body.watermark())
                .update();
        retention(code, body.retentionYears());
        audit.record(actor, "DOCUMENT_TYPE_CREATED", "DOCUMENT_TYPE", code, body.name());
        return find(code);
    }

    @PutMapping("/{code}")
    DocumentType update(Actor actor, @PathVariable String code, @RequestBody TypeRequest body) {
        actor.requireAdmin();
        find(code);
        checkRetention(body.retentionYears());
        jdbc.sql("update document_types set name = ?, description = ?, has_expiry = ?, active = ?, sort_order = ?, watermark = ? where code = ?")
                .params(Text.required(body.name(), "name", 200, "Tên loại"),
                        Text.optional(body.description(), "description", 500, "Mô tả"),
                        Boolean.TRUE.equals(body.hasExpiry()), body.active() == null || body.active(),
                        body.sortOrder() == null ? 100 : body.sortOrder(), body.watermark() == null || body.watermark(), code)
                .update();
        retention(code, body.retentionYears());
        audit.record(actor, "DOCUMENT_TYPE_UPDATED", "DOCUMENT_TYPE", code, body.name());
        return find(code);
    }

    /** Retention in years after archiving: 1–100, 0 for permanent, null to leave it as it is (10 years for a new type). */
    private void retention(String code, Integer years) {
        if (years == null) return;
        jdbc.sql("update document_types set retention_years = ? where code = ?").params(years == 0 ? null : years, code).update();
    }

    private static void checkRetention(Integer years) {
        if (years != null && (years < 0 || years > 100))
            throw ApiException.badRequest("retentionYears", "Thời hạn lưu trữ từ 1 đến 100 năm, hoặc 0 nếu lưu vĩnh viễn.");
    }

    private DocumentType find(String code) {
        return list(null).stream().filter(t -> t.code().equals(code)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy loại tài liệu."));
    }
}
