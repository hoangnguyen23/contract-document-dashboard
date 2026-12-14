package vn.documentarchive.document;

import java.io.IOException;
import java.time.LocalDate;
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
 * Reads a file before it is uploaded, so the form can be filled in for the user. Nothing is stored or logged:
 * the file only passes through memory, and the real upload still validates everything again.
 */
@RestController
@RequestMapping("/api/v1/dossiers")
public class UploadCheckController {
    private static final Logger LOG = LoggerFactory.getLogger(UploadCheckController.class);
    /** OCR before upload reads only the first page, to answer within a few seconds. */
    private static final int OCR_PAGES = 1;

    public record Suggestion(String documentNumber, LocalDate issuedOn, LocalDate expiresOn, String taxCode, String companyName) {}
    public record CheckResult(String source, String textStart, Suggestion fields) {}

    private final JdbcClient jdbc;
    private final FileInspector inspector;
    private final OcrEngine ocr;

    UploadCheckController(JdbcClient jdbc, FileInspector inspector, OcrEngine ocr) {
        this.jdbc = jdbc;
        this.inspector = inspector;
        this.ocr = ocr;
    }

    @PostMapping(path = "/{dossierId}/documents/check", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    CheckResult check(Actor actor, @PathVariable UUID dossierId, @RequestPart("file") MultipartFile file) {
        UUID branch = jdbc.sql("select branch_id from dossiers where id = ?").param(dossierId).query(UUID.class)
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch(branch);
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
        return new CheckResult(source, start, new Suggestion(f.documentNumber(), f.issuedOn(), f.expiresOn(), f.taxCode(), f.companyName()));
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
