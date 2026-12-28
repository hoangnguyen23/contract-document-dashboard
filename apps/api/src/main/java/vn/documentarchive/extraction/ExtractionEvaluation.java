package vn.documentarchive.extraction;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.extraction.FieldCatalog.Field;

/**
 * Measures how often the AI and the old rules find the right value, on the documents already in the archive. The
 * right value is what people saved: the document's number and dates, and the details they confirmed. Runs in the
 * background (the free plan of the AI service allows few requests a minute) and saves its progress after every document.
 */
@Service
public class ExtractionEvaluation {
    private static final Logger LOG = LoggerFactory.getLogger(ExtractionEvaluation.class);
    /** Fields the old rules can read at all; for the others only the AI is measured. */
    static final Set<String> RULE_FIELDS = Set.of("documentNumber", "issuedOn", "expiresOn", "taxCode", "companyName",
            "representative", "charterCapital", "address", "grantor", "grantee");

    /**
     * One field of one document: the saved value, what the rules, the AI alone and the two combined found, and whether
     * that was right. combined is what the screens suggest; it is null in runs from before the two were combined.
     */
    public record FieldResult(String key, String label, String truth, String rule, String ai, Boolean ruleOk, Boolean aiOk,
                              Integer aiConfidence, String aiRejected, String aiRejectedReason,
                              String combined, Boolean combinedOk) {}
    public record DocumentResult(UUID id, String title, String typeCode, String typeName, String dossierCode, long millis,
                                 boolean aiAvailable, String aiMessage, List<FieldResult> fields) {}
    /** correct + wrong + missed = documents with a saved value; extra = a value found where none was saved. */
    public record Score(int correct, int wrong, int missed, int extra) {
        Score add(String truth, String found, Boolean ok) {
            if (truth == null) return found == null ? this : new Score(correct, wrong, missed, extra + 1);
            if (found == null) return new Score(correct, wrong, missed + 1, extra);
            return Boolean.TRUE.equals(ok) ? new Score(correct + 1, wrong, missed, extra) : new Score(correct, wrong + 1, missed, extra);
        }
    }
    /** blockedWrong: made-up or wrong values the text check removed; blockedRight: right values it removed too. */
    public record FieldSummary(String key, String label, int withTruth, boolean hasRule, Score rule, Score ai, Score combined,
                               int blockedWrong, int blockedRight) {}
    public record Evaluation(UUID id, String model, String status, int total, int done, Instant startedAt, Instant finishedAt,
                             String startedByName, String message, List<FieldSummary> fields, Score rule, Score ai, Score combined,
                             Score ruleOnRuleFields, Score aiOnRuleFields, long averageMillis, int blockedWrong, int blockedRight,
                             List<DocumentResult> documents) {}
    public record Latest(Evaluation evaluation) {}

    private record Doc(UUID id, String title, String typeCode, String typeName, String dossierCode, String number,
                       LocalDate issuedOn, LocalDate expiresOn, String details, String text) {}

