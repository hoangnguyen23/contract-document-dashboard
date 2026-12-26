package vn.documentarchive.extraction;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import vn.documentarchive.document.DocumentController;
import vn.documentarchive.document.FieldExtractor;
import vn.documentarchive.extraction.FieldCatalog.Kind;

/**
 * Finds where a value is written in the document's own text. A value the model reports but the text does not
 * contain is treated as made up and dropped. The folded copy of the text keeps every character at the same position,
 * so a match there points at the same span of the original text, which the screen highlights.
 */
public final class Grounding {
    /**
     * Where a value was found. exact: the same letters with the same diacritics, not only after folding.
     * wordsAgree: for money, whether the amount written in words next to the figures says the same (null if none).
     */
    public record Match(int start, int end, boolean exact, Boolean wordsAgree, String note) {}

    private static final Pattern MONEY_FIGURES = Pattern.compile("(?<![\\d.,])(\\d{1,3}(?:[.,]\\d{3})+|\\d{4,})(?![\\d])");
    private static final Pattern MONEY_SCALED = Pattern.compile("(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s*(ty|ti|trieu)\\b");
    private static final Pattern PERCENT = Pattern.compile("(?<![\\d.,])(\\d+(?:[.,]\\d+)?)\\s*%");
    private static final String GAP = "[^\\p{L}\\p{N}]{1,6}";

    private Grounding() {}

    /** Where the plain value is written in the text, or null when it is not there. */
    public static Match locate(Kind kind, String value, String text) {
        if (value == null || text == null || text.isBlank()) return null;
        String folded = DocumentController.fold(text);
        return switch (kind) {
            case TEXT -> text(value, text, folded, true);
            case PERSON -> text(value, text, folded, false);
            case CODE -> text(value, text, folded, false);
            case DATE -> date(value, text);
            case MONEY -> money(Long.parseLong(value), folded);
            case PERCENT -> percent(value, folded);
            case TAX_CODE -> taxCode(value, folded);
        };
    }

    private static Match text(String value, String text, String folded, boolean allowParts) {
        Match whole = phrase(value, text, folded);
        if (whole != null || !allowParts) return whole;
        // A list the model joined from separate lines ("Ký séc...; Nhận sổ phụ...") is found part by part.
        var parts = new ArrayList<Match>();
        for (String part : value.split(";|\\n|\\.\\s")) {
            if (part.isBlank()) continue;
            if (Values.words(part).size() < 2) return null;
            Match m = phrase(part, text, folded);
            if (m == null) return null;
            parts.add(m);
        }
        if (parts.size() < 2) return null;
        int start = parts.stream().mapToInt(Match::start).min().orElseThrow();
        int end = parts.stream().mapToInt(Match::end).max().orElseThrow();
        return new Match(start, end, parts.stream().allMatch(Match::exact), null, null);
    }

    private static Match phrase(String value, String text, String folded) {
        var tokens = new ArrayList<String>();
        for (String t : DocumentController.fold(value).split("[^\\p{L}\\p{N}]+")) if (!t.isEmpty()) tokens.add(Pattern.quote(t));
        if (tokens.isEmpty()) return null;
        Matcher m = Pattern.compile("(?<![\\p{L}\\p{N}])" + String.join(GAP, tokens) + "(?![\\p{L}\\p{N}])").matcher(folded);
        Match first = null;
        while (m.find()) {
            boolean exact = letters(text.substring(m.start(), m.end())).equals(letters(value));
            if (exact) return new Match(m.start(), m.end(), true, null, null);
            if (first == null) first = new Match(m.start(), m.end(), false, null, "Chỉ khớp khi bỏ dấu tiếng Việt.");
        }
        return first;
    }

