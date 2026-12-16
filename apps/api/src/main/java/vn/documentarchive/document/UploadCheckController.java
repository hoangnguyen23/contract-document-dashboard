package vn.documentarchive.document;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;

/**
 * Reads a file before it is uploaded, so the form can be filled in for the user, and warns about details that do not
 * fit the dossier. Nothing is stored or logged: the file only passes through memory, the real upload still validates
 * everything again, and warnings never block it.
 */
@RestController
@RequestMapping("/api/v1/dossiers")
public class UploadCheckController {
    private static final Logger LOG = LoggerFactory.getLogger(UploadCheckController.class);
    /** OCR before upload reads only the first page, to answer within a few seconds. */
    private static final int OCR_PAGES = 1;

    public record Suggestion(String documentNumber, LocalDate issuedOn, LocalDate expiresOn, String taxCode, String companyName) {}
    public record Warning(String code, String message) {}
    /** text: everything read from the file (up to 50,000 characters), for the AI to read and the screen to highlight in. */
    public record CheckResult(String source, String textStart, String text, Suggestion fields, List<Warning> warnings,
                              List<NearDuplicates.Match> nearDuplicates) {}
    private record Dossier(UUID branchId, String customerName, String taxCode, UUID customerId) {}
    public record ScanSegment(int fromPage, int toPage, String textStart, String text, Suggestion fields) {}
    public record ScanAnalysis(List<ScanCleaner.PageInfo> pages, List<ScanSegment> segments, String pdfBase64, int originalPages,
                               int keptPages, boolean ocr, long millis) {}

    private final JdbcClient jdbc;
    private final FileInspector inspector;
    private final OcrEngine ocr;
    private final ScanCleaner cleaner;
    private final NearDuplicates nearDuplicates;

    UploadCheckController(JdbcClient jdbc, FileInspector inspector, OcrEngine ocr, ScanCleaner cleaner, NearDuplicates nearDuplicates) {
        this.cleaner = cleaner;
        this.nearDuplicates = nearDuplicates;
        this.jdbc = jdbc;
        this.inspector = inspector;
        this.ocr = ocr;
    }

    @PostMapping(path = "/{dossierId}/documents/check", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    CheckResult check(Actor actor, @PathVariable UUID dossierId, @RequestPart("file") MultipartFile file) {
        var dossier = jdbc.sql("""
                select d.branch_id, c.name, c.tax_code, c.id from dossiers d join customers c on c.id = d.customer_id where d.id = ?""")
                .param(dossierId)
                .query((rs, n) -> new Dossier(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)))
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch(dossier.branchId());
        byte[] bytes = read(file);
        String type = inspector.contentType(bytes);
        var inspection = inspector.inspect(bytes, type);
        String text = inspection.text();
        String source = text == null ? "NONE" : "PDF";
        if (inspection.needsOcr() && ocr.available()) {
            try {
                String read = ocr.read(bytes, type, OCR_PAGES);
                if (!read.isBlank()) {
                    text = text == null ? read : text + "\n" + read;
                    source = "OCR";
                }
            } catch (Exception | UnsatisfiedLinkError ex) {
                LOG.warn("OCR before upload failed: {}", ex.toString());
            }
        }
        var f = FieldExtractor.extract(text);
        String start = text == null ? null : text.strip().replaceAll("\\s+", " ");
        if (start != null && start.length() > 300) start = start.substring(0, 300);
        var warnings = new ArrayList<Warning>();
        if (f.taxCode() != null && !sameTaxCode(f.taxCode(), dossier.taxCode()))
            warnings.add(new Warning("TAX_CODE_MISMATCH", "Mã số thuế trên giấy tờ (" + f.taxCode()
                    + ") khác mã số thuế của khách hàng (" + dossier.taxCode() + ")."));
        else if (f.taxCode() == null && f.companyName() != null && !sameCompany(f.companyName(), dossier.customerName()))
            warnings.add(new Warning("COMPANY_MISMATCH", "Tên doanh nghiệp trên giấy tờ (" + f.companyName()
                    + ") khác tên khách hàng (" + dossier.customerName() + ")."));
        warnings.addAll(duplicates(actor, bytes));
        String full = text == null || text.isBlank() ? null : text.length() > 50_000 ? text.substring(0, 50_000) : text;
        var near = nearDuplicates.find(dossier.customerId(), dossierId, sha256(bytes), text, ScanCleaner.pageHash(bytes, type));
        return new CheckResult(source, start, full, new Suggestion(f.documentNumber(), f.issuedOn(), f.expiresOn(), f.taxCode(), f.companyName()),
                warnings, near);
    }

