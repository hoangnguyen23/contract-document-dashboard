package vn.documentarchive.extraction;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import vn.documentarchive.document.DateRoles;
import vn.documentarchive.document.DocumentController;
import vn.documentarchive.document.FieldExtractor;
import vn.documentarchive.document.PartyExtractor;
import vn.documentarchive.extraction.FieldCatalog.Field;
import vn.documentarchive.extraction.FieldCatalog.Kind;

/**
 * Reads a document's details with the Gemini model, then keeps only what the document really says: every value must
 * have the right format and be found in the document's own text, or it is dropped. What is left is combined with what
 * the rules found: a rule fills a field the model left empty, and where the two differ the value whose place in the
 * text is better labelled is suggested and the other one is shown next to it. The confidence score is computed here
 * from those checks (the model does not grade itself). Nothing here is saved.
 */
@Service
public class AiExtractor {
    /** Who read the suggested value: the model, or the rules where the model had nothing or a worse-labelled value. */
    public enum Origin { AI, RULE }

    /**
     * One suggested value. start/end point into the text that was read, for highlighting. rule is what the rules found
     * for the same field (null when they found nothing or have no rule for it) and ai what the model found (null when
     * it found nothing that passed the checks); agreesWithRule compares the two and is null when either is missing.
     */
    public record Suggestion(String key, String label, Kind kind, String value, String display, int confidence, String level,
                             int start, int end, String source, String rule, String ruleDisplay, Boolean agreesWithRule,
                             List<String> notes, Origin origin, String ai, String aiDisplay) {}

    /** A value the model gave that was dropped, and why. */
    public record Rejected(String key, String label, String value, String reason) {}

    /** available is false when the AI service is off, unreachable or failed; message then says why, and the rules still apply. */
    public record Result(boolean available, String model, long millis, String message, List<Suggestion> fields,
                         List<Rejected> rejected) {
        static Result unavailable(String model, String message) {
            return new Result(false, model, 0, message, List.of(), List.of());
        }
    }

    /** How much better labelled a date of the rules must be to replace the one the model chose. */
    private static final int MARGIN = 15;

    private static final String SYSTEM = """
            Bạn là công cụ trích thông tin từ giấy tờ ngân hàng viết bằng tiếng Việt.
            Chỉ dùng thông tin có trong văn bản được gửi. Chép nguyên văn giá trị như trong văn bản, không diễn giải, \
            không tự tính, không đoán. Trường nào văn bản không ghi thì trả null. Chỉ trả về một đối tượng JSON.""";

    /** "36 tháng kể từ ngày giải ngân đầu tiên", "03 năm, từ …": the length at the start of a term. */
    private static final Pattern LENGTH = Pattern.compile("(?iu)^(\\d{1,3}\\s*(?:\\([^)]{1,30}\\)\\s*)?(?:tháng|năm|ngày))(?=\\s*(?:[,.;]|kể từ|tính từ|từ))");
    private static final Pattern SENTENCE_END = Pattern.compile("(?<=[\\p{L}\\p{N}]{3})\\.\\s+(?=\\p{Lu})");
    private static final Pattern POSITION = Pattern.compile("^(?:tong giam doc|pho |giam doc|chu tich|truong phong|cong ty|ngan hang)");

    private final GeminiClient gemini;
    private final int maxChars;

    AiExtractor(GeminiClient gemini, @Value("${archive.ai.max-chars}") int maxChars) {
        this.gemini = gemini;
        this.maxChars = maxChars;
    }

    public GeminiClient.Status status() {
        return gemini.status();
    }

    /** The model's suggestions for a document of this type, checked against its text. */
    public Result extract(String text, String typeCode, String typeName) {
        if (text == null || text.isBlank()) return Result.unavailable(gemini.model(), "Tệp không có chữ để AI đọc.");
        List<Field> fields = FieldCatalog.all(typeCode);
        GeminiClient.Answer answer;
        try {
            answer = gemini.extract(SYSTEM, prompt(text, typeName, fields), schema(fields));
        } catch (GeminiClient.Unavailable ex) {
            return Result.unavailable(gemini.model(), ex.getMessage());
        }
        var rules = rules(text, typeCode);
        var rejected = new ArrayList<Rejected>();
        var found = new LinkedHashMap<String, Reading>();
        for (Field field : fields) {
            Reading reading = check(field, raw(answer.json(), field.key(), typeCode), text, rejected);
            if (reading != null) found.put(field.key(), reading);
        }
        var suggestions = new ArrayList<Suggestion>();
        for (Field field : fields) {
            var s = combine(field, found.get(field.key()), rules.get(field.key()), text, typeCode);
            if (s != null) suggestions.add(s);
        }
        dropImpossibleExpiry(suggestions, rejected);
        return new Result(true, gemini.model(), answer.millis(), null, suggestions, rejected);
    }

    /** A value in its plain form and where the text says it. */
    private record Reading(String value, Grounding.Match match) {}

