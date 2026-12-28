package vn.documentarchive.extraction;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.document.FileInspector;

/**
 * AI suggestions for a document's details. Reading is a suggestion only: nothing is stored or logged here, and the
 * upload or the edit form saves what the person confirmed. When the AI service cannot be used the answer says so and the
 * screen keeps the rules' values.
 */
@RestController
@RequestMapping("/api/v1")
public class ExtractionController {
    public record Fields(List<FieldCatalog.Field> common, Map<String, List<FieldCatalog.Field>> byType) {}
    record ExtractRequest(String text, String typeCode) {}
    /** For a stored document: the text that was read (to highlight in), and the suggestions. */
    public record DocumentSuggestions(String text, AiExtractor.Result result) {}

    private final AiExtractor extractor;
    private final JdbcClient jdbc;
    private final AccessGrants access;

    ExtractionController(AiExtractor extractor, JdbcClient jdbc, AccessGrants access) {
        this.extractor = extractor;
        this.jdbc = jdbc;
        this.access = access;
    }

    @GetMapping("/extraction/status")
    GeminiClient.Status status(Actor actor) {
        return extractor.status();
    }

    @GetMapping("/extraction/fields")
    Fields fields(Actor actor) {
        return new Fields(FieldCatalog.COMMON, FieldCatalog.byType());
    }

    /** Reads the text the upload check found in a file about to be uploaded into this dossier. */
    @PostMapping("/dossiers/{dossierId}/documents/ai-extract")
    AiExtractor.Result extract(Actor actor, @PathVariable UUID dossierId, @RequestBody ExtractRequest body) {
        UUID branch = jdbc.sql("select branch_id from dossiers where id = ?").param(dossierId).query(UUID.class).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch(branch);
        String text = body.text();
        if (text == null || text.isBlank()) throw ApiException.badRequest("text", "Không có chữ để AI đọc.");
        if (text.length() > FileInspector.MAX_TEXT) throw ApiException.badRequest("text", "Văn bản quá dài.");
        return extractor.extract(text, body.typeCode(), typeName(body.typeCode()));
    }

    /** Reads a stored document again, e.g. to fill in the details of one uploaded before AI was available. */
    @PostMapping("/documents/{id}/ai-extract")
    DocumentSuggestions extractStored(Actor actor, @PathVariable UUID id) {
        var doc = jdbc.sql("""
                select d.branch_id, d.id, doc.type_code, v.content_text from documents doc join dossiers d on d.id = doc.dossier_id
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                where doc.id = ? and doc.deleted_at is null""")
                .param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy tài liệu."));
        access.requireReadDocument(actor, (UUID) doc[0], (UUID) doc[1], id);
        String text = (String) doc[3];
        if (text == null || text.isBlank()) throw ApiException.conflict("NO_TEXT", "Tài liệu này chưa có chữ đọc được (đang quét virus hoặc OCR).");
        return new DocumentSuggestions(text, extractor.extract(text, (String) doc[2], typeName((String) doc[2])));
    }

    private String typeName(String code) {
        if (code == null || code.isBlank()) return null;
        return jdbc.sql("select name from document_types where code = ?").param(code).query(String.class).optional().orElse(null);
    }
}
