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
    private static final Pattern PERSON = Pattern.compile("\\b(?:ong\\s*/\\s*ba|ong|ba)\\s*:?\\s*" + NAME);
    private static final Pattern CAPITAL = Pattern.compile("von dieu le(?: cua cong ty)?(?: la)?\\s*:?\\s*(\\d{1,3}(?:[.,]\\d{3})+|\\d{4,})\\s*(?:dong|vnd)");
    private static final Pattern HEAD_OFFICE = Pattern.compile("dia chi tru so(?: chinh)?\\s*:?\\s*([^\\n]{10,200})");
    /** Words that end a name when the text runs on ("Nguyễn Văn An Chức vụ Giám đốc"). */
    private static final Pattern NAME_END = Pattern.compile(" (?:chuc vu|chuc danh|gioi tinh|sinh ngay|ngay sinh|quoc tich|dan toc|so dinh danh|so cccd|dia chi|dai dien|ma so|theo|tai|la nguoi|giam doc|tong giam doc|pho giam doc|ke toan)( .*)?$");

    private static final Pattern GRANTS_TO = Pattern.compile("uy quyen cho\\s*:?\\s*(?:[a-z ]{0,20}\\bla\\s+)?(?:(?:ong\\s*/\\s*ba|ong|ba)\\s*:?\\s*)?" + NAME);
    private static final Pattern GRANTEE_LABEL = Pattern.compile("(?:nguoi|ben) (?:duoc|nhan) uy quyen[^\\n:]{0,12}:\\s*(?:(?:ong\\s*/\\s*ba|ong|ba)\\s*:?\\s*)?" + NAME);
    private static final Pattern GRANTOR_LABEL = Pattern.compile("(?:nguoi|ben) uy quyen[^\\n:]{0,12}:\\s*(?:(?:ong\\s*/\\s*ba|ong|ba)\\s*:?\\s*)?" + NAME);
    private static final Pattern GRANTOR_SELF = Pattern.compile("\\btoi(?: ten)?(?: la\\b)?\\s*:?\\s*" + NAME + "\\s*[,\\n]");
    private static final Pattern GRANTOR_SENTENCE = Pattern.compile("\\b(?:ong|ba) " + NAME + "(?:,[^.;\\n]{0,60},?)? uy quyen cho");
    /** A decision is signed by the one who grants: the title, then the name on the last line. */
    private static final Pattern SIGNATURE = Pattern.compile("(?:giam doc|chu tich[a-z ]{0,20})\\s*\\n(?:\\([^\\n]*\\)\\s*\\n)?\\s*" + NAME + "\\s*$");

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

    /** The grantor, also where the paper is worded as a sentence or a decision. Only a suggestion for a person to check. */
    public static String likelyGrantor(String text) {
        String name = grantor(text);
        return name != null ? name : first(clean(text), GRANTOR_LABEL, GRANTOR_SENTENCE, GRANTOR_SELF, SIGNATURE);
    }

    /** The grantee, also where the paper is worded as a sentence. Only a suggestion for a person to check. */
    public static String likelyGrantee(String text) {
        String name = grantee(text);
        return name != null ? name : first(clean(text), GRANTEE_LABEL, GRANTS_TO);
    }

    private static String first(String folded, Pattern... patterns) {
        for (Pattern p : patterns) {
            Matcher m = p.matcher(folded);
            while (m.find()) {
                String name = trimName(m.group(1));
                if (name != null && !name.matches(".*\\b(?:cong ty|ngan hang|giam doc|chu tich)\\b.*")) return name;
            }
        }
        return null;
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
