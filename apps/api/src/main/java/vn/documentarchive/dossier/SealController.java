package vn.documentarchive.dossier;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;

/** The digital seal of an archived dossier: its summary, its signed record and a full check. */
@RestController
@RequestMapping("/api/v1/dossiers/{id}/seal")
class SealController {
    record SealInfo(boolean sealed, OffsetDateTime sealedAt, String sealedByName, Integer documentCount, String manifestSha256,
                    String certificateSha256, OffsetDateTime lastVerifiedAt, Boolean lastVerifiedOk) {}

    private final JdbcClient jdbc;
    private final DossierSeals seals;
    private final AccessGrants access;
    private final AuditService audit;

    SealController(JdbcClient jdbc, DossierSeals seals, AccessGrants access, AuditService audit) {
        this.jdbc = jdbc;
        this.seals = seals;
        this.access = access;
        this.audit = audit;
    }

    @GetMapping
    SealInfo info(Actor actor, @PathVariable UUID id) {
        read(actor, id);
        return jdbc.sql("""
                        select s.sealed_at, u.display_name, s.document_count, s.manifest_sha256, s.certificate_sha256,
                               s.last_verified_at, s.last_verified_ok
                        from dossier_seals s left join users u on u.id = s.sealed_by where s.dossier_id = ?""")
                .param(id)
                .query((rs, n) -> new SealInfo(true, rs.getObject(1, OffsetDateTime.class), rs.getString(2), rs.getInt(3), rs.getString(4),
                        rs.getString(5), rs.getObject(6, OffsetDateTime.class), (Boolean) rs.getObject(7)))
                .optional().orElse(new SealInfo(false, null, null, null, null, null, null, null));
    }

    @PostMapping("/verify")
    @Transactional
    DossierSeals.Verification verify(Actor actor, @PathVariable UUID id) {
        read(actor, id);
        var result = seals.verify(id);
        audit.record(actor, "DOSSIER_SEAL_VERIFIED", "DOSSIER", id, result.valid() ? "Niêm phong còn nguyên vẹn"
                : "Niêm phong không còn nguyên vẹn: " + String.join(" ", result.problems()));
        return result;
    }

    @GetMapping("/record.pdf")
    ResponseEntity<byte[]> record(Actor actor, @PathVariable UUID id) {
        String code = read(actor, id);
        byte[] pdf = seals.pdf(id);
        audit.record(actor, "DOSSIER_EXPORTED", "DOSSIER", id, "Tải biên bản niêm phong");
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename("bien-ban-niem-phong-" + code + ".pdf").build().toString())
                .body(pdf);
    }

    /** Seals a dossier archived before sealing existed. */
    @PostMapping
    @Transactional
    SealInfo sealNow(Actor actor, @PathVariable UUID id) {
        actor.requireSupervisor();
        var row = jdbc.sql("select branch_id, status from dossiers where id = ? for update").param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch((UUID) row[0]);
        if (!"ARCHIVED".equals(row[1])) throw ApiException.conflict("DOSSIER_NOT_ARCHIVED", "Chỉ niêm phong hồ sơ đã lưu trữ.");
        if (seals.sealed(id)) throw ApiException.conflict("DOSSIER_ALREADY_SEALED", "Hồ sơ đã được niêm phong.");
        audit.record(actor, "DOSSIER_SEALED", "DOSSIER", id, "Niêm phong bổ sung cho hồ sơ lưu trữ trước đây");
        seals.seal(id, actor.id());
        return info(actor, id);
    }

    private String read(Actor actor, UUID id) {
        var row = jdbc.sql("select branch_id, code from dossiers where id = ?").param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        access.requireRead(actor, (UUID) row[0], id);
        return (String) row[1];
    }
}
