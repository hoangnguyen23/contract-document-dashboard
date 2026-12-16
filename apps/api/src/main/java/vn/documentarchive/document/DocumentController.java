package vn.documentarchive.document;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.PageResult;
import vn.documentarchive.common.Spreadsheet;
import vn.documentarchive.common.Text;

/** Upload, classify, version, search and view documents inside dossiers. */
@RestController
@RequestMapping("/api/v1")
public class DocumentController {
    public record DocumentSummary(UUID id, UUID dossierId, String dossierCode, String dossierTitle, String dossierStatus,
                                  UUID customerId, String customerName, String customerTaxCode, UUID branchId,
                                  String branchCode, String typeCode, String typeName, String title,
                                  String documentNumber, LocalDate issuedOn, LocalDate expiresOn, List<String> tags,
                                  String note, int currentVersion, String originalName, String contentType,
                                  long sizeBytes, String scanStatus, String ocrStatus, boolean hasText, String createdByName,
                                  Instant createdAt, Instant updatedAt, String snippet, String reviewStatus,
                                  String reviewNote, String reviewedByName, Instant reviewedAt) {}
    public record Version(UUID id, int versionNo, String originalName, String contentType, long sizeBytes, String sha256,
                          String scanStatus, Instant scannedAt, String ocrStatus, boolean hasText, String uploadedByName,
                          Instant uploadedAt) {}
    /** details: what a person confirmed about the document (amount, borrower, representative...), see FieldCatalog. */
    public record DocumentDetail(DocumentSummary document, List<Version> versions, Map<String, String> details) {}
    /** details null keeps the stored details; a map replaces them. */
    record MetadataRequest(String typeCode, String title, String documentNumber, String issuedOn, String expiresOn,
                           List<String> tags, String note, Map<String, String> details) {}

    private static final String SELECT = """
            select doc.id, d.id, d.code, d.title, d.status, c.id, c.name, c.tax_code, d.branch_id, b.code,
              doc.type_code, t.name, doc.title, doc.document_number, doc.issued_on, doc.expires_on, doc.tags, doc.note,
              doc.current_version, v.original_name, v.content_type, v.size_bytes, v.scan_status,
              v.content_text is not null, cu.display_name, doc.created_at, doc.updated_at, v.content_text, v.ocr_status,
              doc.review_status, doc.review_note, rv.display_name, doc.reviewed_at
            from documents doc
              join dossiers d on d.id = doc.dossier_id
              join customers c on c.id = d.customer_id
              join branches b on b.id = d.branch_id
              join document_types t on t.code = doc.type_code
              join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
              left join users cu on cu.id = doc.created_by
              left join users rv on rv.id = doc.reviewed_by""";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final BlobStore blobs;
    private final FileInspector inspector;
    private final OcrEngine ocr;
    private final boolean scannerEnabled;
    private final Watermarks watermarks;
    private final vn.documentarchive.common.AccessGrants access;
    private final Abbreviations abbreviations;

    public DocumentController(JdbcClient jdbc, AuditService audit, BlobStore blobs, FileInspector inspector, OcrEngine ocr,
                              @Value("${archive.scanner.enabled}") boolean scannerEnabled, Watermarks watermarks,
                              vn.documentarchive.common.AccessGrants access, Abbreviations abbreviations) {
        this.abbreviations = abbreviations;
        this.watermarks = watermarks;
        this.access = access;
        this.jdbc = jdbc;
        this.audit = audit;
        this.blobs = blobs;
        this.inspector = inspector;
        this.ocr = ocr;
        this.scannerEnabled = scannerEnabled;
    }

    /** Search filters, bound from query parameters; shared by the search and its Excel export. */
    public record SearchFilter(String q, String typeCode, UUID branchId, UUID customerId, UUID dossierId, String dossierStatus,
                               String issuedFrom, String issuedTo, String expiry, Integer days, String tag, String sort,
                               String review) {}

    /** Search across metadata, customer, dossier and the extracted text of the current version. */
    @GetMapping("/documents")
    PageResult<DocumentSummary> search(Actor actor, SearchFilter filter, @RequestParam(required = false) Integer page,
                                       @RequestParam(required = false) Integer size) {
        return query(actor, filter, PageResult.page(page), PageResult.size(size));
    }

