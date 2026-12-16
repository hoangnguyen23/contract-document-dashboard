package vn.documentarchive.extraction;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import vn.documentarchive.document.FieldExtractor;
import vn.documentarchive.document.PartyExtractor;
import vn.documentarchive.extraction.FieldCatalog.Field;
import vn.documentarchive.extraction.FieldCatalog.Kind;

/**
 * Reads a document's details with the local model, then keeps only what the document really says: every value must
 * have the right format and be found in the document's own text, or it is dropped. What is left is a suggestion with
 * a confidence score that this class computes from those checks (the model does not grade itself), and it is
 * compared with what the old rules found, so a person sees both when they disagree. Nothing here is saved.
 */
@Service
public class AiExtractor {
    /**
     * One suggested value. start/end point into the text that was read, for highlighting. rule is what the rules found
     * for the same field (null when they found nothing or have no rule for it); agreesWithRule is null then too.
     */
    public record Suggestion(String key, String label, Kind kind, String value, String display, int confidence, String level,
                             int start, int end, String source, String rule, String ruleDisplay, Boolean agreesWithRule,
                             List<String> notes) {}

    /** A value the model gave that was dropped, and why. */
    public record Rejected(String key, String label, String value, String reason) {}

    /** available is false when Ollama is off, missing or failed; message then says why, and the rules still apply. */
    public record Result(boolean available, String model, long millis, String message, List<Suggestion> fields,
                         List<Rejected> rejected) {
        static Result unavailable(String model, String message) {
            return new Result(false, model, 0, message, List.of(), List.of());
        }
    }

    private static final String SYSTEM = """
            Bạn là công cụ trích thông tin từ giấy tờ ngân hàng viết bằng tiếng Việt.
            Chỉ dùng thông tin có trong văn bản được gửi. Chép nguyên văn giá trị như trong văn bản, không diễn giải, \
            không tự tính, không đoán. Trường nào văn bản không ghi thì trả null. Chỉ trả về một đối tượng JSON.""";

    private final OllamaClient ollama;
    private final int maxChars;

    AiExtractor(OllamaClient ollama, @Value("${archive.ai.max-chars}") int maxChars) {
        this.ollama = ollama;
        this.maxChars = maxChars;
    }

    public OllamaClient.Status status() {
        return ollama.status();
    }

    /** The model's suggestions for a document of this type, checked against its text. */
    public Result extract(String text, String typeCode, String typeName) {
        if (text == null || text.isBlank()) return Result.unavailable(ollama.model(), "Tệp không có chữ để AI đọc.");
        List<Field> fields = FieldCatalog.all(typeCode);
        OllamaClient.Answer answer;
        try {
            answer = ollama.extract(SYSTEM, prompt(text, typeName, fields), schema(fields));
        } catch (OllamaClient.Unavailable ex) {
            return Result.unavailable(ollama.model(), ex.getMessage());
        }
        Map<String, String> rules = rules(text);
        var suggestions = new ArrayList<Suggestion>();
        var rejected = new ArrayList<Rejected>();
        for (Field field : fields) {
            String raw = raw(answer.json().path(field.key()));
            // On a registration certificate the enterprise code is the tax code; the small model often gives it once,
            // as the document number, and leaves the tax code empty or puts the representative's personal ID there.
            if (taxCodeIn(raw) == null && field.key().equals("taxCode") && "DKKD".equals(typeCode)) {
                String code = taxCodeIn(raw(answer.json().path("documentNumber")));
                if (code != null) raw = code;
            }
            if (raw == null) continue;
            String value = Values.normalize(field.kind(), raw);
            String problem = value == null ? "Không đúng định dạng." : Values.formatProblem(field.kind(), value);
            if (problem != null) {
                rejected.add(new Rejected(field.key(), field.label(), raw, problem.substring(0, 1).toUpperCase() + problem.substring(1)));
                continue;
            }
            var match = Grounding.locate(field.kind(), value, text);
            if (match == null) {
                rejected.add(new Rejected(field.key(), field.label(), raw, "Không tìm thấy giá trị này trong chữ của tài liệu."));
                continue;
            }
            suggestions.add(suggestion(field, value, match, text, rules.get(field.key())));
        }
        return new Result(true, ollama.model(), answer.millis(), null, suggestions, rejected);
    }

