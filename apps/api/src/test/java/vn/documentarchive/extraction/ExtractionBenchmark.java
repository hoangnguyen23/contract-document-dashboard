package vn.documentarchive.extraction;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Measures the rules and the AI on the documents in src/test/resources/extraction-benchmark, scored like the accuracy
 * page. Not part of the test suite (its name does not end in Test) because it asks the real model, with a key:
 *   CG_AI_KEY=... BENCH_SETS=demo,tuning,unseen,unseen2 BENCH_OUT=target/bench ./mvnw test -Dtest=ExtractionBenchmark
 * demo: the 43 demo documents; tuning: documents that may be looked at while improving the code; unseen: measured once,
 * then used to guide the second round, so now a tuning set too; unseen2: only measured, once, at commit f833225.
 * Once the errors of a set have guided a change it no longer shows how the code
 * does on new documents. The model's answers are kept in BENCH_OUT, so scoring again does not ask it again.
 */
class ExtractionBenchmark {
    record Doc(String id, String source, String title, String typeCode, String typeName, String text, Map<String, String> truth) {}
    record Row(String set, String id, String source, String typeCode, String key, String truth, String rule, String ai, String combined, Integer confidence,
               String rejected, boolean ruleOk, boolean aiOk, boolean combinedOk, long millis) {}

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Test
    void measure() throws IOException {
        Path out = Path.of(System.getenv().getOrDefault("BENCH_OUT", "target/bench"));
        Files.createDirectories(out.resolve("answers"));
        var extractor = new AiExtractor(new Remembering(out.resolve("answers")), 6000);
        for (String set : System.getenv().getOrDefault("BENCH_SETS", "demo,tuning,unseen,unseen2").split(",")) {
            var rows = new ArrayList<Row>();
            for (Doc doc : JSON.readValue(Files.readString(Path.of("src/test/resources/extraction-benchmark", set + ".json")), new TypeReference<List<Doc>>() {}))
                rows.addAll(measure(set, doc, extractor));
            Files.writeString(out.resolve(set + ".json"), JSON.writeValueAsString(rows));
        }
    }

    private static List<Row> measure(String set, Doc doc, AiExtractor extractor) {
        var rules = AiExtractor.rules(doc.text(), doc.typeCode());
        var ai = extractor.extract(doc.text(), doc.typeCode(), doc.typeName());
        if (!ai.available()) throw new IllegalStateException(ai.message());
        var suggested = new LinkedHashMap<String, AiExtractor.Suggestion>();
        ai.fields().forEach(s -> suggested.put(s.key(), s));
        var rejected = new LinkedHashMap<String, String>();
        ai.rejected().forEach(r -> rejected.put(r.key(), r.value()));
        var out = new ArrayList<Row>();
        for (var field : FieldCatalog.all(doc.typeCode())) {
            if (!doc.truth().containsKey(field.key())) continue;
            String truth = Values.normalize(field.kind(), doc.truth().get(field.key()));
            String rule = ExtractionEvaluation.RULE_FIELDS.contains(field.key()) ? rules.get(field.key()) : null;
            var s = suggested.get(field.key());
            out.add(new Row(set, doc.id(), doc.source(), doc.typeCode(), field.key(), truth, rule, s == null ? null : s.ai(), s == null ? null : s.value(),
                    s == null ? null : s.confidence(), rejected.get(field.key()),
                    truth != null && rule != null && Values.same(field.kind(), rule, truth),
                    truth != null && s != null && Values.same(field.kind(), s.ai(), truth),
                    truth != null && s != null && Values.same(field.kind(), s.value(), truth), ai.millis()));
        }
        return out;
    }

    /** The real Gemini API, with every answer kept in a file named after the question. */
    private static class Remembering extends GeminiClient {
        private final Path dir;

        Remembering(Path dir) {
            super(true, "https://generativelanguage.googleapis.com", System.getenv().getOrDefault("CG_AI_MODEL", "gemini-3.5-flash-lite"),
                    System.getenv().getOrDefault("CG_AI_KEY", ""), 180, JSON);
            this.dir = dir;
        }

        @Override
        public Answer extract(String system, String prompt, Map<String, Object> schema) {
            try {
                var hash = MessageDigest.getInstance("SHA-256").digest((model() + system + prompt + JSON.writeValueAsString(schema)).getBytes(StandardCharsets.UTF_8));
                Path file = dir.resolve(HexFormat.of().formatHex(hash) + ".json");
                if (Files.exists(file)) return JSON.readValue(Files.readString(file), Answer.class);
                Answer answer = super.extract(system, prompt, schema);
                Files.writeString(file, JSON.writeValueAsString(answer));
                return answer;
            } catch (IOException | java.security.NoSuchAlgorithmException ex) {
                throw new IllegalStateException(ex);
            }
        }
    }
}
