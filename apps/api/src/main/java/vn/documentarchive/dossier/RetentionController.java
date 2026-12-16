package vn.documentarchive.dossier;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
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
import vn.documentarchive.common.Text;
import vn.documentarchive.document.BlobStore;
import vn.documentarchive.document.ThumbnailController;

/**
 * Retention and disposal of archived dossiers. Each document type has a retention period; a dossier may be disposed
 * of once the longest period of its documents has passed since archiving. A supervisor of its branch proposes, an
 * admin who is not the proposer approves, and the files are destroyed; a signed record lists what was destroyed.
 * A legal hold stops disposal until it is lifted.
 */
@RestController
@RequestMapping("/api/v1")
class RetentionController {
    private static final Logger log = LoggerFactory.getLogger(RetentionController.class);
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    record Disposal(UUID id, UUID dossierId, String reason, String status, String proposedByName, Instant proposedAt,
                    String decidedByName, Instant decidedAt, String decisionNote, Integer documentCount, Long totalBytes, boolean hasRecord) {}
    record RetentionRow(UUID dossierId, String code, String title, String customerName, String branchCode, String status,
                        Instant archivedAt, LocalDate retentionUntil, boolean due, boolean legalHold, String legalHoldReason,
                        Disposal proposal, Instant disposedAt) {}
    record RetentionInfo(LocalDate retentionUntil, boolean due, boolean legalHold, String legalHoldReason, String legalHoldByName,
                         Instant legalHoldAt, Instant disposedAt, Disposal proposal, List<Disposal> history) {}
    record HoldInput(Boolean hold, String reason) {}
    record ProposalInput(String reason) {}
    record Decision(Boolean approve, String note) {}

    private static final String DISPOSAL = """
            select x.id, x.dossier_id, x.reason, x.status, pu.display_name, x.proposed_at, du.display_name, x.decided_at,
              x.decision_note, x.document_count, x.total_bytes, x.record_pdf is not null
            from dossier_disposals x join users pu on pu.id = x.proposed_by left join users du on du.id = x.decided_by""";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final AccessGrants access;
    private final BlobStore blobs;
    private final SealKey sealKey;

