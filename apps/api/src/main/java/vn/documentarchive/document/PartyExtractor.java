package vn.documentarchive.document;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads who acts for a company in its papers: the legal representative and charter capital on a business
 * registration certificate, the grantor and grantee of a power of attorney, the names written in a contract, the
 * head-office address. Rules only, matched on the diacritic-free copy of the text; names are returned folded
 * (lower case, no diacritics, single spaces) so they can be compared across documents.
 */
public final class PartyExtractor {
    private static final String NAME = "((?:[a-z]+ ){1,5}[a-z]+)";
    private static final Pattern REP_SECTION = Pattern.compile("nguoi dai dien theo phap luat");
    private static final Pattern FULL_NAME = Pattern.compile("ho (?:va )?ten\\s*:?\\s*" + NAME);
    private static final Pattern PERSON = Pattern.compile("(?:ong\\s*/\\s*ba|ong|ba)\\s*:?\\s*" + NAME);
    private static final Pattern CAPITAL = Pattern.compile("von dieu le(?: cua cong ty)?(?: la)?\\s*:?\\s*(\\d{1,3}(?:[.,]\\d{3})+|\\d{4,})\\s*(?:dong|vnd)");
    private static final Pattern HEAD_OFFICE = Pattern.compile("dia chi tru so(?: chinh)?\\s*:?\\s*([^\\n]{10,200})");
    /** Words that end a name when the text runs on ("Nguyễn Văn An Chức vụ Giám đốc"). */
    private static final Pattern NAME_END = Pattern.compile(" (?:chuc vu|chuc danh|gioi tinh|sinh ngay|ngay sinh|quoc tich|dan toc|so dinh danh|so cccd|dia chi|dai dien|ma so|theo|tai|la nguoi|giam doc|tong giam doc|pho giam doc|ke toan)( .*)?$");

    private PartyExtractor() {}

    /** The legal representative on a business registration certificate or charter. */
    public static String legalRepresentative(String text) {
        String folded = clean(text);
        Matcher section = REP_SECTION.matcher(folded);
        while (section.find()) {
            String after = folded.substring(section.end(), Math.min(folded.length(), section.end() + 160));
            Matcher name = FULL_NAME.matcher(after);
            if (name.find()) return trimName(name.group(1));
        }
        return null;
    }

    public static Long charterCapital(String text) {
        Matcher m = CAPITAL.matcher(clean(text));
        if (!m.find()) return null;
        try {
            return Long.parseLong(m.group(1).replaceAll("[.,]", ""));
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    /** Grantor ("Bên ủy quyền") of a power of attorney. */
    public static String grantor(String text) {
        return personAfter(clean(text), "ben uy quyen");
    }

    /** Grantee ("Bên được ủy quyền") of a power of attorney. */
    public static String grantee(String text) {
        return personAfter(clean(text), "ben duoc uy quyen");
    }

    public static String headOffice(String text) {
        Matcher m = HEAD_OFFICE.matcher(clean(text));
        return m.find() ? m.group(1).replaceAll("(dien thoai|email|fax).*$", "").strip() : null;
    }

    /** Whether a folded name appears in the text, ignoring case and diacritics. */
    public static boolean mentions(String text, String foldedName) {
        return foldedName != null && clean(text).contains(foldedName);
    }

    /** A name folded the same way as the extracted ones, e.g. the signer name of a certificate. */
    public static String foldName(String name) {
        if (name == null) return null;
        String folded = clean(name).replaceAll("^(ong\\s*/\\s*ba|ong|ba)\\s+", "").strip();
        return folded.isEmpty() ? null : folded;
    }

    private static String personAfter(String folded, String heading) {
        int found = folded.indexOf(heading);
        if (found < 0) return null;
        int at = found + heading.length();
        String after = folded.substring(at, Math.min(folded.length(), at + 160));
        Matcher m = PERSON.matcher(after);
        return m.find() ? trimName(m.group(1)) : null;
    }

    private static String trimName(String raw) {
        String name = NAME_END.matcher(raw.strip()).replaceFirst("").strip();
        return name.split(" ").length >= 2 ? name : null;
    }

    private static String clean(String text) {
        if (text == null) return "";
        return DocumentController.fold(text).replaceAll("[\\t\\x0B\\f\\r ]+", " ").replaceAll("[–—]", "-").replaceAll("\\*", "");
    }
}