    private final JdbcClient jdbc;
    private final AiExtractor extractor;
    private final AuditService audit;
    private final JsonMapper json;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
        var t = new Thread(r, "ai-evaluation");
        t.setDaemon(true);
        return t;
    });

    ExtractionEvaluation(JdbcClient jdbc, AiExtractor extractor, AuditService audit, JsonMapper json) {
        this.jdbc = jdbc;
        this.extractor = extractor;
        this.audit = audit;
        this.json = json;
    }

    /** A run cut short by a restart never finishes; say so instead of showing it as running forever. */
    @EventListener(ApplicationReadyEvent.class)
    void closeInterrupted() {
        jdbc.sql("""
                update extraction_evaluations set status = 'FAILED', finished_at = now(),
                  message = 'Máy chủ khởi động lại khi đang đánh giá.' where status = 'RUNNING'""").update();
    }

    public synchronized Evaluation start(Actor actor) {
        actor.requireAdmin();
        if (jdbc.sql("select count(*) from extraction_evaluations where status = 'RUNNING'").query(Long.class).single() > 0)
            throw ApiException.conflict("EVALUATION_RUNNING", "Đang có một lượt đánh giá chạy; hãy đợi nó xong hoặc dừng nó.");
        var status = extractor.status();
        if (!status.available()) throw ApiException.conflict("AI_UNAVAILABLE", status.message());
        List<Doc> docs = documents();
        if (docs.isEmpty()) throw ApiException.conflict("NOTHING_TO_EVALUATE", "Chưa có tài liệu nào có chữ để đánh giá.");
        UUID id = jdbc.sql("insert into extraction_evaluations (model, total, started_by) values (?, ?, ?) returning id")
                .params(status.model(), docs.size(), actor.id()).query(UUID.class).single();
        audit.record(actor, "AI_EVALUATION_STARTED", "EXTRACTION_EVALUATION", id, docs.size() + " tài liệu, mô hình " + status.model());
        worker.submit(() -> run(id, docs));
        return get(id);
    }

    public void cancel(Actor actor, UUID id) {
        actor.requireAdmin();
        jdbc.sql("update extraction_evaluations set status = 'CANCELLED', finished_at = now(), message = 'Đã dừng theo yêu cầu.'"
                + " where id = ? and status = 'RUNNING'").param(id).update();
    }

    public Latest latest(Actor actor) {
        actor.requireAdmin();
        return new Latest(jdbc.sql("select id from extraction_evaluations order by started_at desc limit 1").query(UUID.class)
                .optional().map(this::get).orElse(null));
    }

    private void run(UUID id, List<Doc> docs) {
        var results = new ArrayList<DocumentResult>();
        try {
            for (Doc doc : docs) {
                String status = jdbc.sql("select status from extraction_evaluations where id = ?").param(id).query(String.class).single();
                if (!status.equals("RUNNING")) return;
                results.add(evaluate(doc));
                jdbc.sql("update extraction_evaluations set done = ?, documents = ?::jsonb where id = ? and status = 'RUNNING'")
                        .params(results.size(), json.writeValueAsString(results), id).update();
            }
            jdbc.sql("update extraction_evaluations set status = 'DONE', finished_at = now() where id = ? and status = 'RUNNING'")
                    .param(id).update();
        } catch (RuntimeException ex) {
            LOG.warn("AI evaluation {} failed", id, ex);
            jdbc.sql("update extraction_evaluations set status = 'FAILED', finished_at = now(), message = ? where id = ?")
                    .params(("Lỗi: " + ex.getMessage()).substring(0, Math.min(400, ("Lỗi: " + ex.getMessage()).length())), id).update();
        }
    }

    DocumentResult evaluate(Doc doc) {
        Map<String, String> rules = AiExtractor.rules(doc.text(), doc.typeCode());
        var ai = extractor.extract(doc.text(), doc.typeCode(), doc.typeName());
        var suggested = new HashMap<String, AiExtractor.Suggestion>();
        ai.fields().forEach(s -> suggested.put(s.key(), s));
        var rejected = new HashMap<String, AiExtractor.Rejected>();
        ai.rejected().forEach(r -> rejected.put(r.key(), r));
        Map<String, String> details = readDetails(doc.details());
        var truths = new LinkedHashMap<String, String>();
        truths.put("documentNumber", Values.normalize(FieldCatalog.Kind.CODE, doc.number()));
        truths.put("issuedOn", doc.issuedOn() == null ? null : doc.issuedOn().toString());
        truths.put("expiresOn", doc.expiresOn() == null ? null : doc.expiresOn().toString());
        var fields = new ArrayList<FieldResult>();
        for (Field field : FieldCatalog.all(doc.typeCode())) {
            boolean common = FieldCatalog.isCommon(field.key());
            // Details count only on documents where someone recorded them; their absence there means "not recorded".
            if (!common && (details.isEmpty() || !details.containsKey(field.key()))) continue;
            String truth = common ? truths.get(field.key()) : details.get(field.key());
            String rule = RULE_FIELDS.contains(field.key()) ? rules.get(field.key()) : null;
            var s = suggested.get(field.key());
            var r = rejected.get(field.key());
            String aiValue = s == null ? null : s.ai(), combined = s == null ? null : s.value();
            fields.add(new FieldResult(field.key(), field.label(), truth, rule, aiValue,
                    RULE_FIELDS.contains(field.key()) && truth != null && rule != null ? Values.same(field.kind(), rule, truth) : null,
                    truth != null && aiValue != null ? Values.same(field.kind(), aiValue, truth) : null,
                    s == null ? null : s.confidence(), r == null ? null : r.value(), r == null ? null : r.reason(),
                    combined, truth != null && combined != null ? Values.same(field.kind(), combined, truth) : null));
        }
        return new DocumentResult(doc.id(), doc.title(), doc.typeCode(), doc.typeName(), doc.dossierCode(), ai.millis(),
                ai.available(), ai.message(), fields);
    }

    private Evaluation get(UUID id) {
        return jdbc.sql("""
                select e.id, e.model, e.status, e.total, e.done, e.started_at, e.finished_at, u.display_name, e.message, e.documents::text
                from extraction_evaluations e left join users u on u.id = e.started_by where e.id = ?""")
                .param(id)
                .query((rs, n) -> summarize(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getInt(5),
                        rs.getTimestamp(6).toInstant(), rs.getTimestamp(7) == null ? null : rs.getTimestamp(7).toInstant(),
                        rs.getString(8), rs.getString(9),
                        json.readValue(rs.getString(10), new TypeReference<List<DocumentResult>>() {})))
                .single();
    }

    private Evaluation summarize(UUID id, String model, String status, int total, int done, Instant started, Instant finished,
                                 String by, String message, List<DocumentResult> docs) {
        var byKey = new LinkedHashMap<String, FieldSummary>();
        Score rule = new Score(0, 0, 0, 0), ai = rule, combined = rule, ruleOnRules = rule, aiOnRules = rule;
        int blockedWrong = 0, blockedRight = 0;
        long millis = 0;
        int measured = 0;
        for (var doc : docs) {
            if (doc.aiAvailable()) {
                millis += doc.millis();
                measured++;
            }
            for (var f : doc.fields()) {
                var kind = kindOf(doc.typeCode(), f.key());
                boolean hasRule = RULE_FIELDS.contains(f.key());
                boolean wrongBlocked = f.aiRejected() != null && (f.truth() == null || !sameRaw(kind, f.aiRejected(), f.truth()));
                boolean rightBlocked = f.aiRejected() != null && !wrongBlocked;
                var old = byKey.getOrDefault(f.key(), new FieldSummary(f.key(), f.label(), 0, hasRule, new Score(0, 0, 0, 0),
                        new Score(0, 0, 0, 0), new Score(0, 0, 0, 0), 0, 0));
                byKey.put(f.key(), new FieldSummary(f.key(), f.label(), old.withTruth() + (f.truth() == null ? 0 : 1), hasRule,
                        hasRule ? old.rule().add(f.truth(), f.rule(), f.ruleOk()) : old.rule(), old.ai().add(f.truth(), f.ai(), f.aiOk()),
                        old.combined().add(f.truth(), f.combined(), f.combinedOk()),
                        old.blockedWrong() + (wrongBlocked ? 1 : 0), old.blockedRight() + (rightBlocked ? 1 : 0)));
                if (hasRule) {
                    rule = rule.add(f.truth(), f.rule(), f.ruleOk());
                    ruleOnRules = ruleOnRules.add(f.truth(), f.rule(), f.ruleOk());
                    aiOnRules = aiOnRules.add(f.truth(), f.ai(), f.aiOk());
                } else {
                    // A field the rules cannot read at all is a miss for them whenever a value was saved.
                    rule = rule.add(f.truth(), null, null);
                }
                ai = ai.add(f.truth(), f.ai(), f.aiOk());
                combined = combined.add(f.truth(), f.combined(), f.combinedOk());
                if (wrongBlocked) blockedWrong++;
                if (rightBlocked) blockedRight++;
            }
        }
        return new Evaluation(id, model, status, total, done, started, finished, by, message, List.copyOf(byKey.values()), rule, ai, hasCombined(docs) ? combined : null,
                ruleOnRules, aiOnRules, measured == 0 ? 0 : millis / measured, blockedWrong, blockedRight, docs);
    }

    /** False for a run stored before the AI and the rules were combined: its documents have no such value at all. */
    private static boolean hasCombined(List<DocumentResult> docs) {
        return docs.isEmpty() || docs.stream().flatMap(d -> d.fields().stream()).anyMatch(f -> f.combined() != null);
    }

    private static FieldCatalog.Kind kindOf(String typeCode, String key) {
        return FieldCatalog.all(typeCode).stream().filter(f -> f.key().equals(key)).map(Field::kind).findFirst().orElse(FieldCatalog.Kind.TEXT);
    }

    /** Strict here: a dropped name that misses a word ("Thới Đông" for "Thới An Đông") was rightly dropped. */
    private static boolean sameRaw(FieldCatalog.Kind kind, String raw, String truth) {
        String value = Values.normalize(kind, raw);
        if (value == null) return false;
        if (kind == FieldCatalog.Kind.TEXT || kind == FieldCatalog.Kind.PERSON) return Values.words(value).equals(Values.words(truth));
        return Values.same(kind, value, truth);
    }

    private List<Doc> documents() {
        return jdbc.sql("""
                select doc.id, doc.title, doc.type_code, t.name, d.code, doc.document_number, doc.issued_on, doc.expires_on,
                  doc.details::text, v.content_text
                from documents doc join dossiers d on d.id = doc.dossier_id join document_types t on t.code = doc.type_code
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                where doc.deleted_at is null and length(coalesce(v.content_text, '')) > 50
                order by doc.created_at""")
                .query((rs, n) -> new Doc(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getString(6), rs.getObject(7, LocalDate.class), rs.getObject(8, LocalDate.class), rs.getString(9), rs.getString(10)))
                .list();
    }

    private Map<String, String> readDetails(String stored) {
        var out = new HashMap<String, String>();
        if (stored != null) json.readTree(stored).properties().forEach(e -> out.put(e.getKey(), e.getValue().asString()));
        return out;
    }
}
