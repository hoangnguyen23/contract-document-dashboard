package vn.documentarchive.extraction;

import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import vn.documentarchive.document.DocumentController;
import vn.documentarchive.document.FieldExtractor;
import vn.documentarchive.extraction.FieldCatalog.Kind;

/**
 * The plain form of each kind of value (money as digits, dates as ISO, a rate as "7,9%/năm"), its format rules,
 * and when two values mean the same thing. Shared by the model's answers, the rules and what people type.
 */
public final class Values {
    private static final Pattern GROUPED = Pattern.compile("(?<![\\d.,])(\\d{1,3}(?:[.,]\\d{3})+|\\d+)(?![\\d])");
    private static final Pattern SCALED = Pattern.compile("(\\d+(?:[.,]\\d+)?)\\s*(ty|ti|trieu|nghin|ngan)\\b");
    private static final Pattern NUMBER = Pattern.compile("(\\d+(?:[.,]\\d+)?)");
    private static final Pattern RATE_UNIT = Pattern.compile("%\\s*/\\s*(nam|thang)");
    private static final DateTimeFormatter DMY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private Values() {}

    /** The plain form of a value, or null when it cannot be read as its kind at all. */
    public static String normalize(Kind kind, String raw) {
        if (raw == null) return null;
        String value = raw.strip().replaceAll("^[\"'“”]+|[\"'“”]+$", "").replaceAll("\\s+", " ").strip();
        if (value.isEmpty()) return null;
        return switch (kind) {
            case TEXT -> trimPunctuation(value);
            case PERSON -> person(value);
            case CODE -> trimPunctuation(value.replaceFirst("(?iu)^s[ốo]\\s*(hi[ệe]u)?(\\s*[:.]\\s*|\\s+(?=\\S*\\d))", ""));
            case DATE -> {
                LocalDate date = date(value);
                yield date == null ? null : date.toString();
            }
            case MONEY -> {
                Long amount = money(value);
                yield amount == null ? null : amount.toString();
            }
            case PERCENT -> {
                Matcher m = NUMBER.matcher(value);
                if (!m.find()) yield null;
                Matcher unit = RATE_UNIT.matcher(DocumentController.fold(value));
                yield m.group(1).replace('.', ',') + "%" + (unit.find() ? "/" + (unit.group(1).equals("nam") ? "năm" : "tháng") : "");
            }
            case TAX_CODE -> value.replaceAll("[\\s.]", "").replaceAll("[–—]", "-");
        };
    }

    /** What is wrong with a value already in its plain form, or null when it is fine. */
    public static String formatProblem(Kind kind, String value) {
        return switch (kind) {
            case TAX_CODE -> value.matches("\\d{10}(-\\d{3})?|\\d{13}") ? null : "phải gồm 10 chữ số (hoặc 13 chữ số với đơn vị phụ thuộc).";
            case MONEY -> {
                long amount = Long.parseLong(value);
                yield amount > 0 && amount <= 10_000_000_000_000_000L ? null : "phải là một số tiền dương.";
            }
            case PERCENT -> {
                double rate = rate(value);
                yield rate > 0 && rate <= 100 ? null : "phải là tỷ lệ phần trăm từ 0 đến 100.";
            }
            case DATE -> {
                int year = LocalDate.parse(value).getYear();
                yield year >= 1950 && year <= 2100 ? null : "phải là một ngày hợp lệ.";
            }
            case TEXT -> value.length() > 500 ? "tối đa 500 ký tự." : words(value).size() < 2 ? "quá ngắn để là một giá trị." : null;
            case PERSON -> value.matches(".*\\d.*") || words(value).size() < 2 || words(value).size() > 7 ? "không giống một họ và tên." : null;
            case CODE -> value.length() > 500 ? "tối đa 500 ký tự." : null;
        };
    }

    /** Whether two plain values say the same thing. Names and texts compare by their words, ignoring case and diacritics. */
    public static boolean same(Kind kind, String a, String b) {
        if (a == null || b == null) return false;
        return switch (kind) {
            case TEXT, PERSON -> {
                Set<String> x = words(a), y = words(b);
                if (x.isEmpty() || y.isEmpty()) yield false;
                if (x.equals(y)) yield true;
                // One names a little more than the other ("Ông Nguyễn Văn An" and "Nguyễn Văn An").
                Set<String> small = x.size() <= y.size() ? x : y, large = small == x ? y : x;
                yield small.size() >= 3 && small.size() * 5 >= large.size() * 3 && large.containsAll(small);
            }
            case CODE -> alnum(a).equals(alnum(b));
            case PERCENT -> Math.abs(rate(a) - rate(b)) < 1e-9;
            case TAX_CODE -> a.replaceAll("\\D", "").equals(b.replaceAll("\\D", ""));
            case DATE, MONEY -> a.equals(b);
        };
    }