    /** The search result as an Excel file, up to 5000 rows, e.g. the list of documents expiring this month. */
    @GetMapping("/documents/export.xlsx")
    ResponseEntity<byte[]> exportSearch(Actor actor, SearchFilter filter) {
        var result = query(actor, filter, 0, EXPORT_LIMIT);
        var columns = List.of(new Spreadsheet.Column("Tên tài liệu", 40), new Spreadsheet.Column("Loại", 28),
                new Spreadsheet.Column("Số hiệu", 18), new Spreadsheet.Column("Ngày ban hành", 14), new Spreadsheet.Column("Ngày hết hạn", 14),
                new Spreadsheet.Column("Khách hàng", 36), new Spreadsheet.Column("Mã số thuế", 16), new Spreadsheet.Column("Mã hồ sơ", 20),
                new Spreadsheet.Column("Trạng thái hồ sơ", 16), new Spreadsheet.Column("Chi nhánh", 10), new Spreadsheet.Column("Thẻ", 24),
                new Spreadsheet.Column("Phiên bản", 10), new Spreadsheet.Column("Tệp", 30), new Spreadsheet.Column("Cập nhật", 17));
        var rows = result.items().stream().map(d -> List.<Object>of(d.title(), d.typeName(), nz(d.documentNumber()),
                nz(d.issuedOn()), nz(d.expiresOn()), d.customerName(), d.customerTaxCode(), d.dossierCode(),
                DOSSIER_STATUS.getOrDefault(d.dossierStatus(), d.dossierStatus()), d.branchCode(), String.join(", ", d.tags()),
                d.currentVersion(), d.originalName(), d.updatedAt())).toList();
        audit.record(actor, "DOCUMENTS_EXPORTED", "DOCUMENT", null, rows.size() + " tài liệu" + (result.total() > rows.size()
                ? " (giới hạn " + EXPORT_LIMIT + " trên " + result.total() + ")" : "") + describe(filter));
        return Spreadsheet.response("tai-lieu-" + Spreadsheet.today() + ".xlsx", Spreadsheet.build("Tài liệu", columns, rows));
    }

    private static final int EXPORT_LIMIT = 5000;
    private static final java.util.Map<String, String> DOSSIER_STATUS = java.util.Map.of(
            "IN_PROGRESS", "Đang bổ sung", "COMPLETE", "Đã đủ", "ARCHIVED", "Lưu trữ", "DISPOSED", "Đã tiêu hủy");

    private static Object nz(Object value) {
        return value == null ? "" : value;
    }

    private static String describe(SearchFilter f) {
        var parts = new ArrayList<String>();
        if (f.q() != null && !f.q().isBlank()) parts.add("từ khóa \"" + f.q().strip() + "\"");
        if (f.typeCode() != null && !f.typeCode().isBlank()) parts.add("loại " + f.typeCode());
        if (f.expiry() != null && !f.expiry().isBlank()) parts.add(f.expiry().equals("EXPIRED") ? "đã hết hạn" : "sắp hết hạn");
        if (f.dossierId() != null) parts.add("một hồ sơ");
        if ("REJECTED".equals(f.review())) parts.add("bị trả lại");
        if (f.customerId() != null) parts.add("một khách hàng");
        return parts.isEmpty() ? "" : ", lọc theo " + String.join(", ", parts);
    }

    PageResult<DocumentSummary> query(Actor actor, SearchFilter f, int p, int s) {
        String q = f.q(), typeCode = f.typeCode(), dossierStatus = f.dossierStatus(), issuedFrom = f.issuedFrom(),
                issuedTo = f.issuedTo(), expiry = f.expiry(), tag = f.tag(), sort = f.sort();
        UUID branchId = f.branchId(), customerId = f.customerId(), dossierId = f.dossierId();
        Integer days = f.days();
        List<String> where = new ArrayList<>(List.of("doc.deleted_at is null"));
        List<Object> params = new ArrayList<>();
        UUID branch = actor.scopeBranch(branchId);
        // A temporary grant opens one dossier of another branch: its documents are listed when asked for by dossier.
        if (dossierId != null && branch != null && access.hasGrant(actor, dossierId)) branch = null;
        if (branch != null) { where.add("d.branch_id = ?"); params.add(branch); }
        if (typeCode != null && !typeCode.isBlank()) { where.add("doc.type_code = ?"); params.add(typeCode); }
        if (customerId != null) { where.add("c.id = ?"); params.add(customerId); }
        if (dossierId != null) { where.add("d.id = ?"); params.add(dossierId); }
        if (dossierStatus != null && !dossierStatus.isBlank()) { where.add("d.status = ?"); params.add(dossierStatus); }
        LocalDate from = Text.date(issuedFrom, "issuedFrom", "Từ ngày");
        LocalDate to = Text.date(issuedTo, "issuedTo", "Đến ngày");
        if (from != null) { where.add("doc.issued_on >= ?"); params.add(from); }
        if (to != null) { where.add("doc.issued_on <= ?"); params.add(to); }
        if ("EXPIRING".equals(expiry)) {
            int window = days == null ? 30 : Math.max(1, Math.min(days, 365));
            where.add("doc.expires_on between current_date and current_date + ?");
            params.add(window);
        } else if ("EXPIRED".equals(expiry)) {
            where.add("doc.expires_on < current_date");
        }
        if (tag != null && !tag.isBlank()) { where.add("? = any(doc.tags)"); params.add(tag.strip().toLowerCase()); }
        if (f.review() != null && List.of("PENDING", "ACCEPTED", "REJECTED").contains(f.review())) {
            where.add("doc.review_status = ?");
            params.add(f.review());
        }
        List<String> words = searchWords(q);
        // Abbreviations: "hdtd" also finds "hợp đồng tín dụng" written out, and the other way round.
        var expanded = abbreviations.expand(words);
        for (var condition : expanded.conditions()) {
            where.add(condition.sql());
            params.addAll(condition.params());
        }
        for (String word : expanded.plainWords()) {
            // Every word must appear (ignoring case and diacritics). Longer words also match with a small typo in the
            // name, number, customer, dossier or file name; comparing against all the extracted text would be too slow.
            if (word.length() >= 4) {
                where.add("(doc.search_text like ? or ? <% doc.search_meta)");
                params.add(Text.likePattern(word));
                params.add(word);
            } else {
                where.add("doc.search_text like ?");
                params.add(Text.likePattern(word));
            }
        }
        String filter = " where " + String.join(" and ", where);
        List<Object> orderParams = new ArrayList<>();
        String relevance = relevance(words, orderParams);
        String sortKey = sort == null || sort.isBlank() ? "relevance" : sort;
        boolean byRelevance = sortKey.equals("relevance") && !words.isEmpty();
        String order = byRelevance ? " order by " + relevance + " desc, doc.updated_at desc" : switch (sortKey) {
            case "expiresOn" -> " order by doc.expires_on asc nulls last, doc.updated_at desc";
            case "issuedOn" -> " order by doc.issued_on desc nulls last, doc.updated_at desc";
            case "title" -> " order by doc.title asc";
            default -> " order by doc.updated_at desc";
        };
        long total = jdbc.sql("""
                select count(*) from documents doc join dossiers d on d.id = doc.dossier_id
                  join customers c on c.id = d.customer_id
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version""" + filter)
                .params(params).query(Long.class).single();
        List<Object> paged = new ArrayList<>(params);
        if (byRelevance) paged.addAll(orderParams);
        paged.add(s);
        paged.add(p * s);
        var items = jdbc.sql(SELECT + filter + order + " limit ? offset ?").params(paged)
                .query((rs, n) -> map(rs, q)).list();
        return new PageResult<>(items, total, p, s);
    }

