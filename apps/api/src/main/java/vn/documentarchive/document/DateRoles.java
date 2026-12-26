package vn.documentarchive.document;

import java.time.LocalDate;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Tells what a date in a document is for from the words around it: the day the paper was issued, the day it ends,
 * or neither (a birthday, the date of a law or of another contract, an instalment). Each date gets a score per role;
 * the best one is the rules' answer, and the scores settle it when the rules and the AI name different dates.
 */
public final class DateRoles {
    /** From this score on, the words next to the date really say its role; below it is only the best guess. */
    public static final int LABELLED = 35;

    private static final Pattern BIRTH = Pattern.compile("(?:sinh|date of birth)\\W*$");
    private static final Pattern CHANGE = Pattern.compile("thay doi lan thu\\W{0,4}\\w{1,4}\\W{0,4}$");
    private static final Pattern FIRST = Pattern.compile("dang ky lan dau\\W*$");
    private static final Pattern GRANTED = Pattern.compile("(?:\\bcap(?: lan dau)?|date of issue)\\W*$");
    private static final Pattern CARD = Pattern.compile("can cuoc|cccd|cmnd|dinh danh|giay to phap ly|ho chieu");
    private static final Pattern SIGNED = Pattern.compile("(?:hom nay|ngay (?:hop dong|phat hanh|ky|lap|ban hanh|van ban))\\W*$");
    private static final Pattern MADE = Pattern.compile("\\b(?:lap|ky|ky ket|ban hanh|phat hanh)(?: tai [^.;:]{0,40})?(?: vao)?\\W*$");
    private static final Pattern PLACE = Pattern.compile("[\\p{L} .]{2,45},\\s*");
    private static final Pattern OWN_NUMBER = Pattern.compile("so(?: hieu)?\\s*[:.]?\\s*\\S+\\W*");
    /** The title and the number on one line at the top: "HỢP ĐỒNG TÍN DỤNG Số: 21/2026/HĐTD ngày 01/02/2026". */
    private static final Pattern TITLE_NUMBER = Pattern.compile("(?:hop dong|giay uy quyen|bien ban|quyet dinh|to trinh|thu bao lanh)\\b[^.;:,]{0,60}\\bso\\s*[:.]?\\s*\\S+\\W*");
    private static final Pattern OTHER_PAPER = Pattern.compile("(?:can cu|theo|kem theo)\\b[^;]*$|\\bso\\s*:?\\s*\\S+\\W*$");

    private static final Pattern NOT_END = Pattern.compile("(?:truoc|cham nhat|tinh den|so lieu den|tu)(?: het)?\\W*$");
    private static final Pattern END = Pattern.compile("het han|het hieu luc|dao han|han su dung|den han[^.;]{0,20}\\W*$|date of expiry|han tra no cuoi"
            + "|(?:hieu luc|gia tri|thoi han)\\b[^.;]{0,60}\\b(?:den|toi)\\b");
    private static final Pattern RANGE = Pattern.compile("^\\W*(?:den|toi)\\b.{0,24}$");
    private static final Pattern PERIOD = Pattern.compile("thoi han|hieu luc|gia tri|ky han|nhiem ky");
    private static final Pattern FINISH = Pattern.compile("ket thuc(?: vao)?\\W*$");
    private static final Pattern UNTIL = Pattern.compile("\\bden(?: het)?\\W*$");

    private DateRoles() {}

    /** The issue date the rules choose, or null when the text has no date that could be one. */
    static LocalDate issued(String text, String typeCode) {
        LocalDate best = null;
        int top = 0;
        for (LocalDate d : dates(text)) {
            int score = issueScore(text, d, typeCode);
            // Of several registered changes the latest one dates the certificate.
            if (score > top || score == top && score == 95 && d.isAfter(best)) {
                best = d;
                top = score;
            }
        }
        return best;
    }

    /** The expiry date the rules choose: the best labelled one after the issue date, or null. */
    static LocalDate expires(String text, LocalDate issued) {
        LocalDate best = null;
        int top = 0;
        for (LocalDate d : dates(text)) {
            if (issued != null && !d.isAfter(issued)) continue;
            int score = expiryScore(text, d);
            if (score > top) {
                best = d;
                top = score;
            }
        }
        return best;
    }