    /** The model's raw value for a field, or null. */
    private static String raw(JsonNode json, String key, String typeCode) {
        String raw = raw(json.path(key));
        // On a registration certificate the enterprise code is the tax code; a model often gives it once,
        // as the document number, and leaves the tax code empty or puts the representative's personal ID there.
        if (taxCodeIn(raw) == null && key.equals("taxCode") && "DKKD".equals(typeCode)) {
            String code = taxCodeIn(raw(json.path("documentNumber")));
            if (code != null) return code;
        }
        return raw;
    }

    /** Keeps a value of the model only when it has the right form and the text says it; otherwise notes why not. */
    private static Reading check(Field field, String raw, String text, List<Rejected> rejected) {
        if (raw == null) return null;
        String value = Values.normalize(field.kind(), tidy(field.key(), raw));
        String problem = value == null ? "không đúng định dạng." : Values.formatProblem(field.kind(), value);
        if (problem == null && field.kind() == Kind.PERSON && POSITION.matcher(DocumentController.fold(value)).find()) problem = "đây là chức danh hoặc tổ chức, không phải họ tên.";
        if (problem == null && field.key().equals("documentNumber") && !value.matches(".*\\d.*")) problem = "số hiệu phải có chữ số.";
        if (problem != null) {
            rejected.add(new Rejected(field.key(), field.label(), raw, problem.substring(0, 1).toUpperCase() + problem.substring(1)));
            return null;
        }
        var match = Grounding.locate(field.kind(), value, text);
        if (match == null && field.kind() == Kind.TEXT) {
            match = Grounding.nearly(value, text);
            if (match != null) value = Values.normalize(Kind.TEXT, text.substring(match.start(), match.end()));
        }
        if (match == null) {
            rejected.add(new Rejected(field.key(), field.label(), raw, "Không tìm thấy giá trị này trong chữ của tài liệu."));
            return null;
        }
        if (field.key().equals("documentNumber") && isFormCode(text, match.start())) {
            rejected.add(new Rejected(field.key(), field.label(), raw, "Đây là ký hiệu mẫu biểu, không phải số hiệu văn bản."));
            return null;
        }
        return new Reading(value, match);
    }

    /** The model copies past the end of a value: the length of a term is enough, and other details are one sentence. */
    private static String tidy(String key, String raw) {
        if (key.equals("term")) {
            var length = LENGTH.matcher(raw.strip());
            if (length.find()) return length.group(1);
        }
        return key.equals("term") || key.equals("collateral") ? SENTENCE_END.split(raw.strip(), 2)[0] : raw;
    }

    /** "Mẫu biểu số: MB-07": the code of the printed form, not the number of this document. */
    private static boolean isFormCode(String text, int start) {
        String before = DocumentController.fold(text.substring(Math.max(0, start - 30), start));
        int label = before.lastIndexOf("so");
        return label >= 0 && before.substring(label).matches("so\\s*[:.]?\\s*") && FieldExtractor.isOtherNumber(before, label);
    }

    /** One suggestion out of what the model and the rules read, or null when neither has a value the text supports. */
    private static Suggestion combine(Field field, Reading ai, String rule, String text, String typeCode) {
        if (rule == null) return ai == null ? null : suggestion(field, ai, null, null, text, Origin.AI);
        if (ai != null && Values.same(field.kind(), ai.value(), rule) && !cutShort(field, ai.value(), rule))
            return suggestion(field, ai, ai.value(), rule, text, Origin.AI);
        if (ai != null && !rulePrevails(field, ai.value(), rule, text, typeCode)) return suggestion(field, ai, ai.value(), rule, text, Origin.AI);
        if (ai == null && !labelled(field, rule, text, typeCode)) return null;
        var match = Grounding.locate(field.kind(), rule, text);
        if (match == null) return ai == null ? null : suggestion(field, ai, ai.value(), rule, text, Origin.AI);
        // Rules compare names without diacritics; the suggestion is written as in the document.
        String value = field.kind() == Kind.TEXT || field.kind() == Kind.PERSON
                ? Values.normalize(field.kind(), text.substring(match.start(), match.end())) : rule;
        return suggestion(field, new Reading(value, match), ai == null ? null : ai.value(), rule, text, Origin.RULE);
    }

    /** Whether the rules' value is the better one where the two differ. */
    private static boolean rulePrevails(Field field, String ai, String rule, String text, String typeCode) {
        return switch (field.key()) {
            case "issuedOn" -> DateRoles.issueScore(text, LocalDate.parse(rule), typeCode) >= DateRoles.issueScore(text, LocalDate.parse(ai), typeCode) + MARGIN;
            case "expiresOn" -> DateRoles.expiryScore(text, LocalDate.parse(rule)) >= DateRoles.expiryScore(text, LocalDate.parse(ai)) + MARGIN;
            // The rule reads the amount right after the words "vốn điều lệ"; the model may take one member's share.
            case "charterCapital" -> true;
            // Printed under the title of the certificate, after its label, before any other company's code.
            case "taxCode", "documentNumber" -> "DKKD".equals(typeCode);
            default -> cutShort(field, ai, rule);
        };
    }

