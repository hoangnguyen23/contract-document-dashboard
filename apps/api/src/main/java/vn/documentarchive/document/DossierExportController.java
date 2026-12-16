package vn.documentarchive.document;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Spreadsheet;

/**
 * Downloads a whole dossier as one ZIP: the current version of every document plus an Excel index.
 * Files that are still being scanned or that carry malware are listed in the index but left out.
 * Each included file counts as a download in the audit log, like opening it one by one.
 */
@RestController
@RequestMapping("/api/v1/dossiers")
public class DossierExportController {
    private record Row(UUID documentId, UUID versionId, String typeName, String title, String typeCode, String documentNumber,
                       LocalDate issuedOn, LocalDate expiresOn, String[] tags, int version, String originalName, String contentType,
                       long sizeBytes, String sha256, String scanStatus, Instant uploadedAt) {}

    private final JdbcClient jdbc;
    private final BlobStore blobs;
    private final AuditService audit;
    private final Watermarks watermarks;

    DossierExportController(JdbcClient jdbc, BlobStore blobs, AuditService audit, Watermarks watermarks) {
        this.jdbc = jdbc;
        this.blobs = blobs;
        this.audit = audit;
        this.watermarks = watermarks;
    }

    @GetMapping("/{id}/export.zip")
    ResponseEntity<byte[]> export(Actor actor, @PathVariable UUID id) throws IOException {
        var dossier = jdbc.sql("""
                select d.branch_id, d.code, d.title, c.name, c.tax_code from dossiers d join customers c on c.id = d.customer_id
                where d.id = ?""").param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch((UUID) dossier[0]);
        String code = (String) dossier[1];

        var rows = jdbc.sql("""
                select doc.id, v.id, t.name, doc.title, doc.type_code, doc.document_number, doc.issued_on, doc.expires_on, doc.tags,
                  doc.current_version, v.original_name, v.content_type, v.size_bytes, v.sha256, v.scan_status, v.uploaded_at
                from""" + vn.documentarchive.dossier.Checklist.source() + """
                 doc
                  join document_types t on t.code = doc.type_code
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                order by t.sort_order, t.name, doc.title""").param(id)
                .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getObject(7, LocalDate.class), rs.getObject(8, LocalDate.class),
                        (String[]) rs.getArray(9).getArray(), rs.getInt(10), rs.getString(11), rs.getString(12), rs.getLong(13),
                        rs.getString(14), rs.getString(15), rs.getTimestamp(16).toInstant()))
                .list();

        // Every file is stamped with who exported it; the SHA-256 in the index is that of the stored original.
        String stamp = watermarks.line(actor);
        var zip = new java.io.ByteArrayOutputStream();
        var index = new ArrayList<List<Object>>();
        var included = new ArrayList<Row>();
        try (var out = new ZipOutputStream(zip)) {
            int n = 0;
            for (Row row : rows) {
                n++;
                String inZip;
                if (row.scanStatus().equals("CLEAN") || row.scanStatus().equals("SKIPPED")) {
                    inZip = "%02d - %s%s".formatted(n, safe(row.title()), extension(row.contentType()));
                    out.putNextEntry(new ZipEntry(inZip));
                    byte[] bytes = blobs.read(row.versionId());
                    out.write(watermarks.applies(row.typeCode()) ? Watermarker.stamp(bytes, row.contentType(), stamp) : bytes);
                    out.closeEntry();
                    included.add(row);
                } else {
                    inZip = row.scanStatus().equals("INFECTED") ? "Không kèm: tệp có mã độc" : "Không kèm: đang quét virus";
                }
                index.add(Arrays.asList(n, row.title(), row.typeName(), row.documentNumber(), row.issuedOn(), row.expiresOn(),
                        String.join(", ", row.tags()), row.version(), row.originalName(), inZip, row.sha256(), row.uploadedAt()));
            }
            var columns = List.of(new Spreadsheet.Column("STT", 6), new Spreadsheet.Column("Tên tài liệu", 40),
                    new Spreadsheet.Column("Loại", 28), new Spreadsheet.Column("Số hiệu", 18), new Spreadsheet.Column("Ngày ban hành", 14),
                    new Spreadsheet.Column("Ngày hết hạn", 14), new Spreadsheet.Column("Thẻ", 22), new Spreadsheet.Column("Phiên bản", 10),
                    new Spreadsheet.Column("Tệp gốc", 30), new Spreadsheet.Column("Tệp trong ZIP", 40),
                    new Spreadsheet.Column("SHA-256", 66), new Spreadsheet.Column("Tải lên lúc", 17));
            out.putNextEntry(new ZipEntry("00 - Danh mục tài liệu.xlsx"));
            out.write(Spreadsheet.build(code, columns, index));
            out.closeEntry();
        }

        audit.record(actor, "DOSSIER_EXPORTED", "DOSSIER", id, code + ": " + included.size() + "/" + rows.size() + " tài liệu");
        for (Row row : included)
            audit.record(actor, "DOCUMENT_DOWNLOADED", "DOCUMENT", row.documentId(),
                    row.title() + " – phiên bản " + row.version() + " (tải cả hồ sơ " + code + ")");
        return Spreadsheet.download(code + ".zip", MediaType.parseMediaType("application/zip"), zip.toByteArray());
    }

    /** Keeps file names valid on Windows and readable: no path or reserved characters, at most 80 characters. */
    static String safe(String title) {
        String clean = title.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").replaceAll("\\s+", " ").strip();
        if (clean.length() > 80) clean = clean.substring(0, 80).strip();
        while (clean.endsWith(".")) clean = clean.substring(0, clean.length() - 1);
        return clean.isEmpty() ? "tai-lieu" : clean;
    }

    private static String extension(String contentType) {
        return switch (contentType) {
            case "application/pdf" -> ".pdf";
            case "image/jpeg" -> ".jpg";
            case "image/png" -> ".png";
            default -> "";
        };
    }
}
