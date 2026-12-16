package vn.documentarchive.dossier;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.document.BlobStore;
import vn.documentarchive.document.SignatureInspector;

/**
 * Seals a dossier when it is archived and checks the seal later.
 *
 * <p>The manifest is plain text, one line per file, so anyone can recompute its SHA-256. The record PDF carries
 * the same facts for people and is signed with the archive's seal key; the manifest hash is printed in it.
 */
@Service
public class DossierSeals {
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");

    public enum FileStatus { OK, CHANGED, MISSING }

    public record SealedFile(UUID documentId, String title, String typeName, int versionNo, String fileName, long size,
                             String sha256, FileStatus status) {}

    public record Verification(boolean valid, OffsetDateTime sealedAt, String sealedByName, int documentCount,
                               String manifestSha256, boolean manifestIntact, String signatureStatus, String certificateSubject,
                               String certificateSha256, Long auditChainNo, boolean auditEntryIntact, List<SealedFile> files,
                               OffsetDateTime checkedAt, List<String> problems) {}

    private record Row(UUID documentId, String title, String typeName, int versionNo, UUID versionId, String fileName,
                       long size, String sha256) {}

    private final JdbcClient jdbc;
    private final BlobStore blobs;
    private final SealKey sealKey;

    public DossierSeals(JdbcClient jdbc, BlobStore blobs, SealKey sealKey) {
        this.jdbc = jdbc;
        this.blobs = blobs;
        this.sealKey = sealKey;
    }

