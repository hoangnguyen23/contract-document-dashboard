package vn.documentarchive.common;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;

/** Small input helpers shared by the controllers. */
public final class Text {
    private Text() {}

    public static String required(String value, String field, int max, String label) {
        String trimmed = value == null ? "" : value.strip();
        if (trimmed.isEmpty()) throw ApiException.badRequest(field, label + " là bắt buộc.");
        if (trimmed.length() > max) throw ApiException.badRequest(field, label + " tối đa " + max + " ký tự.");
        return trimmed;
    }

    public static String optional(String value, String field, int max, String label) {
        if (value == null || value.isBlank()) return null;
        String trimmed = value.strip();
        if (trimmed.length() > max) throw ApiException.badRequest(field, label + " tối đa " + max + " ký tự.");
        return trimmed;
    }

    public static LocalDate date(String value, String field, String label) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDate.parse(value.strip());
        } catch (DateTimeParseException ex) {
            throw ApiException.badRequest(field, label + " phải có dạng YYYY-MM-DD.");
        }
    }

    /** Escapes LIKE wildcards so user text is matched literally. */
    public static String likePattern(String query) {
        String escaped = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return "%" + escaped + "%";
    }
}
