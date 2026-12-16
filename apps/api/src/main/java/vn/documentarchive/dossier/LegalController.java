package vn.documentarchive.dossier;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;

/**
 * A customer's shared legal papers: one "legal" dossier per customer holds them, and business dossiers link to them.
 * The legal dossier stays open for updates; a link remembers the version a dossier was checked against.
 */
@RestController
@RequestMapping("/api/v1")
public class LegalController {
    public record LinkedDocument(UUID documentId, String typeCode, String typeName, String title, String documentNumber,
                                 LocalDate issuedOn, LocalDate expiresOn, int currentVersion, int linkedVersion,
                                 boolean newerVersion, boolean expired, String reviewStatus, String scanStatus,
                                 String linkedByName, Instant linkedAt) {}
    public record Usage(UUID dossierId, String dossierCode, String dossierTitle, String dossierStatus, int linkedVersion) {}
    record LinkRequest(UUID documentId) {}

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final DossierController dossiers;

    public LegalController(JdbcClient jdbc, AuditService audit, DossierController dossiers) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.dossiers = dossiers;
    }

    /** The customer's legal dossier, created the first time someone opens it. */
    @GetMapping("/customers/{customerId}/legal")
    @Transactional
    DossierController.Dossier legal(Actor actor, @PathVariable UUID customerId) {
        var customer = jdbc.sql("select c.branch_id, c.tax_code from customers c where c.id = ? for update").param(customerId)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy khách hàng."));
        actor.requireBranch((UUID) customer[0]);
        UUID id = jdbc.sql("select id from dossiers where customer_id = ? and kind = 'LEGAL'").param(customerId)
                .query(UUID.class).optional().orElse(null);
        if (id == null) {
            String code = "PL-" + customer[1];
            id = jdbc.sql("""
                    insert into dossiers (code, customer_id, branch_id, title, note, created_by, kind)
                    values (?, ?, ?, 'Hồ sơ pháp lý dùng chung', 'Giấy tờ pháp lý của khách hàng, dùng chung cho mọi hồ sơ nghiệp vụ.', ?, 'LEGAL')
                    returning id""")
                    .params(code, customerId, customer[0], actor.id()).query(UUID.class).single();
            audit.record(actor, "DOSSIER_CREATED", "DOSSIER", id, code + " – Hồ sơ pháp lý dùng chung");
        }
        return dossiers.find(id);
    }

    @GetMapping("/dossiers/{id}/links")
    List<LinkedDocument> links(Actor actor, @PathVariable UUID id) {
        actor.requireBranch(dossiers.find(id).branchId());
        return jdbc.sql("""
                select doc.id, doc.type_code, t.name, doc.title, doc.document_number, doc.issued_on, doc.expires_on,
                  doc.current_version, l.linked_version, doc.review_status, v.scan_status, u.display_name, l.linked_at
                from dossier_document_links l
                  join documents doc on doc.id = l.document_id and doc.deleted_at is null
                  join document_types t on t.code = doc.type_code
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                  left join users u on u.id = l.linked_by
                where l.dossier_id = ? order by t.sort_order, doc.title""")
                .param(id)
                .query((rs, n) -> {
                    LocalDate expires = rs.getObject(7, LocalDate.class);
                    return new LinkedDocument(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                            rs.getString(5), rs.getObject(6, LocalDate.class), expires, rs.getInt(8), rs.getInt(9),
                            rs.getInt(8) > rs.getInt(9), expires != null && expires.isBefore(LocalDate.now()), rs.getString(10),
                            rs.getString(11), rs.getString(12), rs.getTimestamp(13).toInstant());
                })
                .list();
    }

    @PostMapping("/dossiers/{id}/links")
    @Transactional
    List<LinkedDocument> link(Actor actor, @PathVariable UUID id, @RequestBody LinkRequest body) {
        var target = editableBusinessDossier(actor, id);
        if (body.documentId() == null) throw ApiException.badRequest("documentId", "Hãy chọn giấy tờ pháp lý.");
        var document = jdbc.sql("""
                select doc.title, doc.current_version from documents doc join dossiers d on d.id = doc.dossier_id
                where doc.id = ? and doc.deleted_at is null and d.kind = 'LEGAL' and d.customer_id = ?""")
                .params(body.documentId(), target.customerId())
                .query((rs, n) -> new Object[] {rs.getString(1), rs.getInt(2)})
                .optional().orElseThrow(() -> ApiException.badRequest("documentId", "Chỉ liên kết được giấy tờ trong hồ sơ pháp lý của chính khách hàng này."));
        int added = jdbc.sql("""
                insert into dossier_document_links (dossier_id, document_id, linked_version, linked_by) values (?, ?, ?, ?)
                on conflict do nothing""").params(id, body.documentId(), document[1], actor.id()).update();
        if (added > 0) {
            jdbc.sql("update dossiers set updated_at = now() where id = ?").param(id).update();
            audit.record(actor, "DOCUMENT_LINKED", "DOSSIER", id, document[0] + " (phiên bản " + document[1] + ")");
        }
        return links(actor, id);
    }

    @DeleteMapping("/dossiers/{id}/links/{documentId}")
    @Transactional
    ResponseEntity<Void> unlink(Actor actor, @PathVariable UUID id, @PathVariable UUID documentId) {
        editableBusinessDossier(actor, id);
        String title = jdbc.sql("select title from documents where id = ?").param(documentId).query(String.class).optional().orElse("");
        int removed = jdbc.sql("delete from dossier_document_links where dossier_id = ? and document_id = ?").params(id, documentId).update();
        if (removed == 0) throw ApiException.notFound("Giấy tờ này không được liên kết vào hồ sơ.");
        jdbc.sql("update dossiers set updated_at = now() where id = ?").param(id).update();
        audit.record(actor, "DOCUMENT_UNLINKED", "DOSSIER", id, title);
        return ResponseEntity.noContent().build();
    }

    /** The business dossiers that use a shared paper, and which version each was checked against. */
    @GetMapping("/documents/{id}/usages")
    List<Usage> usages(Actor actor, @PathVariable UUID id) {
        UUID branch = jdbc.sql("select d.branch_id from documents doc join dossiers d on d.id = doc.dossier_id where doc.id = ? and doc.deleted_at is null")
                .param(id).query(UUID.class).optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy tài liệu."));
        actor.requireBranch(branch);
        return jdbc.sql("""
                select d.id, d.code, d.title, d.status, l.linked_version from dossier_document_links l
                  join dossiers d on d.id = l.dossier_id where l.document_id = ? order by d.created_at desc""")
                .param(id)
                .query((rs, n) -> new Usage(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getInt(5)))
                .list();
    }

    private DossierController.Dossier editableBusinessDossier(Actor actor, UUID id) {
        jdbc.sql("select id from dossiers where id = ? for update").param(id).query(UUID.class).optional();
        var dossier = dossiers.find(id);
        actor.requireBranch(dossier.branchId());
        if (dossier.kind().equals("LEGAL")) throw ApiException.badRequest("dossierId", "Hồ sơ pháp lý không liên kết tới chính nó.");
        if (dossier.status() != DossierController.Status.IN_PROGRESS)
            throw ApiException.conflict("DOSSIER_LOCKED", "Chỉ hồ sơ đang bổ sung mới được thêm hoặc bỏ giấy tờ. Hãy mở lại hồ sơ trước.");
        return dossier;
    }
}