    /**
     * The passage of the text that a long value was copied from with a word or two left out or changed ("phường Thới
     * Đông" for "phường Thới An Đông"), or null. At least five words, four fifths of them in the text in the same
     * order and close together. The caller must use the text's own words, never the model's.
     */
    public static Match nearly(String value, String text) {
        var wanted = new ArrayList<String>();
        for (String t : DocumentController.fold(value).split("[^\\p{L}\\p{N}]+")) if (!t.isEmpty()) wanted.add(t);
        int n = wanted.size(), slack = Math.max(1, n / 5);
        if (n < 5) return null;
        var words = new ArrayList<String>();
        var starts = new ArrayList<Integer>();
        var ends = new ArrayList<Integer>();
        Matcher m = Pattern.compile("[\\p{L}\\p{N}]+").matcher(DocumentController.fold(text));
        while (m.find()) {
            words.add(m.group());
            starts.add(m.start());
            ends.add(m.end());
        }
        int best = 0, from = -1, to = -1;
        for (int i = 0; i < words.size(); i++) {
            if (!wanted.subList(0, Math.min(n, slack + 1)).contains(words.get(i))) continue;
            int next = wanted.indexOf(words.get(i)) + 1, found = 1, last = i;
            for (int j = i + 1; j < words.size() && j <= last + slack + 1 && next < n; j++) {
                int at = wanted.subList(next, Math.min(n, next + slack + 1)).indexOf(words.get(j));
                if (at < 0) continue;
                next += at + 1;
                found++;
                last = j;
            }
            if (found > best) {
                best = found;
                from = i;
                to = last;
            }
        }
        if (best * 5 < n * 4 || (to - from + 1 - best) > slack) return null;
        return new Match(starts.get(from), ends.get(to), false, null, "AI chép không sát chữ, giá trị được lấy lại từ văn bản.");
    }

    private static Match date(String value, String text) {
        LocalDate date = LocalDate.parse(value);
        for (var d : FieldExtractor.datesIn(text)) if (d.date().equals(date)) return new Match(d.start(), d.end(), true, null, null);
        return null;
    }

    private static Match money(long amount, String folded) {
        for (Pattern p : List.of(MONEY_FIGURES, MONEY_SCALED)) {
            Matcher m = p.matcher(folded);
            while (m.find()) {
                Long found = Values.money(m.group());
                if (found == null || found != amount) continue;
                return withWords(amount, folded, m.start(), m.end());
            }
        }
        // Written only in words ("ba tỷ đồng").
        for (var run : VietnameseNumbers.runs(folded))
            if (run.value() == amount) return new Match(run.start(), run.end(), true, true, "Số tiền chỉ được viết bằng chữ.");
        return null;
    }

    /** Compares the figures with the amount written in words right after them ("(Bằng chữ: …)"), when there is one. */
    private static Match withWords(long amount, String folded, int start, int end) {
        String after = folded.substring(end, Math.min(folded.length(), end + 160));
        var runs = VietnameseNumbers.runs(after);
        if (runs.isEmpty()) return new Match(start, end, true, null, null);
        var words = runs.getFirst();
        if (words.value() == amount) return new Match(start, end + words.end(), true, true, null);
        return new Match(start, end, true, false, "Số tiền bằng chữ trên văn bản là " + Values.grouped(words.value())
                + " đồng, khác số tiền bằng số.");
    }

    private static Match percent(String value, String folded) {
        double rate = Values.rate(value);
        Matcher m = PERCENT.matcher(folded);
        while (m.find()) if (Math.abs(Values.rate(m.group(1)) - rate) < 1e-9) return new Match(m.start(), m.end(), true, null, null);
        return null;
    }

    private static Match taxCode(String value, String folded) {
        String digits = value.replaceAll("\\D", "");
        var pattern = new StringBuilder("(?<!\\d)");
        for (int i = 0; i < digits.length(); i++) {
            if (i > 0) pattern.append(i == 10 ? "\\s*-?\\s*" : "[ .]?");
            pattern.append(digits.charAt(i));
        }
        Matcher m = Pattern.compile(pattern.append("(?!\\d)").toString()).matcher(folded);
        return m.find() ? new Match(m.start(), m.end(), true, null, null) : null;
    }

    /** Letters and digits only, lower case, diacritics kept. */
    private static String letters(String value) {
        return java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFC).toLowerCase(java.util.Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}]", "");
    }
}