    /** Seals the dossier as it is now; called in the archiving transaction, after its audit entry is written. */
    public void seal(UUID dossierId, UUID actorId) {
        var head = jdbc.sql("select d.code, d.title, c.name, c.tax_code, b.name, u.display_name from dossiers d"
                        + " join customers c on c.id = d.customer_id join branches b on b.id = d.branch_id"
                        + " left join users u on u.id = ? where d.id = ?")
                .params(actorId, dossierId)
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getString(6)})
                .single();
        List<Row> rows = rows(dossierId);
        var audit = jdbc.sql("select chain_no, hash from audit_logs where target_type = 'DOSSIER' and target_id = ?"
                        + " and action = 'DOSSIER_STATUS' order by chain_no desc limit 1")
                .param(dossierId.toString())
                .query((rs, n) -> new Object[] {rs.getLong(1), rs.getString(2)}).optional().orElse(new Object[] {null, null});
        Instant now = Instant.now();

        var manifest = new StringBuilder("HO-SO-NIEM-PHONG v1\n")
                .append("dossier: ").append(dossierId).append('\n')
                .append("code: ").append(head[0]).append('\n')
                .append("sealed-at: ").append(now).append('\n')
                .append("sealed-by: ").append(actorId).append('\n');
        for (Row r : rows)
            manifest.append("file: ").append(r.versionId()).append(' ').append(r.sha256()).append(' ').append(r.size())
                    .append(' ').append(r.documentId()).append(' ').append(r.versionNo()).append('\n');
        manifest.append("audit: ").append(audit[0]).append(' ').append(audit[1]).append('\n');
        String text = manifest.toString();
        String manifestSha = hex(SealKey.sha256(text.getBytes(StandardCharsets.UTF_8)));

        byte[] pdf = render(head, rows, now, audit, manifestSha);
        jdbc.sql("""
                insert into dossier_seals (dossier_id, sealed_at, sealed_by, manifest, manifest_sha256, document_count,
                    audit_chain_no, audit_hash, certificate_sha256, pdf)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(dossierId, OffsetDateTime.ofInstant(now, VN), actorId, text, manifestSha, rows.size(), audit[0], audit[1],
                        sealKey.certificateSha256(), pdf)
                .update();
    }

    public boolean sealed(UUID dossierId) {
        return jdbc.sql("select count(*) from dossier_seals where dossier_id = ?").param(dossierId).query(Long.class).single() > 0;
    }

    public byte[] pdf(UUID dossierId) {
        return jdbc.sql("select pdf from dossier_seals where dossier_id = ?").param(dossierId).query(byte[].class).optional()
                .orElseThrow(() -> ApiException.notFound("Hồ sơ chưa được niêm phong."));
    }

    /** Re-reads every sealed file and checks it, the manifest, the PDF signature and the audit entry. */
    public Verification verify(UUID dossierId) {
        record Seal(OffsetDateTime at, String by, String manifest, String sha, int count, Long chainNo, String auditHash,
                    String certSha, byte[] pdf) {}
        Seal seal = jdbc.sql("""
                        select s.sealed_at, u.display_name, s.manifest, s.manifest_sha256, s.document_count, s.audit_chain_no,
                               s.audit_hash, s.certificate_sha256, s.pdf
                        from dossier_seals s left join users u on u.id = s.sealed_by where s.dossier_id = ?""")
                .param(dossierId)
                .query((rs, n) -> new Seal(rs.getObject(1, OffsetDateTime.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getInt(5), (Long) rs.getObject(6), rs.getString(7), rs.getString(8), rs.getBytes(9)))
                .optional().orElseThrow(() -> ApiException.notFound("Hồ sơ chưa được niêm phong."));
        List<String> problems = new ArrayList<>();
        boolean manifestIntact = hex(SealKey.sha256(seal.manifest().getBytes(StandardCharsets.UTF_8))).equals(seal.sha());
        if (!manifestIntact) problems.add("Bản kê niêm phong trong cơ sở dữ liệu đã bị sửa.");

        List<SealedFile> files = new ArrayList<>();
        for (String line : seal.manifest().split("\n")) {
            if (!line.startsWith("file: ")) continue;
            String[] p = line.substring(6).split(" ");
            UUID versionId = UUID.fromString(p[0]);
            String sha = p[1];
            var info = jdbc.sql("""
                            select doc.title, t.name, v.original_name from document_versions v join documents doc on doc.id = v.document_id
                            join document_types t on t.code = doc.type_code where v.id = ?""")
                    .param(versionId).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).optional()
                    .orElse(new String[] {"(không còn trong cơ sở dữ liệu)", "", ""});
            FileStatus status;
            try {
                status = hex(SealKey.sha256(blobs.read(versionId))).equals(sha) ? FileStatus.OK : FileStatus.CHANGED;
            } catch (RuntimeException ex) {
                status = FileStatus.MISSING;
            }
            if (status != FileStatus.OK)
                problems.add("Tệp \"" + info[0] + "\" " + (status == FileStatus.MISSING ? "không đọc được." : "đã khác với lúc niêm phong."));
            files.add(new SealedFile(UUID.fromString(p[3]), info[0], info[1], Integer.parseInt(p[4]), info[2], Long.parseLong(p[2]), sha, status));
        }
        if (files.size() != seal.count()) problems.add("Số tệp trong bản kê khác số tệp đã niêm phong.");

        String signatureStatus;
        String subject = null;
        try {
            var signatures = SignatureInspector.inspect(seal.pdf());
            signatureStatus = signatures.isEmpty() ? "MISSING" : signatures.get(0).status().name();
            if (!signatures.isEmpty()) subject = signatures.get(0).signerName();
        } catch (IOException ex) {
            signatureStatus = "UNREADABLE";
        }
        if (!signatureStatus.equals("VALID")) problems.add("Chữ ký số trên biên bản niêm phong không hợp lệ.");
        if (!sealKey.certificateSha256().equals(seal.certSha())) problems.add("Biên bản được ký bằng một khóa niêm phong khác khóa hiện tại.");
        if (!pdfCarriesHash(seal.pdf(), seal.sha())) problems.add("Biên bản PDF không khớp bản kê.");

        boolean auditIntact = seal.chainNo() == null || jdbc.sql("select hash from audit_logs where chain_no = ?").param(seal.chainNo())
                .query(String.class).optional().map(h -> h.equals(seal.auditHash())).orElse(false);
        if (!auditIntact) problems.add("Mục nhật ký ghi lại việc lưu trữ đã bị thay đổi.");

        boolean valid = problems.isEmpty();
        jdbc.sql("update dossier_seals set last_verified_at = now(), last_verified_ok = ? where dossier_id = ?").params(valid, dossierId).update();
        return new Verification(valid, seal.at(), seal.by(), seal.count(), seal.sha(), manifestIntact, signatureStatus, subject,
                seal.certSha(), seal.chainNo(), auditIntact, files, OffsetDateTime.now(VN), problems);
    }

    private static boolean pdfCarriesHash(byte[] pdf, String sha) {
        try (var doc = org.apache.pdfbox.Loader.loadPDF(pdf)) {
            return new org.apache.pdfbox.text.PDFTextStripper().getText(doc).replaceAll("\\s", "").contains(sha);
        } catch (IOException ex) {
            return false;
        }
    }

    private List<Row> rows(UUID dossierId) {
        return jdbc.sql("select doc.id, doc.title, t.name, v.version_no, v.id, v.original_name, v.size_bytes, v.sha256 from"
                        + Checklist.source() + " doc join document_types t on t.code = doc.type_code"
                        + " join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version"
                        + " order by t.sort_order, doc.title, doc.id")
                .param(dossierId)
                .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4),
                        rs.getObject(5, UUID.class), rs.getString(6), rs.getLong(7), rs.getString(8)))
                .list();
    }

    private byte[] render(String[] head, List<Row> rows, Instant at, Object[] audit, String manifestSha) {
        try (var w = new RecordPdf()) {
            w.title("BIÊN BẢN NIÊM PHONG HỒ SƠ ĐIỆN TỬ");
            w.gap(6);
            w.center("Lập tự động khi hồ sơ được chuyển vào lưu trữ", w.regular, 9);
            w.gap(14);
            w.field("Mã hồ sơ", head[0]);
            w.field("Tên hồ sơ", head[1]);
            w.field("Khách hàng", head[2] + " (MST " + head[3] + ")");
            w.field("Chi nhánh", head[4]);
            w.field("Người lưu trữ", head[5]);
            w.field("Thời điểm niêm phong", TIME.format(at.atZone(VN)) + " (giờ Việt Nam)");
            w.field("Số tài liệu", String.valueOf(rows.size()));
            w.gap(10);
            w.heading("Danh mục tài liệu được niêm phong");
            w.gap(4);
            int i = 1;
            for (Row r : rows) {
                w.paragraph(i++ + ". " + r.typeName() + ": " + r.title() + " (phiên bản " + r.versionNo() + ")", w.bold, 9.5f);
                w.paragraph("    Tệp: " + r.fileName() + ", " + r.size() + " byte", w.regular, 9);
                w.paragraph("    SHA-256: " + r.sha256(), w.regular, 8.5f);
                w.gap(3);
            }
            w.gap(10);
            w.heading("Liên kết với nhật ký kiểm toán");
            w.paragraph("Mục nhật ký số " + audit[0] + ", mã băm " + audit[1], w.regular, 8.5f);
            w.gap(10);
            w.heading("Mã băm bản kê niêm phong (SHA-256)");
            w.paragraph(manifestSha, w.regular, 9);
            w.gap(10);
            w.paragraph("Biên bản này được ký số bằng dấu niêm phong của hệ thống. Mọi thay đổi trên tệp tài liệu, bản kê hoặc"
                    + " chính biên bản này đều bị phát hiện khi kiểm tra niêm phong trên hệ thống.", w.regular, 9);
            return w.signed(sealKey, "Niêm phong hồ sơ " + head[0] + " khi lưu trữ", at);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot create the seal record", ex);
        }
    }

    static String hex(byte[] bytes) {
        return HexFormat.of().formatHex(bytes);
    }
}