    /** The model dropped the end of a name: "Nguyễn Văn" for "Nguyễn Văn An". */
    private static boolean cutShort(Field field, String ai, String rule) {
        return field.kind() == Kind.PERSON && Values.words(rule).size() > Values.words(ai).size() && Values.words(rule).containsAll(Values.words(ai));
    }

    /** A rule alone may fill a field only when the text labels the value; a date it merely guessed stays empty. */
    private static boolean labelled(Field field, String rule, String text, String typeCode) {
        return switch (field.key()) {
            case "issuedOn" -> DateRoles.issueScore(text, LocalDate.parse(rule), typeCode) >= DateRoles.LABELLED;
            case "expiresOn" -> DateRoles.expiryScore(text, LocalDate.parse(rule)) > 55;
            default -> true;
        };
    }

    /** A paper does not end before it is issued: the later role of such a pair was read from some other date. */
    private static void dropImpossibleExpiry(List<Suggestion> suggestions, List<Rejected> rejected) {
        var issued = suggestions.stream().filter(s -> s.key().equals("issuedOn")).findFirst();
        var expires = suggestions.stream().filter(s -> s.key().equals("expiresOn")).findFirst();
        if (issued.isEmpty() || expires.isEmpty() || expires.get().value().compareTo(issued.get().value()) > 0) return;
        suggestions.remove(expires.get());
        rejected.add(new Rejected(expires.get().key(), expires.get().label(), expires.get().display(), "Ngày hết hạn không sau ngày ban hành."));
    }

    private static Suggestion suggestion(Field field, Reading reading, String ai, String rule, String text, Origin origin) {
        var match = reading.match();
        var notes = new ArrayList<String>();
        int confidence = match.exact() ? 75 : 60;
        if (match.note() != null) notes.add(match.note());
        if (field.kind() != Kind.TEXT && field.kind() != Kind.PERSON && field.kind() != Kind.CODE) confidence += 5; // a strict format was checked
        if (Boolean.TRUE.equals(match.wordsAgree())) {
            confidence += 10;
            notes.add("Số tiền bằng số khớp với phần viết bằng chữ.");
        }
        if (origin == Origin.AI) ai = reading.value();
        Boolean agrees = null;
        String ruleDisplay = rule == null ? null : ruleDisplay(field.kind(), rule, text);
        if (rule != null && ai != null) {
            agrees = Values.same(field.kind(), ai, rule) && !cutShort(field, ai, rule);
            confidence += agrees ? 15 : -25;
            notes.add(agrees ? "Khớp với kết quả của quy tắc cũ."
                    : origin == Origin.AI ? "Khác với kết quả của quy tắc cũ (" + ruleDisplay + ")."
                    : "Lấy theo quy tắc; AI đọc khác (" + Values.display(field.kind(), ai) + ").");
        } else if (origin == Origin.RULE) {
            // Only one side read it, so it never counts as sure.
            confidence = Math.min(confidence, 70);
            notes.add("AI không đọc được trường này; giá trị do quy tắc tìm thấy.");
        }
        if (Boolean.FALSE.equals(match.wordsAgree())) confidence = Math.min(confidence, 35);
        confidence = Math.clamp(confidence, 5, 98);
        String level = confidence >= 80 ? "HIGH" : confidence >= 55 ? "MEDIUM" : "LOW";
        String source = text.substring(match.start(), match.end()).replaceAll("\\s+", " ").strip();
        return new Suggestion(field.key(), field.label(), field.kind(), reading.value(), Values.display(field.kind(), reading.value()), confidence, level,
                match.start(), match.end(), source, rule, ruleDisplay, agrees, notes, origin, ai, ai == null ? null : Values.display(field.kind(), ai));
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
    public static Map<String, String> rules(String text, String typeCode) {
        var out = new LinkedHashMap<String, String>();
        var f = FieldExtractor.extract(text, typeCode);
        // The number of a registration certificate is the enterprise code itself.
        put(out, "documentNumber", Kind.CODE, "DKKD".equals(typeCode) && f.taxCode() != null ? f.taxCode() : f.documentNumber());
        if (f.issuedOn() != null) out.put("issuedOn", f.issuedOn().toString());
        if (f.expiresOn() != null) out.put("expiresOn", f.expiresOn().toString());
        put(out, "taxCode", Kind.TAX_CODE, f.taxCode());
        put(out, "companyName", Kind.TEXT, f.companyName());
        put(out, "representative", Kind.PERSON, PartyExtractor.legalRepresentative(text));
        Long capital = PartyExtractor.charterCapital(text);
        if (capital != null && capital > 0) out.put("charterCapital", capital.toString());
        put(out, "address", Kind.TEXT, PartyExtractor.headOffice(text));
        put(out, "grantor", Kind.PERSON, PartyExtractor.likelyGrantor(text));
        put(out, "grantee", Kind.PERSON, PartyExtractor.likelyGrantee(text));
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
        String folded = DocumentController.fold(value).replaceAll("[\\s:.,;]+$", "");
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