    public record QuickResult(String kind, UUID id, String title, String subtitle, String to) {}
    public record QuickSearch(List<QuickResult> customers, List<QuickResult> dossiers, List<QuickResult> documents,
                              List<Abbreviations.Used> expanded) {}

    /** The command palette (Ctrl+K): a few customers, dossiers and documents matching what is typed, in the user's scope. */
    @GetMapping("/quick-search")
    QuickSearch quick(Actor actor, @RequestParam(required = false) String q) {
        List<String> words = searchWords(q);
        if (words.isEmpty()) return new QuickSearch(List.of(), List.of(), List.of(), List.of());
        UUID branch = actor.scopeBranch(null);
        String like = Text.likePattern(String.join(" ", words));
        List<Object> params = new ArrayList<>(List.of(like, like));
        if (branch != null) params.add(branch);
        var customers = jdbc.sql("select c.id, c.name, c.tax_code, b.code from customers c join branches b on b.id = c.branch_id"
                        + " where (archive_fold(c.name) like ? or c.tax_code like ?)" + (branch == null ? "" : " and c.branch_id = ?")
                        + " order by c.name limit 5")
                .params(params)
                .query((rs, n) -> new QuickResult("CUSTOMER", rs.getObject(1, UUID.class), rs.getString(2), "MST " + rs.getString(3) + " · " + rs.getString(4),
                        "/customers/" + rs.getObject(1, UUID.class))).list();
        List<Object> dossierParams = new ArrayList<>(List.of(like, like, like));
        if (branch != null) dossierParams.add(branch);
        var dossiers = jdbc.sql("select d.id, d.code, d.title, c.name, d.status from dossiers d join customers c on c.id = d.customer_id"
                        + " where d.kind = 'BUSINESS' and (archive_fold(d.code) like ? or archive_fold(d.title) like ? or archive_fold(c.name) like ?)"
                        + (branch == null ? "" : " and d.branch_id = ?") + " order by d.updated_at desc limit 5")
                .params(dossierParams)
                .query((rs, n) -> new QuickResult("DOSSIER", rs.getObject(1, UUID.class), rs.getString(2) + " – " + rs.getString(3),
                        rs.getString(4) + " · " + DOSSIER_STATUS.getOrDefault(rs.getString(5), rs.getString(5)), "/dossiers/" + rs.getObject(1, UUID.class))).list();
        var documents = query(actor, new SearchFilter(q, null, null, null, null, null, null, null, null, null, null, null, null), 0, 6).items()
                .stream().map(d -> new QuickResult("DOCUMENT", d.id(), d.title(), d.typeName() + " · " + d.dossierCode() + " · " + d.customerName(),
                        "/dossiers/" + d.dossierId() + "?doc=" + d.id())).toList();
        return new QuickSearch(customers, dossiers, documents, abbreviations.expand(words).used());
    }

    @GetMapping("/documents/{id}")
    DocumentDetail get(Actor actor, @PathVariable UUID id) {
        DocumentSummary document = find(actor, id);
        var versions = jdbc.sql("""
                select v.id, v.version_no, v.original_name, v.content_type, v.size_bytes, v.sha256, v.scan_status, v.scanned_at,
                  v.ocr_status, v.content_text is not null, u.display_name, v.uploaded_at
                from document_versions v left join users u on u.id = v.uploaded_by
                where v.document_id = ? order by v.version_no desc""")
                .param(id)
                .query((rs, n) -> new Version(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getString(4),
                        rs.getLong(5), rs.getString(6), rs.getString(7),
                        rs.getTimestamp(8) == null ? null : rs.getTimestamp(8).toInstant(), rs.getString(9),
                        rs.getBoolean(10), rs.getString(11), rs.getTimestamp(12).toInstant()))
                .list();
        String stored = jdbc.sql("select details::text from documents where id = ?").param(id).query(String.class).single();
        return new DocumentDetail(document, versions, readDetails(stored));
    }

