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

    /** "Số: 12/2026/HĐTD", "Số hiệu: …", "Mã hợp đồng: …", "Số tham chiếu: …". */
    private static final Pattern NUMBER = Pattern.compile("(?<![\\p{L}\\d])(?:so(?:\\s+(?:hieu|tham chieu|van ban|hop dong|quyet dinh|chung thu))?|ma\\s+(?:hop dong|van ban|tham chieu))\\s*[:.]\\s*([\\p{L}\\d][\\w/.\\-]{1,40})");
    /** "Số 07/HĐTK/VT-AP" without a colon, only at the start of a line: elsewhere it is a law or another paper. */
    private static final Pattern BARE_NUMBER = Pattern.compile("(?m)^\\s*so\\s+(?=[\\w/.\\-]*\\d)(?=[\\w.]*[/\\-])([\\p{L}\\d][\\w/.\\-]{2,40})");
    /** What stands before "số" when the number is not the document's own: a form code, an account, a phone. */
    private static final Pattern OTHER_NUMBER = Pattern.compile("\\b(?:mau(?: bieu)?|bieu|(?<!uy )quyen|to|thua|trang) *\\z");
    private static final Pattern TAX = Pattern.compile("(?:ma\\s+so\\s+thue|ma\\s+so\\s+doanh\\s+nghiep|mst|ma\\s+so\\s+dn|ma\\s+so\\s+chi\\s+nhanh)\\s*[:.]?\\s*(\\d[\\d .]{8,20}\\d(?:\\s*-\\s*\\d{3})?)");
    private static final Pattern WORD_DATE = Pattern.compile("ngay\\s+(\\d{1,2})\\s+thang\\s+(\\d{1,2})\\s+nam\\s+(\\d{4})");
    private static final Pattern NUMERIC_DATE = Pattern.compile("(?<!\\d)(\\d{1,2})\\s*[/.\\-]\\s*(\\d{1,2})\\s*[/.\\-]\\s*(\\d{4})(?!\\d)");
    private static final Pattern COMPANY = Pattern.compile("(cong\\s+ty|doanh\\s+nghiep\\s+tu\\s+nhan|hop\\s+tac\\s+xa)\\s+[^\\n,;:()]{3,120}");
    private static final List<String> COMPANY_LABELS = List.of("ten doanh nghiep", "ten cong ty", "ten to chuc", "ten khach hang");
    /** Words after a company name that belong to the next field when line breaks were lost. */
    private static final Pattern COMPANY_END = Pattern.compile("\\s+(ma so|mst|dia chi|tru so|dien thoai|dai dien|so dkkd|giay chung nhan|ten viet tat|ten giao dich)\\b.*");

    private FieldExtractor() {}

    public static Fields extract(String text) {
        return extract(text, null);
    }

    /** The same, knowing what kind of paper it is: an issue date reads differently on an identity card. */
    public static Fields extract(String text, String typeCode) {
        if (text == null || text.isBlank()) return new Fields(null, null, null, null, null);
        String folded = DocumentController.fold(text);
        LocalDate issued = DateRoles.issued(text, typeCode), expires = DateRoles.expires(text, issued);
        return new Fields(number(text, folded), issued, expires, taxCode(folded), company(text, folded));
    }

    private static String number(String text, String folded) {
        Matcher m = NUMBER.matcher(folded);
        while (m.find()) {
            if (isOtherNumber(folded, m.start())) continue;
            String value = text.substring(m.start(1), m.end(1)).replaceAll("[.\\-/]+$", "");
            if (value.matches(".*\\d.*") && !value.matches("\\d{1,2}") && value.length() >= 3) return value;
        }
        Matcher bare = BARE_NUMBER.matcher(folded);
        return bare.find() ? text.substring(bare.start(1), bare.end(1)).replaceAll("[.\\-/]+$", "") : null;
    }

    /** Whether the "số" at this place belongs to something else than the document ("Mẫu biểu số: …"). */
    public static boolean isOtherNumber(String folded, int start) {
        return OTHER_NUMBER.matcher(folded.substring(Math.max(0, start - 16), start)).find();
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
