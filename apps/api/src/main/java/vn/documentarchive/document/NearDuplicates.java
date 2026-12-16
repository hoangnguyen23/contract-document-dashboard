package vn.documentarchive.document;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Recognises a paper that is already in the customer's dossiers although the file differs (scanned again, photographed
 * instead of scanned): the words read from it mostly match, and so do its numbers (dates, amounts, document numbers),
 * which is what tells two papers made from the same template apart. Without text, the first-page fingerprints are
 * compared instead. The upload form then offers to add the file as a new version of that document.
 */
@Component
public class NearDuplicates {
    /** score: 0–100; basis: TEXT (words and numbers) or IMAGE (first-page fingerprint). */
    public record Match(UUID documentId, String title, UUID dossierId, String dossierCode, int currentVersion, int score, String basis,
                        boolean sameDossier, boolean dossierEditable) {}

    private static final int MIN_SCORE = 72;
    private static final int MAX_IMAGE_DISTANCE = 5;

    private final JdbcClient jdbc;

    NearDuplicates(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<Match> find(UUID customerId, UUID dossierId, String sha256, String text, Long pageHash) {
        boolean hasText = text != null && text.replaceAll("\\s+", "").length() >= 120;
        boolean someText = text != null && text.replaceAll("\\s+", "").length() >= 20;
        if (!hasText && pageHash == null) return List.of();
        record Candidate(UUID id, String title, UUID dossier, String code, int version, String status, String text, Long hash) {}
        var candidates = jdbc.sql("""
                select doc.id, doc.title, d.id, d.code, doc.current_version, d.status, left(v.content_text, 60000), v.page_hash
                from documents doc join dossiers d on d.id = doc.dossier_id
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                where d.customer_id = ? and doc.deleted_at is null and d.status <> 'DISPOSED' and v.sha256 <> ?
                order by doc.updated_at desc limit 300""")
                .params(customerId, sha256)
                .query((rs, n) -> new Candidate(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
                        rs.getInt(5), rs.getString(6), rs.getString(7), (Long) rs.getObject(8)))
                .list();
        var words = hasText ? shingles(text) : Set.<String>of();
        var numbers = hasText ? numbers(text) : Set.<String>of();
        var matches = new ArrayList<Match>();
        for (Candidate c : candidates) {
            int score = 0;
            String basis = null;
            if (hasText && c.text() != null && c.text().replaceAll("\\s+", "").length() >= 120) {
                score = textScore(words, numbers, c.text());
                basis = "TEXT";
            } else if (!hasText && pageHash != null && c.hash() != null) {
                int distance = Long.bitCount(pageHash ^ c.hash());
                // A mostly white page with a line or two looks alike to the fingerprint whatever the lines say: when both
                // files have a few words, the words must match as well.
                boolean otherSomeText = c.text() != null && c.text().replaceAll("\\s+", "").length() >= 20;
                boolean wordsDiffer = someText && otherSomeText && textScore(shingles(text), numbers(text), c.text()) < MIN_SCORE;
                if (distance <= MAX_IMAGE_DISTANCE && !wordsDiffer) { score = 100 - distance * 4; basis = "IMAGE"; }
            }
            if (score >= MIN_SCORE)
                matches.add(new Match(c.id(), c.title(), c.dossier(), c.code(), c.version(), score, basis, c.dossier().equals(dossierId),
                        "IN_PROGRESS".equals(c.status())));
        }
        matches.sort(Comparator.comparingInt(Match::score).reversed());
        return matches.size() > 3 ? matches.subList(0, 3) : matches;
    }

    /**
     * How much of the shorter text's word pairs appear in the other (a first page read before upload against a whole
     * document), capped by how much of its numbers do, when both have a few: template wording alone is not enough.
     */
    static int textScore(Set<String> words, Set<String> numbers, String other) {
        var otherWords = shingles(other);
        double wordShare = containment(words, otherWords);
        var otherNumbers = numbers(other);
        double share = wordShare;
        if (numbers.size() >= 3 && otherNumbers.size() >= 3) share = Math.min(wordShare, containment(numbers, otherNumbers));
        return (int) Math.round(share * 100);
    }

    private static double containment(Set<String> a, Set<String> b) {
        if (a.isEmpty() || b.isEmpty()) return 0;
        Set<String> small = a.size() <= b.size() ? a : b, large = small == a ? b : a;
        int common = 0;
        for (String s : small) if (large.contains(s)) common++;
        return (double) common / small.size();
    }

    /** Consecutive word pairs of the folded text; OCR slips change a few pairs, not the whole set. */
    static Set<String> shingles(String text) {
        String[] words = DocumentController.fold(text).split("[^\\p{L}\\p{N}]+");
        var out = new HashSet<String>();
        String before = null;
        for (String w : words) {
            if (w.isEmpty()) continue;
            if (before != null) out.add(before + " " + w);
            before = w;
        }
        return out;
    }

    /** Numbers of three digits or more (dates, amounts, document and ID numbers), punctuation removed. */
    static Set<String> numbers(String text) {
        var out = new HashSet<String>();
        var m = java.util.regex.Pattern.compile("\\d[\\d.,/-]{2,}\\d").matcher(text);
        while (m.find()) {
            String digits = m.group().replaceAll("\\D", "");
            if (digits.length() >= 3) out.add(digits);
        }
        return out;
    }
}