    @PostMapping(path = "/dossiers/{dossierId}/documents", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    DocumentDetail upload(Actor actor, @PathVariable UUID dossierId, @RequestPart("file") MultipartFile file,
                          @RequestParam String typeCode, @RequestParam(required = false) String title,
                          @RequestParam(required = false) String documentNumber,
                          @RequestParam(required = false) String issuedOn, @RequestParam(required = false) String expiresOn,
                          @RequestParam(required = false) String tags, @RequestParam(required = false) String note,
                          @RequestParam(required = false) String details) {
        requireEditableDossier(actor, dossierId);
        String name = originalName(file);
        var metadata = new MetadataRequest(typeCode, title == null || title.isBlank() ? stripExtension(name) : title,
                documentNumber, issuedOn, expiresOn, splitTags(tags), note, parseDetails(details));
        var clean = validate(metadata);
        UUID id = jdbc.sql("""
                insert into documents (dossier_id, type_code, title, document_number, issued_on, expires_on, tags, note, created_by, details)
                values (?, ?, ?, ?, ?, ?, coalesce(string_to_array(?, '|'), '{}'), ?, ?, ?::jsonb) returning id""")
                .params(dossierId, clean.typeCode(), clean.title(), clean.documentNumber(), clean.issuedOn(), clean.expiresOn(),
                        clean.tags(), clean.note(), actor.id(), writeDetails(clean.details() == null ? Map.of() : clean.details()))
                .query(UUID.class).single();
        storeVersion(actor, id, 1, file, name);
        touchDossier(dossierId);
        audit.record(actor, "DOCUMENT_UPLOADED", "DOCUMENT", id, clean.title() + " (" + name + ")");
        return get(actor, id);
    }

    record SplitPart(Integer fromPage, Integer toPage, String typeCode, String title, String documentNumber, String issuedOn,
                     String expiresOn, Map<String, String> details) {}

    /**
     * Files one cleaned stack of papers (see ScanCleaner) as several documents, one per page range the user kept. All or
     * nothing: if one part is invalid, no document is created.
     */
    @PostMapping(path = "/dossiers/{dossierId}/documents/split", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    List<DocumentDetail> split(Actor actor, @PathVariable UUID dossierId, @RequestPart("file") MultipartFile file, @RequestParam String parts) {
        requireEditableDossier(actor, dossierId);
        byte[] pdf;
        try {
            pdf = file.getBytes();
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp tải lên.");
        }
        if (!"application/pdf".equals(inspector.contentType(pdf))) throw ApiException.badRequest("file", "Tệp đã làm sạch phải là PDF.");
        List<SplitPart> list;
        try {
            list = List.of(JSON.readValue(parts, SplitPart[].class));
        } catch (RuntimeException ex) {
            throw ApiException.badRequest("parts", "Danh sách phần tách không hợp lệ.");
        }
        if (list.isEmpty() || list.size() > ScanCleaner.MAX_PAGES) throw ApiException.badRequest("parts", "Hãy giữ lại ít nhất một phần.");
        int pages = ScanCleaner.pageCount(pdf);
        boolean[] used = new boolean[pages + 1];
        for (SplitPart part : list) {
            if (part.fromPage() == null || part.toPage() == null || part.fromPage() < 1 || part.toPage() > pages || part.toPage() < part.fromPage())
                throw ApiException.badRequest("parts", "Khoảng trang không hợp lệ.");
            for (int i = part.fromPage(); i <= part.toPage(); i++) {
                if (used[i]) throw ApiException.badRequest("parts", "Trang " + i + " nằm trong hai phần.");
                used[i] = true;
            }
        }
        String base = stripExtension(originalName(file));
        var created = new ArrayList<DocumentDetail>();
        int n = 0;
        for (SplitPart part : list) {
            n++;
            byte[] bytes = ScanCleaner.extract(pdf, part.fromPage(), part.toPage());
            String range = part.fromPage().equals(part.toPage()) ? "trang " + part.fromPage() : "trang " + part.fromPage() + "–" + part.toPage();
            var piece = new BytesFile(base + "-phan-" + n + ".pdf", bytes);
            created.add(upload(actor, dossierId, piece, part.typeCode(), part.title(), part.documentNumber(), part.issuedOn(), part.expiresOn(),
                    null, "Tách từ tệp " + originalName(file) + ", " + range + ".",
                    part.details() == null || part.details().isEmpty() ? null : JSON.writeValueAsString(part.details())));
        }
        audit.record(actor, "DOCUMENTS_SPLIT", "DOSSIER", dossierId, "Tách " + originalName(file) + " thành " + created.size() + " tài liệu");
        return created;
    }

    /** An in-memory file, for the pieces of a split stack. */
    private record BytesFile(String filename, byte[] bytes) implements MultipartFile {
        @Override public String getName() { return "file"; }
        @Override public String getOriginalFilename() { return filename; }
        @Override public String getContentType() { return "application/pdf"; }
        @Override public boolean isEmpty() { return bytes.length == 0; }
        @Override public long getSize() { return bytes.length; }
        @Override public byte[] getBytes() { return bytes; }
        @Override public java.io.InputStream getInputStream() { return new java.io.ByteArrayInputStream(bytes); }
        @Override public void transferTo(java.io.File dest) throws IOException { java.nio.file.Files.write(dest.toPath(), bytes); }
    }

    @PostMapping(path = "/documents/{id}/versions", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    DocumentDetail newVersion(Actor actor, @PathVariable UUID id, @RequestPart("file") MultipartFile file) {
        requireEditableDossier(actor, find(actor, id).dossierId());
        // Read again under the dossier lock: two versions sent at the same moment each get their own number.
        DocumentSummary current = find(actor, id);
        int next = current.currentVersion() + 1;
        String name = originalName(file);
        storeVersion(actor, id, next, file, name);
        jdbc.sql("update documents set current_version = ?, updated_at = now(), " + REVIEW_RESET + " where id = ?").params(next, id).update();
        touchDossier(current.dossierId());
        audit.record(actor, "DOCUMENT_VERSION_ADDED", "DOCUMENT", id, "Phiên bản " + next + " (" + name + ")");
        return get(actor, id);
    }

    @PutMapping("/documents/{id}")
    @Transactional
    DocumentDetail updateMetadata(Actor actor, @PathVariable UUID id, @RequestBody MetadataRequest body) {
        DocumentSummary current = find(actor, id);
        requireEditableDossier(actor, current.dossierId());
        var clean = validate(body);
        // Without new details, the stored ones stay, minus any the new document type does not have.
        Map<String, String> details = clean.details() != null ? clean.details()
                : vn.documentarchive.extraction.FieldCatalog.clean(clean.typeCode(), get(actor, id).details());
        jdbc.sql("""
                update documents set type_code = ?, title = ?, document_number = ?, issued_on = ?, expires_on = ?,
                  tags = coalesce(string_to_array(?, '|'), '{}'), note = ?, details = ?::jsonb, updated_at = now(),""" + " " + REVIEW_RESET + " where id = ?")
                .params(clean.typeCode(), clean.title(), clean.documentNumber(), clean.issuedOn(), clean.expiresOn(),
                        clean.tags(), clean.note(), writeDetails(details), id)
                .update();
        touchDossier(current.dossierId());
        audit.record(actor, "DOCUMENT_UPDATED", "DOCUMENT", id, clean.title());
        return get(actor, id);
    }

    /** Soft delete: the record and its files stay for audit but disappear from lists and search. */
    @DeleteMapping("/documents/{id}")
    @Transactional
    ResponseEntity<Void> delete(Actor actor, @PathVariable UUID id) {
        DocumentSummary current = find(actor, id);
        requireEditableDossier(actor, current.dossierId());
        jdbc.sql("update documents set deleted_at = now(), deleted_by = ? where id = ?").params(actor.id(), id).update();
        touchDossier(current.dossierId());
        audit.record(actor, "DOCUMENT_DELETED", "DOCUMENT", id, current.title());
        return ResponseEntity.noContent().build();
    }

    /** A changed document needs a new look: an accepted one goes back to "not reviewed"; a sent-back one keeps its reason visible until reviewed again. */
    private static final String REVIEW_RESET = "review_status = 'PENDING', reviewed_by = null, reviewed_at = null,"
            + " review_note = case when review_status = 'REJECTED' then review_note end";

    record ReviewRequest(String status, String note) {}

    /**
     * The supervisor's verdict on one document: accepted, or sent back with a reason the staff member sees. Only while
     * the dossier is being completed; a dossier with a sent-back document cannot be confirmed.
     */
    @PostMapping("/documents/{id}/review")
    @Transactional
    DocumentDetail review(Actor actor, @PathVariable UUID id, @RequestBody ReviewRequest body) {
        actor.requireSupervisor();
        DocumentSummary current = find(actor, id);
        requireEditableDossier(actor, current.dossierId());
        String status = body.status() == null ? "" : body.status();
        if (!List.of("ACCEPTED", "REJECTED", "PENDING").contains(status))
            throw ApiException.badRequest("status", "Kết quả rà soát phải là Đạt, Trả lại hoặc Chưa rà soát.");
        String note = Text.optional(body.note(), "note", 500, "Lý do");
        if (status.equals("REJECTED") && note == null) throw ApiException.badRequest("note", "Hãy ghi lý do trả lại để nhân viên biết cần sửa gì.");
        jdbc.sql("update documents set review_status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? where id = ?")
                .params(status, note, status.equals("PENDING") ? null : actor.id(),
                        status.equals("PENDING") ? null : java.sql.Timestamp.from(Instant.now()), id)
                .update();
        touchDossier(current.dossierId());
        String label = switch (status) { case "ACCEPTED" -> "Đạt"; case "REJECTED" -> "Trả lại"; default -> "Chưa rà soát"; };
        audit.record(actor, "DOCUMENT_REVIEWED", "DOCUMENT", id, current.title() + ": " + label + (note == null ? "" : " – " + note));
        return get(actor, id);
    }

    public record VersionText(int versionNo, String ocrStatus, String text) {}

    /** The searchable text of one version (PDF text layer and/or OCR), for reading and comparing versions. */
    @GetMapping("/documents/{id}/versions/{versionNo}/text")
    VersionText text(Actor actor, @PathVariable UUID id, @PathVariable int versionNo) {
        DocumentSummary document = find(actor, id);
        var version = jdbc.sql("select scan_status, ocr_status, content_text from document_versions where document_id = ? and version_no = ?")
                .params(id, versionNo)
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy phiên bản tài liệu."));
        if (version[0].equals("INFECTED")) throw ApiException.conflict("FILE_INFECTED", "Tệp bị phát hiện mã độc nên không thể mở.");
        // Reading the text reveals the content just like opening the file, so it is logged the same way.
        audit.record(actor, "DOCUMENT_VIEWED", "DOCUMENT", id, document.title() + " – nội dung chữ phiên bản " + versionNo);
        return new VersionText(versionNo, version[1], version[2]);
    }

    public record HistoryEvent(long id, Instant at, String username, String displayName, String branchCode, String action,
                               String detail, String ipAddress) {}

    /**
     * Everything that happened to one document, newest first, from the audit log: uploads, versions, edits, every view
     * and download (including whole-dossier ZIPs). Supervisors and admins only, like the audit log itself; unlike the
     * audit page it includes actions by people of other branches (such as admins) on this document.
     */
    @GetMapping("/documents/{id}/history")
    List<HistoryEvent> history(Actor actor, @PathVariable UUID id) {
        actor.requireSupervisor();
        actor.requireBranch(find(actor, id).branchId());
        return jdbc.sql("""
                select a.id, a.at, a.username, u.display_name, b.code, a.action, a.detail, a.ip_address
                from audit_logs a left join users u on u.id = a.user_id left join branches b on b.id = a.branch_id
                where a.target_type = 'DOCUMENT' and a.target_id = ? order by a.at desc, a.id desc limit 500""")
                .param(id.toString())
                .query((rs, n) -> new HistoryEvent(rs.getLong(1), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8)))
                .list();
    }

    /** The digital signatures in a PDF version and whether each still holds. Part of viewing the file, so not logged again. */
    @GetMapping("/documents/{id}/versions/{versionNo}/signatures")
    List<SignatureInspector.Signature> signatures(Actor actor, @PathVariable UUID id, @PathVariable int versionNo) {
        find(actor, id);
        var version = jdbc.sql("select id, content_type, scan_status from document_versions where document_id = ? and version_no = ?")
                .params(id, versionNo)
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy phiên bản tài liệu."));
        if (version[2].equals("INFECTED")) throw ApiException.conflict("FILE_INFECTED", "Tệp bị phát hiện mã độc nên không thể mở.");
        if (version[2].equals("PENDING")) throw ApiException.conflict("FILE_SCANNING", "Tệp đang được quét virus. Hãy thử lại sau ít giây.");
        if (!version[1].equals("application/pdf")) return List.of();
        try {
            return SignatureInspector.inspect(blobs.read(UUID.fromString(version[0])));
        } catch (IOException ex) {
            return List.of();
        }
    }

    @GetMapping("/documents/{id}/versions/{versionNo}/content")
    ResponseEntity<byte[]> content(Actor actor, @PathVariable UUID id, @PathVariable int versionNo,
                                   @RequestParam(defaultValue = "false") boolean download,
                                   @RequestParam(defaultValue = "false") boolean original) {
        DocumentSummary document = find(actor, id);
        var version = jdbc.sql("select id, original_name, content_type, scan_status from document_versions where document_id = ? and version_no = ?")
                .params(id, versionNo)
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy phiên bản tài liệu."));
        if (version[3].equals("INFECTED")) throw ApiException.conflict("FILE_INFECTED", "Tệp bị phát hiện mã độc nên không thể mở.");
        if (version[3].equals("PENDING")) throw ApiException.conflict("FILE_SCANNING", "Tệp đang được quét virus. Hãy thử lại sau ít giây.");
        // The unstamped file is for supervisors who need the exact signed bytes (for example to hand to an auditor).
        if (original) actor.requireSupervisor();
        byte[] bytes = blobs.read(UUID.fromString(version[0]));
        boolean stamped = false;
        if (!original && watermarks.applies(document.typeCode())) {
            byte[] marked = Watermarker.stamp(bytes, version[2], watermarks.line(actor));
            stamped = marked != bytes;
            bytes = marked;
        }
        audit.record(actor, download ? "DOCUMENT_DOWNLOADED" : "DOCUMENT_VIEWED", "DOCUMENT", id,
                document.title() + " – phiên bản " + versionNo + (original ? " (bản gốc, không đóng dấu)" : stamped ? " (có đóng dấu người xem)" : ""));
        var disposition = (download ? ContentDisposition.attachment() : ContentDisposition.inline())
                .filename(version[1], StandardCharsets.UTF_8).build();
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(version[2]))
                .body(bytes);
    }

    private record CleanMetadata(String typeCode, String title, String documentNumber, LocalDate issuedOn,
                                 LocalDate expiresOn, String tags, String note, Map<String, String> details) {}

    private CleanMetadata validate(MetadataRequest body) {
        String type = Text.required(body.typeCode(), "typeCode", 40, "Loại tài liệu");
        Boolean active = jdbc.sql("select active from document_types where code = ?").param(type).query(Boolean.class).optional().orElse(null);
        if (active == null || !active) throw ApiException.badRequest("typeCode", "Loại tài liệu không tồn tại hoặc đã ngừng sử dụng.");
        LocalDate issued = Text.date(body.issuedOn(), "issuedOn", "Ngày ban hành");
        LocalDate expires = Text.date(body.expiresOn(), "expiresOn", "Ngày hết hạn");
        if (issued != null && expires != null && expires.isBefore(issued))
            throw ApiException.badRequest("expiresOn", "Ngày hết hạn phải sau ngày ban hành.");
        var tags = new LinkedHashSet<String>();
        for (String tag : body.tags() == null ? List.<String>of() : body.tags()) {
            String clean = tag == null ? "" : tag.strip().toLowerCase().replace("|", "");
            if (clean.isEmpty()) continue;
            if (clean.length() > 40) throw ApiException.badRequest("tags", "Mỗi thẻ tối đa 40 ký tự.");
            tags.add(clean);
        }
        if (tags.size() > 10) throw ApiException.badRequest("tags", "Tối đa 10 thẻ cho mỗi tài liệu.");
        return new CleanMetadata(type, Text.required(body.title(), "title", 250, "Tên tài liệu"),
                Text.optional(body.documentNumber(), "documentNumber", 100, "Số hiệu"), issued, expires,
                tags.isEmpty() ? null : String.join("|", tags), Text.optional(body.note(), "note", 1000, "Ghi chú"),
                body.details() == null ? null : vn.documentarchive.extraction.FieldCatalog.clean(type, body.details()));
    }

    private static final tools.jackson.databind.json.JsonMapper JSON = tools.jackson.databind.json.JsonMapper.builder().build();

    private static Map<String, String> parseDetails(String details) {
        if (details == null || details.isBlank()) return null;
        try {
            var out = new java.util.LinkedHashMap<String, String>();
            JSON.readTree(details).properties().forEach(e -> out.put(e.getKey(), e.getValue().isNull() ? null : e.getValue().asString()));
            return out;
        } catch (tools.jackson.core.JacksonException ex) {
            throw ApiException.badRequest("details", "Thông tin chính không đúng định dạng.");
        }
    }

    private static Map<String, String> readDetails(String stored) {
        var out = new java.util.LinkedHashMap<String, String>();
        if (stored != null) JSON.readTree(stored).properties().forEach(e -> out.put(e.getKey(), e.getValue().asString()));
        return out;
    }

    private static String writeDetails(Map<String, String> details) {
        return JSON.writeValueAsString(details);
    }

    private void storeVersion(Actor actor, UUID documentId, int versionNo, MultipartFile file, String name) {
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp tải lên.");
        }
        if (bytes.length == 0) throw ApiException.badRequest("file", "Tệp rỗng.");
        String type = inspector.contentType(bytes);
        var inspection = inspector.inspect(bytes, type);
        UUID versionId = UUID.randomUUID();
        blobs.write(versionId, bytes);
        jdbc.sql("""
                insert into document_versions (id, document_id, version_no, original_name, content_type, size_bytes, sha256,
                  scan_status, content_text, ocr_status, uploaded_by, page_hash)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(versionId, documentId, versionNo, name, type, (long) bytes.length, sha256(bytes),
                        scannerEnabled ? "PENDING" : "SKIPPED", inspection.text(),
                        inspection.needsOcr() && ocr.available() ? "PENDING" : "NONE", actor.id(), ScanCleaner.pageHash(bytes, type))
                .update();
    }

    private void requireEditableDossier(Actor actor, UUID dossierId) {
        // Locks the dossier row until the change is saved, so a supervisor confirming the dossier at the same moment waits
        // for it (and sees the new document) instead of the document landing in a dossier that is already complete.
        var dossier = jdbc.sql("select branch_id, status from dossiers where id = ? for update").param(dossierId)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
        actor.requireBranch((UUID) dossier[0]);
        if (!"IN_PROGRESS".equals(dossier[1]))
            throw ApiException.conflict("DOSSIER_LOCKED", "Chỉ hồ sơ đang bổ sung mới được thêm, sửa hoặc xóa tài liệu. Hãy mở lại hồ sơ trước.");
    }

    private void touchDossier(UUID dossierId) {
        jdbc.sql("update dossiers set updated_at = now() where id = ?").param(dossierId).update();
    }

    /** The documents this user opened or downloaded most recently, newest first, among those they may still see. */
    @GetMapping("/documents/recent")
    List<DocumentSummary> recent(Actor actor, @RequestParam(defaultValue = "8") int size) {
        var ids = jdbc.sql("""
                select target_id from audit_logs
                where user_id = ? and target_type = 'DOCUMENT' and action in ('DOCUMENT_VIEWED', 'DOCUMENT_DOWNLOADED')
                  and at > now() - interval '90 days'
                group by target_id order by max(at) desc limit 50""")
                .param(actor.id()).query(String.class).list();
        if (ids.isEmpty()) return List.of();
        UUID branch = actor.scopeBranch(null);
        var found = jdbc.sql(SELECT + " where doc.id = any(?::uuid[]) and doc.deleted_at is null" + (branch == null ? "" : " and d.branch_id = ?"))
                .params(branch == null ? new Object[] {ids.toArray(String[]::new)} : new Object[] {ids.toArray(String[]::new), branch})
                .query((rs, n) -> map(rs, null)).list();
        var byId = new java.util.HashMap<String, DocumentSummary>();
        found.forEach(d -> byId.put(d.id().toString(), d));
        return ids.stream().map(byId::get).filter(java.util.Objects::nonNull).limit(Math.clamp(size, 1, 20)).toList();
    }

    private DocumentSummary find(Actor actor, UUID id) {
        DocumentSummary document = jdbc.sql(SELECT + " where doc.id = ? and doc.deleted_at is null").param(id)
                .query((rs, n) -> map(rs, null)).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy tài liệu."));
        access.requireReadDocument(actor, document.branchId(), document.dossierId(), id);
        return document;
    }

    private DocumentSummary map(java.sql.ResultSet rs, String query) throws java.sql.SQLException {
        var tagArray = rs.getArray(17);
        List<String> tags = tagArray == null ? List.of() : Arrays.asList((String[]) tagArray.getArray());
        return new DocumentSummary(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
                rs.getString(4), rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7), rs.getString(8),
                rs.getObject(9, UUID.class), rs.getString(10), rs.getString(11), rs.getString(12), rs.getString(13),
                rs.getString(14), rs.getObject(15, LocalDate.class), rs.getObject(16, LocalDate.class), tags,
                rs.getString(18), rs.getInt(19), rs.getString(20), rs.getString(21), rs.getLong(22), rs.getString(23),
                rs.getString(29), rs.getBoolean(24), rs.getString(25), rs.getTimestamp(26).toInstant(), rs.getTimestamp(27).toInstant(),
                snippet(rs.getString(28), query), rs.getString(30), rs.getString(31), rs.getString(32),
                rs.getTimestamp(33) == null ? null : rs.getTimestamp(33).toInstant());
    }

    /** Folded, de-duplicated search words; at most 8 so a pasted paragraph cannot slow the query down. */
    static List<String> searchWords(String q) {
        if (q == null || q.isBlank()) return List.of();
        var words = new LinkedHashSet<String>();
        // Punctuation separates words, so "15/2026/HĐ" or "0101234567-001" match by their parts.
        for (String word : fold(q.strip()).split("[^\\p{L}\\p{N}]+")) {
            if (!word.isEmpty()) words.add(word);
            if (words.size() == 8) break;
        }
        return List.copyOf(words);
    }

    /**
     * Relevance score: exact word matches count 1 and near matches their trigram similarity; words found in
     * the title count double, and an exact document number or tax code puts the document first.
     */
    private static String relevance(List<String> words, List<Object> params) {
        if (words.isEmpty()) return "doc.updated_at";
        var parts = new ArrayList<String>();
        for (String word : words) {
            // Title, then other metadata, then the text. search_meta is short and already folded, so it is cheap to test
            // on every match, even tens of thousands; the title is folded only for the rows where metadata matched.
            parts.add("(case when doc.search_meta like ? then (case when archive_fold(doc.title) like ? then 3.0 else 2.0 end)"
                    + " when doc.search_text like ? then 1.0 else word_similarity(?, doc.search_meta) end)");
            params.add(Text.likePattern(word));
            params.add(Text.likePattern(word));
            params.add(Text.likePattern(word));
            params.add(word);
        }
        String whole = String.join(" ", words);
        parts.add("(case when archive_fold(doc.document_number) = ? or c.tax_code = ? then 5.0 else 0 end)");
        params.add(whole);
        params.add(whole);
        return "(" + String.join(" + ", parts) + ")";
    }

    /** A short excerpt of the extracted text around the first search word, for the result list. */
    static String snippet(String text, String query) {
        if (text == null || query == null || query.isBlank()) return null;
        String folded = fold(text);
        for (String word : query.strip().split("\\s+")) {
            int at = folded.indexOf(fold(word));
            if (at < 0) continue;
            int start = Math.max(0, at - 80), end = Math.min(text.length(), at + word.length() + 80);
            return (start > 0 ? "…" : "") + text.substring(start, end).replaceAll("\\s+", " ").strip()
                    + (end < text.length() ? "…" : "");
        }
        return null;
    }

    /** Lower-cases and removes Vietnamese diacritics while keeping string length stable. */
    public static String fold(String value) {
        StringBuilder out = new StringBuilder(value.length());
        for (char ch : value.toCharArray()) {
            if (ch == 'đ' || ch == 'Đ') { out.append('d'); continue; }
            String base = Normalizer.normalize(String.valueOf(ch), Normalizer.Form.NFD).replaceAll("\\p{M}", "");
            out.append(base.isEmpty() ? ch : Character.toLowerCase(base.charAt(0)));
        }
        return out.toString();
    }

    private static List<String> splitTags(String tags) {
        return tags == null ? List.of() : Arrays.asList(tags.split(","));
    }

    private static String originalName(MultipartFile file) {
        String name = file.getOriginalFilename();
        if (name == null || name.isBlank()) name = "tai-lieu";
        name = name.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1).replaceAll("[\\p{Cntrl}\"]", "");
        return name.length() > 255 ? name.substring(name.length() - 255) : name;
    }

    private static String stripExtension(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