    RetentionController(JdbcClient jdbc, AuditService audit, AccessGrants access, BlobStore blobs, SealKey sealKey) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.access = access;
        this.blobs = blobs;
        this.sealKey = sealKey;
    }

    /**
     * Archived dossiers by retention: "due" (retention ended, not held, not yet proposed), "proposed", "held",
     * "disposed", or "all".
     */
    @GetMapping("/retention")
    List<RetentionRow> list(Actor actor, @RequestParam(defaultValue = "due") String view, @RequestParam(required = false) UUID branchId) {
        actor.requireSupervisor();
        UUID branch = actor.scopeBranch(branchId);
        List<Object> params = new ArrayList<>();
        String where = switch (view) {
            case "due" -> " where d.status = 'ARCHIVED' and not d.legal_hold and r.until <= current_date"
                    + " and not exists (select 1 from dossier_disposals x where x.dossier_id = d.id and x.status = 'PROPOSED')";
            case "proposed" -> " where exists (select 1 from dossier_disposals x where x.dossier_id = d.id and x.status = 'PROPOSED')";
            case "held" -> " where d.legal_hold";
            case "disposed" -> " where d.status = 'DISPOSED'";
            case "all" -> " where d.status in ('ARCHIVED', 'DISPOSED')";
            default -> throw ApiException.badRequest("view", "Bộ lọc không hợp lệ.");
        };
        if (branch != null) {
            where += " and d.branch_id = ?";
            params.add(branch);
        }
        return jdbc.sql("""
                        select d.id, d.code, d.title, c.name, b.code, d.status, d.archived_at, r.until, d.legal_hold, d.legal_hold_reason,
                          d.disposed_at
                        from dossiers d join customers c on c.id = d.customer_id join branches b on b.id = d.branch_id
                          cross join lateral (select dossier_retention_until(d.id) as until) r""" + where
                        + " order by r.until nulls last, d.code limit 500")
                .params(params)
                .query((rs, n) -> {
                    UUID id = rs.getObject(1, UUID.class);
                    LocalDate until = rs.getObject(8, LocalDate.class);
                    return new RetentionRow(id, rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
                            instant(rs.getObject(7, OffsetDateTime.class)), until, due(rs.getString(6), until, rs.getBoolean(9)),
                            rs.getBoolean(9), rs.getString(10), null, instant(rs.getObject(11, OffsetDateTime.class)));
                })
                .list().stream()
                .map(r -> new RetentionRow(r.dossierId(), r.code(), r.title(), r.customerName(), r.branchCode(), r.status(), r.archivedAt(),
                        r.retentionUntil(), r.due(), r.legalHold(), r.legalHoldReason(), openProposal(r.dossierId()), r.disposedAt()))
                .toList();
    }

    @GetMapping("/dossiers/{id}/retention")
    RetentionInfo info(Actor actor, @PathVariable UUID id) {
        var d = dossier(id, false);
        access.requireRead(actor, d.branchId, id);
        LocalDate until = jdbc.sql("select dossier_retention_until(?)").param(id).query(LocalDate.class).optional().orElse(null);
        List<Disposal> history = jdbc.sql(DISPOSAL + " where x.dossier_id = ? order by x.proposed_at desc").param(id).query(this::mapDisposal).list();
        return jdbc.sql("""
                        select d.legal_hold, d.legal_hold_reason, u.display_name, d.legal_hold_at, d.disposed_at, d.status
                        from dossiers d left join users u on u.id = d.legal_hold_by where d.id = ?""")
                .param(id)
                .query((rs, n) -> new RetentionInfo(until, due(rs.getString(6), until, rs.getBoolean(1)), rs.getBoolean(1), rs.getString(2),
                        rs.getString(3), instant(rs.getObject(4, OffsetDateTime.class)), instant(rs.getObject(5, OffsetDateTime.class)),
                        history.stream().filter(x -> x.status().equals("PROPOSED")).findFirst().orElse(null), history))
                .single();
    }

    /** Puts a legal hold on a dossier (investigation, dispute, inspection) or lifts it. A pending proposal is withdrawn. */
    @PutMapping("/dossiers/{id}/legal-hold")
    @Transactional
    RetentionInfo legalHold(Actor actor, @PathVariable UUID id, @RequestBody HoldInput body) {
        actor.requireSupervisor();
        var d = dossier(id, true);
        actor.requireBranch(d.branchId);
        if (d.status.equals("DISPOSED")) throw ApiException.conflict("DOSSIER_DISPOSED", "Hồ sơ đã tiêu hủy.");
        if (!d.kind.equals("BUSINESS")) throw ApiException.conflict("LEGAL_DOSSIER", "Hồ sơ pháp lý dùng chung không thuộc diện tiêu hủy.");
        boolean hold = body.hold() != null && body.hold();
        String reason = Text.required(body.reason(), "reason", 500, "Lý do");
        if (hold) {
            jdbc.sql("update dossiers set legal_hold = true, legal_hold_reason = ?, legal_hold_by = ?, legal_hold_at = now() where id = ?")
                    .params(reason, actor.id(), id).update();
            jdbc.sql("""
                    update dossier_disposals set status = 'REJECTED', decided_by = ?, decided_at = now(), decision_note = ?
                    where dossier_id = ? and status = 'PROPOSED'""")
                    .params(actor.id(), "Hồ sơ bị phong tỏa: " + reason, id).update();
        } else {
            jdbc.sql("update dossiers set legal_hold = false, legal_hold_reason = null, legal_hold_by = ?, legal_hold_at = now() where id = ?")
                    .params(actor.id(), id).update();
        }
        audit.record(actor, "DOSSIER_LEGAL_HOLD", "DOSSIER", id, (hold ? "Phong tỏa: " : "Gỡ phong tỏa: ") + reason);
        return info(actor, id);
    }

    @PostMapping("/dossiers/{id}/disposal")
    @Transactional
    RetentionInfo propose(Actor actor, @PathVariable UUID id, @RequestBody ProposalInput body) {
        actor.requireSupervisor();
        var d = dossier(id, true);
        actor.requireBranch(d.branchId);
        String reason = Text.required(body.reason(), "reason", 500, "Lý do đề xuất");
        if (!d.status.equals("ARCHIVED")) throw ApiException.conflict("DOSSIER_NOT_ARCHIVED", "Chỉ đề xuất tiêu hủy hồ sơ đã lưu trữ.");
        if (d.legalHold) throw ApiException.conflict("LEGAL_HOLD", "Hồ sơ đang bị phong tỏa, không được tiêu hủy.");
        LocalDate until = jdbc.sql("select dossier_retention_until(?)").param(id).query(LocalDate.class).optional().orElse(null);
        if (until == null) throw ApiException.conflict("RETENTION_PERMANENT", "Hồ sơ có tài liệu thuộc loại lưu trữ vĩnh viễn.");
        if (until.isAfter(LocalDate.now(VN)))
            throw ApiException.conflict("RETENTION_NOT_ENDED", "Hồ sơ phải lưu trữ đến hết ngày " + DAY.format(until.minusDays(1)) + ".");
        if (openProposal(id) != null) throw ApiException.conflict("DISPOSAL_PENDING", "Hồ sơ đã có đề xuất tiêu hủy đang chờ duyệt.");
        long lent = jdbc.sql("select count(*) from dossier_loans where dossier_id = ? and returned_at is null").param(id).query(Long.class).single();
        if (lent > 0) throw ApiException.conflict("DOSSIER_LENT", "Hồ sơ giấy đang được mượn, cần thu hồi trước khi tiêu hủy.");
        jdbc.sql("insert into dossier_disposals (dossier_id, reason, proposed_by) values (?, ?, ?)").params(id, reason, actor.id()).update();
        audit.record(actor, "DOSSIER_DISPOSAL_PROPOSED", "DOSSIER", id, d.code + ": " + reason);
        return info(actor, id);
    }

    /** An admin approves (the files are destroyed) or rejects with a note. Nobody decides on their own proposal. */
    @PostMapping("/disposals/{disposalId}/decide")
    @Transactional
    RetentionInfo decide(Actor actor, @PathVariable UUID disposalId, @RequestBody Decision body) {
        actor.requireAdmin();
        Disposal proposal = jdbc.sql(DISPOSAL + " where x.id = ?").param(disposalId).query(this::mapDisposal).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy đề xuất tiêu hủy."));
        var d = dossier(proposal.dossierId(), true);
        UUID proposer = jdbc.sql("select proposed_by from dossier_disposals where id = ? for update").param(disposalId).query(UUID.class).single();
        if (!proposal.status().equals("PROPOSED")) throw ApiException.conflict("DISPOSAL_DECIDED", "Đề xuất này đã được xử lý.");
        boolean approve = body.approve() != null && body.approve();
        // Withdrawing one's own proposal is fine; approving it is not.
        if (approve && proposer.equals(actor.id())) throw ApiException.forbidden("Người đề xuất không tự duyệt đề xuất của mình.");
        String note = Text.optional(body.note(), "note", 500, "Ghi chú");
        if (!approve) {
            if (note == null) throw ApiException.badRequest("note", "Hãy ghi lý do từ chối.");
            jdbc.sql("update dossier_disposals set status = 'REJECTED', decided_by = ?, decided_at = now(), decision_note = ? where id = ?")
                    .params(actor.id(), note, disposalId).update();
            audit.record(actor, "DOSSIER_DISPOSAL_REJECTED", "DOSSIER", d.id, d.code + ": " + note);
            return info(actor, d.id);
        }
        if (d.legalHold) throw ApiException.conflict("LEGAL_HOLD", "Hồ sơ đang bị phong tỏa, không được tiêu hủy.");
        dispose(actor, d, proposal, note);
        return info(actor, d.id);
    }

    @GetMapping("/disposals/{disposalId}/record.pdf")
    ResponseEntity<byte[]> record(Actor actor, @PathVariable UUID disposalId) {
        var row = jdbc.sql("select dossier_id, record_pdf from dossier_disposals where id = ?").param(disposalId)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getBytes(2)}).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy biên bản tiêu hủy."));
        var d = dossier((UUID) row[0], false);
        access.requireRead(actor, d.branchId, d.id);
        if (row[1] == null) throw ApiException.notFound("Đề xuất này chưa được duyệt nên chưa có biên bản.");
        audit.record(actor, "DOSSIER_EXPORTED", "DOSSIER", d.id, "Tải biên bản tiêu hủy");
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("bien-ban-tieu-huy-" + d.code + ".pdf").build().toString())
                .body((byte[]) row[1]);
    }

    private record FileRow(UUID versionId, String title, String typeName, int versionNo, String fileName, long size, String sha256) {}

    private void dispose(Actor actor, DossierRow d, Disposal proposal, String note) {
        List<FileRow> files = jdbc.sql("""
                        select v.id, doc.title, t.name, v.version_no, v.original_name, v.size_bytes, v.sha256
                        from documents doc join document_versions v on v.document_id = doc.id join document_types t on t.code = doc.type_code
                        where doc.dossier_id = ? order by t.sort_order, doc.title, v.version_no""")
                .param(d.id)
                .query((rs, n) -> new FileRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5),
                        rs.getLong(6), rs.getString(7)))
                .list();
        long totalBytes = files.stream().mapToLong(FileRow::size).sum();
        LocalDate until = jdbc.sql("select dossier_retention_until(?)").param(d.id).query(LocalDate.class).optional().orElse(null);
        String sealSha = jdbc.sql("select manifest_sha256 from dossier_seals where dossier_id = ?").param(d.id).query(String.class).optional().orElse(null);
        Instant now = Instant.now();
        byte[] pdf = render(d, proposal, actor, note, files, totalBytes, until, sealSha, now);

        jdbc.sql("update document_versions set content_text = null where document_id in (select id from documents where dossier_id = ?)").param(d.id).update();
        jdbc.sql("update documents set deleted_at = coalesce(deleted_at, now()), deleted_by = coalesce(deleted_by, ?) where dossier_id = ?")
                .params(actor.id(), d.id).update();
        jdbc.sql("delete from dossier_document_links where dossier_id = ?").param(d.id).update();
        jdbc.sql("update dossiers set status = 'DISPOSED', disposed_at = now(), location_id = null, updated_at = now() where id = ?").param(d.id).update();
        jdbc.sql("""
                update dossier_disposals set status = 'APPROVED', decided_by = ?, decided_at = now(), decision_note = ?,
                  document_count = ?, total_bytes = ?, record_pdf = ? where id = ?""")
                .params(actor.id(), note, files.size(), totalBytes, pdf, proposal.id()).update();
        audit.record(actor, "DOSSIER_DISPOSED", "DOSSIER", d.id, d.code + ": tiêu hủy " + files.size() + " tệp, " + totalBytes + " byte");

        // The files go only once the database says the dossier is disposed; a failed transaction keeps them.
        List<UUID> versions = files.stream().map(FileRow::versionId).toList();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                for (UUID v : versions) {
                    try {
                        blobs.delete(v);
                        blobs.delete(ThumbnailController.thumbnailId(v));
                    } catch (UncheckedIOException ex) {
                        log.error("Could not delete disposed file {}", v, ex);
                    }
                }
            }
        });
    }

    private byte[] render(DossierRow d, Disposal proposal, Actor approver, String note, List<FileRow> files, long totalBytes,
                          LocalDate until, String sealSha, Instant at) {
        var head = jdbc.sql("""
                        select c.name, c.tax_code, b.name, d.archived_at from dossiers d join customers c on c.id = d.customer_id
                        join branches b on b.id = d.branch_id where d.id = ?""")
                .param(d.id).query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class)})
                .single();
        try (var w = new RecordPdf()) {
            w.title("BIÊN BẢN TIÊU HỦY HỒ SƠ LƯU TRỮ");
            w.gap(6);
            w.center("Hồ sơ đã hết thời hạn lưu trữ", w.regular, 9);
            w.gap(14);
            w.field("Mã hồ sơ", d.code);
            w.field("Tên hồ sơ", d.title);
            w.field("Khách hàng", head[0] + " (MST " + head[1] + ")");
            w.field("Chi nhánh", (String) head[2]);
            w.field("Ngày lưu trữ", head[3] == null ? "" : DAY.format(((OffsetDateTime) head[3]).atZoneSameInstant(VN)));
            w.field("Lưu trữ đến", until == null ? "" : DAY.format(until));
            w.gap(8);
            w.field("Người đề xuất", proposal.proposedByName() + ", lúc " + TIME.format(proposal.proposedAt().atZone(VN)));
            w.field("Lý do đề xuất", proposal.reason());
            w.field("Người duyệt", approver.displayName() + ", lúc " + TIME.format(at.atZone(VN)));
            if (note != null) w.field("Ý kiến người duyệt", note);
            w.gap(10);
            w.heading("Danh mục tệp đã tiêu hủy (" + files.size() + " tệp, " + totalBytes + " byte)");
            w.gap(4);
            int i = 1;
            for (FileRow f : files) {
                w.paragraph(i++ + ". " + f.typeName() + ": " + f.title() + " – phiên bản " + f.versionNo(), w.bold, 9.5f);
                w.paragraph("    " + f.fileName() + ", " + f.size() + " byte, SHA-256 " + f.sha256(), w.regular, 8.5f);
            }
            if (sealSha != null) {
                w.gap(10);
                w.heading("Niêm phong khi lưu trữ");
                w.paragraph("Mã băm bản kê niêm phong: " + sealSha, w.regular, 8.5f);
            }
            w.gap(10);
            w.paragraph("Tệp tài liệu và nội dung chữ trích xuất đã bị xóa khỏi kho lưu trữ. Thông tin mô tả hồ sơ, nhật ký thao tác và"
                    + " biên bản này được giữ lại làm bằng chứng. Biên bản được ký số bằng dấu niêm phong của hệ thống.", w.regular, 9);
            return w.signed(sealKey, "Tiêu hủy hồ sơ " + d.code, at);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot create the disposal record", ex);
        }
    }

    private static boolean due(String status, LocalDate until, boolean held) {
        return "ARCHIVED".equals(status) && !held && until != null && !until.isAfter(LocalDate.now(VN));
    }

    private Disposal openProposal(UUID dossierId) {
        return jdbc.sql(DISPOSAL + " where x.dossier_id = ? and x.status = 'PROPOSED'").param(dossierId).query(this::mapDisposal).optional().orElse(null);
    }

    private Disposal mapDisposal(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Disposal(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
                instant(rs.getObject(6, OffsetDateTime.class)), rs.getString(7), instant(rs.getObject(8, OffsetDateTime.class)), rs.getString(9),
                (Integer) rs.getObject(10), (Long) rs.getObject(11), rs.getBoolean(12));
    }

    private record DossierRow(UUID id, UUID branchId, String code, String title, String status, String kind, boolean legalHold) {}

    private DossierRow dossier(UUID id, boolean lock) {
        return jdbc.sql("select id, branch_id, code, title, status, kind, legal_hold from dossiers where id = ?" + (lock ? " for update" : ""))
                .param(id)
                .query((rs, n) -> new DossierRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getBoolean(7)))
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
    }

    private static Instant instant(OffsetDateTime time) {
        return time == null ? null : time.toInstant();
    }
}