    /** How clearly the text says this is the day the document was issued or signed: 0 (not at all) to 95. */
    public static int issueScore(String text, LocalDate date, String typeCode) {
        return best(text, date, (folded, at, previousEnd) -> {
            if (expiry(folded, at, previousEnd) >= 50) return 0;
            String before = before(folded, at, previousEnd);
            if (BIRTH.matcher(before).find()) return 0;
            boolean card = "GIAY_TO_NDD".equals(typeCode);
            if (card && before.matches(".*ngay, thang, nam\\W*")) return 50;
            if (CHANGE.matcher(before).find()) return 95;
            if (FIRST.matcher(before).find()) return 38;
            if (GRANTED.matcher(before).find())
                return card ? 90 : CARD.matcher(folded.substring(Math.max(0, at - 140), at)).find() ? 5 : 40;
            if (SIGNED.matcher(before).find()) return 85;
            String line = withoutDay(folded.substring(folded.lastIndexOf('\n', Math.max(0, at - 1)) + 1, at)).strip();
            if (PLACE.matcher(line).matches() && !line.startsWith("can cu") && !line.startsWith("theo")) return 80;
            if (OWN_NUMBER.matcher(line).matches()) return 85;
            if (at < 300 && TITLE_NUMBER.matcher(line).matches()) return 45;
            if (OTHER_PAPER.matcher(before).find()) return 5;
            if (MADE.matcher(before).find()) return 65;
            if (line.isEmpty()) return 50;
            return before.endsWith(" tu") || before.endsWith(" den") ? 15 : 20;
        });
    }

    /** How clearly the text says this is the day the document stops being valid: 0 (not at all) to 90. */
    public static int expiryScore(String text, LocalDate date) {
        return best(text, date, DateRoles::expiry);
    }

    private static int expiry(String folded, int at, int previousEnd) {
        String before = before(folded, at, previousEnd);
        if (NOT_END.matcher(before).find()) return 0;
        if (END.matcher(before).find()) return 90;
        // "từ ngày 01/02/2026 đến hết ngày 31/01/2029": the second date of a period.
        String between = previousEnd < 0 ? "" : withoutDay(squeeze(folded.substring(previousEnd, at)));
        if (previousEnd >= 0 && RANGE.matcher(between).find()) {
            String lead = squeeze(folded.substring(Math.max(0, previousEnd - 110), previousEnd));
            return PERIOD.matcher(lead).find() ? 85 : 55;
        }
        if (FINISH.matcher(before).find()) return 65;
        return UNTIL.matcher(before).find() ? 50 : 0;
    }

    private interface Score {
        /** at: where the date starts; previousEnd: where the date before it ends, or -1. */
        int of(String folded, int at, int previousEnd);
    }

    /** The best score of the places where this date is written. */
    private static int best(String text, LocalDate date, Score score) {
        String folded = DocumentController.fold(text);
        int best = 0, previousEnd = -1;
        for (var d : FieldExtractor.datesIn(text)) {
            if (d.date().equals(date)) best = Math.max(best, score.of(folded, d.start(), previousEnd));
            previousEnd = d.end();
        }
        return best;
    }

    private static List<LocalDate> dates(String text) {
        return FieldExtractor.datesIn(text).stream().map(FieldExtractor.DateAt::date).distinct().toList();
    }

    /** Up to 80 characters before the date, not past the end of the sentence or the date before it, on one line. */
    private static String before(String folded, int at, int previousEnd) {
        String window = squeeze(folded.substring(Math.max(Math.max(0, at - 80), previousEnd), at));
        Matcher stop = Pattern.compile("[;]|\\. (?=\\p{L})").matcher(window);
        int cut = 0;
        while (stop.find()) cut = stop.end();
        return withoutDay(window.substring(cut));
    }

    /** Drops the word "ngày" that leads to the date itself. */
    private static String withoutDay(String before) {
        return before.replaceAll("\\s*\\bngay\\W*$", "");
    }

    private static String squeeze(String text) {
        return text.replaceAll("\\s+", " ");
    }
}