    /** How a plain value reads on screen. */
    public static String display(Kind kind, String value) {
        if (value == null) return null;
        return switch (kind) {
            case MONEY -> grouped(Long.parseLong(value)) + " đồng";
            case DATE -> LocalDate.parse(value).format(DMY);
            default -> value;
        };
    }

    public static String grouped(long amount) {
        var format = new DecimalFormat("#,###", DecimalFormatSymbols.getInstance(Locale.GERMANY));
        return format.format(amount);
    }

    static LocalDate date(String value) {
        try {
            if (value.matches("\\d{4}-\\d{2}-\\d{2}")) return LocalDate.parse(value);
        } catch (DateTimeParseException ex) {
            return null;
        }
        var found = FieldExtractor.datesIn(value);
        return found.isEmpty() ? null : found.getFirst().date();
    }

    /** "12.000.000.000 đồng", "3 tỷ đồng" or "Ba tỷ đồng" as a number of đồng. */
    static Long money(String value) {
        String folded = DocumentController.fold(value);
        Matcher scaled = SCALED.matcher(folded);
        if (scaled.find()) {
            long unit = switch (scaled.group(2)) { case "ty", "ti" -> 1_000_000_000L; case "trieu" -> 1_000_000L; default -> 1_000L; };
            try {
                return new BigDecimal(scaled.group(1).replace(',', '.')).multiply(BigDecimal.valueOf(unit)).longValueExact();
            } catch (ArithmeticException ex) {
                return null;
            }
        }
        Matcher grouped = GROUPED.matcher(folded);
        while (grouped.find()) {
            String digits = grouped.group(1).replaceAll("[.,]", "");
            if (digits.length() > 17) continue;
            long amount = Long.parseLong(digits);
            if (amount >= 1000) return amount;
        }
        return VietnameseNumbers.parse(value.replaceAll("\\(.*?\\)", " ").replaceFirst("(?i)^b[ằa]ng ch[ữu]\\s*:?", ""));
    }

    static double rate(String value) {
        Matcher m = NUMBER.matcher(value);
        return m.find() ? Double.parseDouble(m.group(1).replace(',', '.')) : -1;
    }

    /** Words of a text, folded, without the honorifics that a name may or may not carry. */
    static Set<String> words(String text) {
        var tokens = new java.util.ArrayList<>(Arrays.asList(DocumentController.fold(text).split("[^\\p{L}\\p{N}]+")));
        tokens.removeIf(String::isEmpty);
        // "Ông/Bà Nguyễn Văn An": the title in front is not part of the name.
        while (tokens.size() > 2 && (tokens.getFirst().equals("ong") || tokens.getFirst().equals("ba"))) tokens.removeFirst();
        return new LinkedHashSet<>(tokens);
    }

    static String alnum(String text) {
        return DocumentController.fold(text).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    private static final Pattern TITLE = Pattern.compile("^(ong\\s*/\\s*ba|ong|ba)\\b\\s*[:.]?\\s*");
    private static final Pattern NAME_END = Pattern.compile("\\s*(?:[–—~|(,;]| - | chuc vu| chu tich| tong giam doc| pho tong giam doc| pho giam doc| giam doc| truong phong| ke toan truong| chuc danh| so dinh danh| so cccd| sinh ngay| dia chi| dai dien).*$");

    /** "Ông/Bà: VÕ MINH TUẤN – Chức vụ: Giám đốc" becomes "Võ Minh Tuấn". */
    private static String person(String value) {
        String folded = DocumentController.fold(value);
        Matcher title = TITLE.matcher(folded);
        int start = title.find() ? title.end() : 0;
        Matcher end = NAME_END.matcher(folded);
        int stop = end.find(start) ? end.start() : value.length();
        String name = trimPunctuation(value.substring(start, Math.max(start, stop)));
        if (!name.equals(name.toUpperCase(Locale.ROOT))) return name;
        var out = new StringBuilder();
        for (String w : name.toLowerCase(new Locale("vi")).split(" "))
            if (!w.isEmpty()) out.append(out.isEmpty() ? "" : " ").append(Character.toUpperCase(w.charAt(0))).append(w.substring(1));
        return out.toString();
    }

    private static String trimPunctuation(String value) {
        // A full stop ends the sentence the value was copied from, except in "Co., Ltd." and the like.
        String trimmed = value.replaceAll("^[\\s,;:.\\-–]+|[\\s,;:\\-–]+$", "").strip();
        return trimmed.matches("(?i).*\\b(ltd|co|corp|inc|jsc)\\.$") ? trimmed : trimmed.replaceAll("[\\s.]+$", "");
    }
}