    private static Suggestion suggestion(Field field, String value, Grounding.Match match, String text, String rule) {
        var notes = new ArrayList<String>();
        int confidence = match.exact() ? 75 : 60;
        if (match.note() != null) notes.add(match.note());
        if (field.kind() != Kind.TEXT && field.kind() != Kind.PERSON && field.kind() != Kind.CODE) confidence += 5; // a strict format was checked
        if (Boolean.TRUE.equals(match.wordsAgree())) {
            confidence += 10;
            notes.add("Số tiền bằng số khớp với phần viết bằng chữ.");
        }
        Boolean agrees = null;
        String ruleDisplay = null;
        if (rule != null) {
            agrees = Values.same(field.kind(), value, rule);
            confidence += agrees ? 15 : -25;
            ruleDisplay = ruleDisplay(field.kind(), rule, text);
            notes.add(agrees ? "Khớp với kết quả của quy tắc cũ." : "Khác với kết quả của quy tắc cũ (" + ruleDisplay + ").");
        }
        if (Boolean.FALSE.equals(match.wordsAgree())) confidence = Math.min(confidence, 35);
        confidence = Math.clamp(confidence, 5, 98);
        String level = confidence >= 80 ? "HIGH" : confidence >= 55 ? "MEDIUM" : "LOW";
        String source = text.substring(match.start(), match.end()).replaceAll("\\s+", " ").strip();
        return new Suggestion(field.key(), field.label(), field.kind(), value, Values.display(field.kind(), value), confidence, level,
                match.start(), match.end(), source, rule, ruleDisplay, agrees, notes);
    }

    /** The rules keep names folded; show them as written in the document when they can be found there. */
    private static String ruleDisplay(Kind kind, String rule, String text) {
        if (kind == Kind.TEXT || kind == Kind.PERSON) {
            var m = Grounding.locate(kind, rule, text);
            if (m != null) return text.substring(m.start(), m.end()).replaceAll("\\s+", " ").strip();
        }
        return Values.display(kind, rule);
    }

    /** What the old rules find in the same text, in the same plain form as the model's values. */
    public static Map<String, String> rules(String text) {
        var out = new LinkedHashMap<String, String>();
        var f = FieldExtractor.extract(text);
        put(out, "documentNumber", Kind.CODE, f.documentNumber());
        if (f.issuedOn() != null) out.put("issuedOn", f.issuedOn().toString());
        if (f.expiresOn() != null) out.put("expiresOn", f.expiresOn().toString());
        put(out, "taxCode", Kind.TAX_CODE, f.taxCode());
        put(out, "companyName", Kind.TEXT, f.companyName());
        put(out, "representative", Kind.PERSON, PartyExtractor.legalRepresentative(text));
        Long capital = PartyExtractor.charterCapital(text);
        if (capital != null && capital > 0) out.put("charterCapital", capital.toString());
        put(out, "address", Kind.TEXT, PartyExtractor.headOffice(text));
        put(out, "grantor", Kind.PERSON, PartyExtractor.grantor(text));
        put(out, "grantee", Kind.PERSON, PartyExtractor.grantee(text));
        return out;
    }

    private static void put(Map<String, String> out, String key, Kind kind, String raw) {
        String value = Values.normalize(kind, raw);
        if (value != null && Values.formatProblem(kind, value) == null) out.put(key, value);
    }

    /** The value when it has the form of a tax code, else null. */
    private static String taxCodeIn(String raw) {
        if (raw == null) return null;
        String value = Values.normalize(Kind.TAX_CODE, raw);
        return value != null && Values.formatProblem(Kind.TAX_CODE, value) == null ? raw : null;
    }

    private static String raw(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return null;
        String value;
        if (node.isArray()) {
            var parts = new ArrayList<String>();
            for (JsonNode item : node) parts.add(item.asString());
            value = String.join("; ", parts);
        } else {
            value = node.asString();
        }
        value = value.strip();
        // A bare label ("Số:") is the model saying there is no value.
        String folded = vn.documentarchive.document.DocumentController.fold(value).replaceAll("[\\s:.,;]+$", "");
        if (value.isEmpty() || List.of("", "so", "null", "khong", "khong co", "khong ghi", "khong ro", "chua ro", "khong co thong tin", "n/a", "-").contains(folded)) return null;
        return value;
    }

    private String prompt(String text, String typeName, List<Field> fields) {
        String body = text.length() > maxChars ? text.substring(0, maxChars) : text;
        var out = new StringBuilder("Loại tài liệu: ").append(typeName == null ? "chưa rõ" : typeName).append("\n");
        out.append("Các trường cần lấy (khóa JSON: ý nghĩa):\n");
        for (Field f : fields) out.append("- ").append(f.key()).append(": ").append(f.hint()).append("\n");
        out.append("\nVĂN BẢN:\n\"\"\"\n").append(body.strip()).append("\n\"\"\"");
        return out.toString();
    }

    private static Map<String, Object> schema(List<Field> fields) {
        var properties = new LinkedHashMap<String, Object>();
        for (Field f : fields) properties.put(f.key(), Map.of("type", List.of("string", "null")));
        return Map.of("type", "object", "properties", properties, "required", fields.stream().map(Field::key).toList());
    }
}
