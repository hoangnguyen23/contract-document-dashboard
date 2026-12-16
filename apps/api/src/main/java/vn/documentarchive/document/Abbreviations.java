package vn.documentarchive.document;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Text;

/**
 * The bank's abbreviations, so a search for "HĐTD" also finds papers that spell out "hợp đồng tín dụng", and the other
 * way round. Admins keep the list; everyone's search uses it. Keys and phrases are folded like the search text.
 */
@RestController
@RequestMapping("/api/v1/abbreviations")
public class Abbreviations {
    public record Abbreviation(String abbreviation, String expansion, String note, Instant createdAt) {}
    record Input(String abbreviation, String expansion, String note) {}
    /** One way a search was widened: the word typed (or phrase) and what else it now finds. */
    public record Used(String typed, String alsoFinds) {}
    /** A search condition for a group of words: SQL with "?" placeholders and its parameters. */
    public record Condition(String sql, List<Object> params) {}
    public record Expanded(List<String> plainWords, List<Condition> conditions, List<Used> used) {}

    private static final Pattern KEY = Pattern.compile("[a-z0-9]{2,20}");

    private final JdbcClient jdbc;
    private final AuditService audit;
    private volatile Map<String, String> cache;

    Abbreviations(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @GetMapping
    List<Abbreviation> list() {
        return jdbc.sql("select abbreviation, expansion, note, created_at from search_abbreviations order by abbreviation")
                .query((rs, n) -> new Abbreviation(rs.getString(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant())).list();
    }

    /** How a query would be widened, to show it beside the results. */
    @GetMapping("/expand")
    List<Used> explain(@RequestParam(required = false) String q) {
        return expand(DocumentController.searchWords(q)).used();
    }

    @PostMapping
    Abbreviation create(Actor actor, @RequestBody Input body) {
        actor.requireAdmin();
        String key = key(body.abbreviation());
        String expansion = Text.required(body.expansion(), "expansion", 200, "Nghĩa đầy đủ");
        if (DocumentController.searchWords(expansion).size() < 1) throw ApiException.badRequest("expansion", "Nghĩa đầy đủ phải có chữ.");
        try {
            jdbc.sql("insert into search_abbreviations (abbreviation, expansion, note) values (?, ?, ?)")
                    .params(key, expansion, Text.optional(body.note(), "note", 300, "Ghi chú")).update();
        } catch (DuplicateKeyException ex) {
            throw ApiException.badRequest("abbreviation", "Từ viết tắt này đã có trong từ điển.");
        }
        cache = null;
        audit.record(actor, "ABBREVIATION_SAVED", "ABBREVIATION", key, key.toUpperCase() + " = " + expansion);
        return find(key);
    }

    @PutMapping("/{key}")
    Abbreviation update(Actor actor, @PathVariable String key, @RequestBody Input body) {
        actor.requireAdmin();
        find(key);
        String expansion = Text.required(body.expansion(), "expansion", 200, "Nghĩa đầy đủ");
        jdbc.sql("update search_abbreviations set expansion = ?, note = ? where abbreviation = ?")
                .params(expansion, Text.optional(body.note(), "note", 300, "Ghi chú"), key).update();
        cache = null;
        audit.record(actor, "ABBREVIATION_SAVED", "ABBREVIATION", key, key.toUpperCase() + " = " + expansion);
        return find(key);
    }

    @DeleteMapping("/{key}")
    Map<String, Object> delete(Actor actor, @PathVariable String key) {
        actor.requireAdmin();
        var found = find(key);
        jdbc.sql("delete from search_abbreviations where abbreviation = ?").param(key).update();
        cache = null;
        audit.record(actor, "ABBREVIATION_DELETED", "ABBREVIATION", key, key.toUpperCase() + " = " + found.expansion());
        return Map.of("deleted", true);
    }

    /**
     * Splits the search words into those matched as before and groups that become "this or its other spelling": a
     * word that is an abbreviation also matches its phrase; consecutive words that spell out a phrase also match its
     * abbreviation as a whole word.
     */
    public Expanded expand(List<String> words) {
        Map<String, String> all = all();
        var plain = new ArrayList<String>();
        var conditions = new ArrayList<Condition>();
        var used = new ArrayList<Used>();
        int i = 0;
        outer:
        while (i < words.size()) {
            // The longest phrase starting here that is the meaning of an abbreviation.
            for (int end = words.size(); end > i + 1; end--) {
                String phrase = String.join(" ", words.subList(i, end));
                for (var e : all.entrySet()) {
                    if (!phraseOf(e.getValue()).equals(phrase)) continue;
                    var params = new ArrayList<Object>();
                    var each = new ArrayList<String>();
                    for (String w : words.subList(i, end)) { each.add("doc.search_text like ?"); params.add(Text.likePattern(w)); }
                    params.add("\\m" + e.getKey() + "\\M");
                    conditions.add(new Condition("((" + String.join(" and ", each) + ") or doc.search_text ~ ?)", params));
                    used.add(new Used(phrase, e.getKey().toUpperCase()));
                    i = end;
                    continue outer;
                }
            }
            String word = words.get(i);
            String expansion = all.get(word);
            if (expansion != null) {
                var params = new ArrayList<Object>();
                params.add(Text.likePattern(word));
                params.add(phraseRegex(expansion));
                conditions.add(new Condition("(doc.search_text like ? or doc.search_text ~ ?)", params));
                used.add(new Used(word.toUpperCase(), expansion));
            } else {
                plain.add(word);
            }
            i++;
        }
        return new Expanded(plain, conditions, used);
    }

    private Map<String, String> all() {
        Map<String, String> current = cache;
        if (current == null) {
            var loaded = new LinkedHashMap<String, String>();
            jdbc.sql("select abbreviation, expansion from search_abbreviations").query((rs, n) -> loaded.put(rs.getString(1), rs.getString(2))).list();
            cache = current = loaded;
        }
        return current;
    }

    private static String phraseOf(String expansion) {
        return String.join(" ", DocumentController.searchWords(expansion));
    }

    /** The phrase's words in order, any spacing or line break between them. */
    static String phraseRegex(String expansion) {
        return "\\m" + String.join("\\s+", DocumentController.searchWords(expansion)) + "\\M";
    }

    private Abbreviation find(String key) {
        return jdbc.sql("select abbreviation, expansion, note, created_at from search_abbreviations where abbreviation = ?").param(key)
                .query((rs, n) -> new Abbreviation(rs.getString(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()))
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy từ viết tắt."));
    }

    private static String key(String raw) {
        String folded = raw == null ? "" : DocumentController.fold(raw.strip()).replaceAll("[^a-z0-9]", "");
        if (!KEY.matcher(folded).matches()) throw ApiException.badRequest("abbreviation", "Từ viết tắt gồm 2–20 chữ cái hoặc chữ số.");
        return folded;
    }
}