    /**
     * Cleans a scan of one or more papers (blank pages out, pages turned upright, desk trimmed off photos) and proposes
     * where each paper starts, with the details read from each part. Nothing is stored: the cleaned file comes back to
     * the browser, which shows the pages and sends the parts the user keeps to the split upload.
     */
    @PostMapping(path = "/{dossierId}/documents/analyze-scan", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ScanAnalysis analyzeScan(Actor actor, @PathVariable UUID dossierId, @RequestPart("file") MultipartFile file) {
        UUID branch = jdbc.sql("select branch_id from dossiers where id = ?").param(dossierId).query(UUID.class).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch(branch);
        long started = System.currentTimeMillis();
        byte[] bytes = read(file);
        var result = cleaner.clean(bytes, inspector.contentType(bytes));
        var segments = result.segments().stream().map(seg -> {
            var f = FieldExtractor.extract(seg.text());
            String start = seg.text() == null ? null : seg.text().strip().replaceAll("\\s+", " ");
            if (start != null && start.length() > 300) start = start.substring(0, 300);
            return new ScanSegment(seg.fromPage(), seg.toPage(), start, seg.text(),
                    new Suggestion(f.documentNumber(), f.issuedOn(), f.expiresOn(), f.taxCode(), f.companyName()));
        }).toList();
        return new ScanAnalysis(result.pages(), segments, java.util.Base64.getEncoder().encodeToString(result.pdf()), result.originalPages(),
                result.keptPages(), result.ocr(), System.currentTimeMillis() - started);
    }

    /** Identical files (same SHA-256) already stored in documents this user may see. Other branches are not revealed. */
    private List<Warning> duplicates(Actor actor, byte[] bytes) {
        return jdbc.sql("""
                select distinct on (doc.id) doc.title, d.code, v.version_no, doc.current_version
                from document_versions v join documents doc on doc.id = v.document_id join dossiers d on d.id = doc.dossier_id
                where v.sha256 = ? and doc.deleted_at is null and (? or d.branch_id = ?)
                order by doc.id, v.version_no desc limit 3""")
                .params(sha256(bytes), actor.isAdmin(), actor.branchId())
                .query((rs, n) -> new Warning("DUPLICATE_FILE", "Tệp này đã được lưu: \"" + rs.getString(1) + "\" trong hồ sơ "
                        + rs.getString(2) + (rs.getInt(3) == rs.getInt(4) ? "" : " (phiên bản cũ " + rs.getInt(3) + ")") + "."))
                .list();
    }

    static boolean sameTaxCode(String found, String customer) {
        if (customer == null) return true;
        String a = found.replaceAll("\\D", ""), b = customer.replaceAll("\\D", "");
        // A dependent unit (0101234567-001) belongs to the parent company's code.
        return a.equals(b) || a.startsWith(b) || b.startsWith(a);
    }

    /** Company names match when, without legal-form words, punctuation and diacritics, one contains the other. */
    static boolean sameCompany(String found, String customer) {
        String a = companyCore(found), b = companyCore(customer);
        if (a.isEmpty() || b.isEmpty()) return true;
        return a.contains(b) || b.contains(a);
    }

    private static final java.util.regex.Pattern LEGAL_FORM = java.util.regex.Pattern.compile(
            " (cong ty|trach nhiem huu han|tnhh|co phan|cp|mot thanh vien|mtv|hai thanh vien|doanh nghiep tu nhan|dntn|"
            + "hop tac xa|htx|jsc|co ltd|ltd|company|chi nhanh)(?= )");

    private static String companyCore(String name) {
        String folded = " " + DocumentController.fold(name).replaceAll("[^a-z0-9]+", " ").strip() + " ";
        return LEGAL_FORM.matcher(folded).replaceAll("").replaceAll("\\s+", " ").strip();
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    static byte[] read(MultipartFile file) {
        try {
            byte[] bytes = file.getBytes();
            if (bytes.length == 0) throw ApiException.badRequest("file", "Tệp rỗng.");
            return bytes;
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp tải lên.");
        }
    }
}
