package vn.documentarchive.document;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Finds the usual details of a Vietnamese business document in its text: number ("Số: 12/2026/HĐTD"), issue and
 * expiry dates, tax code and company name. Rules only, no AI: patterns are matched on a diacritic-free copy of the
 * text that keeps every character at the same position, and values are cut from the original text.
 * Every value is a suggestion the user checks; null means nothing convincing was found.
 */
public final class FieldExtractor {
    public record Fields(String documentNumber, LocalDate issuedOn, LocalDate expiresOn, String taxCode, String companyName) {
        public boolean isEmpty() {
            return documentNumber == null && issuedOn == null && expiresOn == null && taxCode == null && companyName == null;
        }
    }

    private record Found(int start, int end, LocalDate date) {}

    /** A date written in the text, where it is (start inclusive, end exclusive) and what it means. */
    public record DateAt(int start, int end, LocalDate date) {}

    /** Every date written in the text ("ngày 01 tháng 02 năm 2026", "01/02/2026"), in reading order. */
    public static List<DateAt> datesIn(String text) {
        if (text == null || text.isBlank()) return List.of();
        return dates(DocumentController.fold(text)).stream().map(d -> new DateAt(d.start(), d.end(), d.date())).toList();
    }

    private static final Pattern NUMBER = Pattern.compile("(?<![\\p{L}\\d])so(?:\\s+hieu)?\\s*[:.]\\s*([\\p{L}\\d][\\w/.\\-]{1,40})");
    private static final Pattern TAX = Pattern.compile("(?:ma\\s+so\\s+thue|ma\\s+so\\s+doanh\\s+nghiep|mst|ma\\s+so\\s+dn)\\s*[:.]?\\s*(\\d[\\d .]{8,20}\\d(?:\\s*-\\s*\\d{3})?)");
    private static final Pattern WORD_DATE = Pattern.compile("ngay\\s+(\\d{1,2})\\s+thang\\s+(\\d{1,2})\\s+nam\\s+(\\d{4})");
    private static final Pattern NUMERIC_DATE = Pattern.compile("(?<!\\d)(\\d{1,2})\\s*[/.\\-]\\s*(\\d{1,2})\\s*[/.\\-]\\s*(\\d{4})(?!\\d)");
    private static final Pattern COMPANY = Pattern.compile("(cong\\s+ty|doanh\\s+nghiep\\s+tu\\s+nhan|hop\\s+tac\\s+xa)\\s+[^\\n,;:()]{3,120}");
    private static final List<String> EXPIRY_WORDS = List.of("het han", "hieu luc den", "co gia tri den", "gia tri den",
            "den ngay", "thoi han den", "han su dung", "hieu luc toi");
    private static final List<String> ISSUE_WORDS = List.of("ngay cap", "cap ngay", "ky ngay", "ban hanh", "lap ngay", "cap lan dau");
    private static final List<String> COMPANY_LABELS = List.of("ten doanh nghiep", "ten cong ty", "ten to chuc", "ten khach hang");
    /** Words after a company name that belong to the next field when line breaks were lost. */
    private static final Pattern COMPANY_END = Pattern.compile("\\s+(ma so|mst|dia chi|tru so|dien thoai|dai dien|so dkkd|giay chung nhan|ten viet tat|ten giao dich)\\b.*");

    private FieldExtractor() {}

    public static Fields extract(String text) {
        if (text == null || text.isBlank()) return new Fields(null, null, null, null, null);
        String folded = DocumentController.fold(text);
        List<Found> dates = dates(folded);
        LocalDate expires = null, issued = null;
        for (Found d : dates) if (expires == null && before(folded, d.start(), EXPIRY_WORDS)) expires = d.date();
        for (Found d : dates) if (issued == null && before(folded, d.start(), ISSUE_WORDS) && !d.date().equals(expires)) issued = d.date();
        // Without a label, the first date in the text is usually the signing date in the header ("Hà Nội, ngày …").
        for (Found d : dates) if (issued == null && !d.date().equals(expires) && !before(folded, d.start(), EXPIRY_WORDS)) issued = d.date();
        if (issued != null && expires != null && expires.isBefore(issued)) expires = null;
        return new Fields(number(text, folded), issued, expires, taxCode(folded), company(text, folded));
    }

    private static String number(String text, String folded) {
        Matcher m = NUMBER.matcher(folded);
        while (m.find()) {
            String value = text.substring(m.start(1), m.end(1)).replaceAll("[.\\-/]+$", "");
            if (value.matches(".*\\d.*") && !value.matches("\\d{1,2}") && value.length() >= 3) return value;
        }
        return null;
    }

    /** Every labelled tax code in the text ("Mã số thuế: …", "mã số doanh nghiệp …"), main part and unit suffix. */
    public static List<String> taxCodes(String text) {
        var out = new ArrayList<String>();
        if (text == null) return out;
        Matcher m = TAX.matcher(DocumentController.fold(text));
        while (m.find()) {
            String raw = m.group(1).replaceAll("[ .]", "");
            String main = raw.replaceAll("-.*", "");
            if (main.length() == 10 && !out.contains(raw)) out.add(raw);
        }
        return out;
    }

    private static String taxCode(String folded) {
        Matcher m = TAX.matcher(folded);
        while (m.find()) {
            String raw = m.group(1).replaceAll("[ .]", "");
            String main = raw.replaceAll("-.*", "");
            if (main.length() != 10) continue;
            return raw.contains("-") ? main + "-" + raw.substring(raw.indexOf('-') + 1) : main;
        }
        return null;
    }

    private static String company(String text, String folded) {
        String labelled = null, first = null;
        Matcher m = COMPANY.matcher(folded);
        while (m.find()) {
            String foldedName = COMPANY_END.matcher(folded.substring(m.start(), m.end())).replaceFirst("");
            String name = text.substring(m.start(), m.start() + foldedName.length()).strip().replaceAll("\\s+", " ");
            name = name.replaceAll("[\\s.]+$", "");
            if (name.length() < 10 || name.length() > 120) continue;
            if (first == null) first = name;
            if (labelled == null && before(folded, m.start(), COMPANY_LABELS)) labelled = name;
        }
        return labelled != null ? labelled : first;
    }

    private static List<Found> dates(String folded) {
        var out = new ArrayList<Found>();
        for (Pattern p : List.of(WORD_DATE, NUMERIC_DATE)) {
            Matcher m = p.matcher(folded);
            while (m.find()) {
                try {
                    var date = LocalDate.of(Integer.parseInt(m.group(3)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(1)));
                    if (date.getYear() >= 1950 && date.getYear() <= 2100) out.add(new Found(m.start(), m.end(), date));
                } catch (DateTimeException ignored) {
                    // 31/02 and the like are not dates.
                }
            }
        }
        out.sort((a, b) -> Integer.compare(a.start(), b.start()));
        return out;
    }

    /** Whether one of the words appears in the 50 characters before a position, on the same sentence. */
    private static boolean before(String folded, int position, List<String> words) {
        String window = folded.substring(Math.max(0, position - 50), position);
        int stop = Math.max(window.lastIndexOf('\n'), window.lastIndexOf(';'));
        if (stop >= 0 && stop < window.length() - 30) window = window.substring(stop + 1);
        for (String word : words) if (window.contains(word)) return true;
        return false;
    }
}
