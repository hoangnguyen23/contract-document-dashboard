package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;
import vn.documentarchive.extraction.OllamaClient;

/** AI suggestions: checked against the text, compared with the rules, saved only when confirmed, off without Ollama. */
class ExtractionTest extends ApiTest {
    private static final String TEXT = "So: 77/2026/HDTD Ha Noi, ngay 05 thang 03 nam 2026. Ben vay: CONG TY TNHH AI THU NGHIEM."
            + " Han muc 3.000.000.000 dong (Bang chu: Ba ty dong). Lai suat 8,2%/nam. Hieu luc den 05/03/2027";

    @Autowired
    OllamaClient ollama;

    @AfterEach
    void up() {
        FakeOllama.down = false;
        FakeOllama.answer = "{}";
        ollama.forgetStatus();
    }

    @Test
    void keepsOnlyWhatTheTextSaysAndComparesWithTheRules() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty AI Thử Nghiệm");
        assertThat(staff.get("/api/v1/extraction/status").expect(200).json().path("available").asBoolean()).isTrue();

        FakeOllama.answer = """
                {"documentNumber": "77/2026/HDTD", "issuedOn": "05/03/2026", "expiresOn": "05/03/2028",
                 "borrower": "CONG TY TNHH AI THU NGHIEM", "amount": "3.000.000.000 dong", "interestRate": "8,2%/nam",
                 "term": null, "collateral": "Nha xuong tai Binh Duong"}""";
        var result = staff.post("/api/v1/dossiers/" + dossier + "/documents/ai-extract", Map.of("text", TEXT, "typeCode", "HOP_DONG"))
                .expect(200).json();
        assertThat(result.path("available").asBoolean()).isTrue();
        assertThat(FakeOllama.lastPrompt).contains("Hợp đồng").contains("borrower").contains(TEXT.substring(0, 40));

        var fields = byKey(result.path("fields"));
        assertThat(fields.keySet()).containsExactlyInAnyOrder("documentNumber", "issuedOn", "borrower", "amount", "interestRate", "expiresOn");
        // Agrees with the rules: high confidence; the amount matches the words next to it.
        assertThat(fields.get("documentNumber").path("agreesWithRule").asBoolean()).isTrue();
        assertThat(fields.get("documentNumber").path("level").asString()).isEqualTo("HIGH");
        assertThat(fields.get("amount").path("value").asString()).isEqualTo("3000000000");
        assertThat(fields.get("amount").path("display").asString()).isEqualTo("3.000.000.000 đồng");
        assertThat(fields.get("amount").path("notes").toString()).contains("bằng chữ");
        // start/end point at the value in the text, for highlighting.
        var number = fields.get("documentNumber");
        assertThat(TEXT.substring(number.path("start").asInt(), number.path("end").asInt())).isEqualTo("77/2026/HDTD");

        // The model's expiry date is made up, so the one the rules read next to its label is suggested, as theirs.
        assertThat(fields.get("expiresOn").path("value").asString()).isEqualTo("2027-03-05");
        assertThat(fields.get("expiresOn").path("origin").asString()).isEqualTo("RULE");
        assertThat(fields.get("expiresOn").path("ai").isNull()).isTrue();

        // Made up (not in the text): dropped, and the reason is given.
        var rejected = byKey(result.path("rejected"));
        assertThat(rejected.keySet()).containsExactlyInAnyOrder("expiresOn", "collateral");
        assertThat(rejected.get("collateral").path("reason").asString()).contains("Không tìm thấy");

        // When the model and the rules disagree, both values are returned.
        FakeOllama.answer = "{\"documentNumber\": \"3.000.000.000\", \"issuedOn\": \"05/03/2027\"}";
        var conflict = byKey(staff.post("/api/v1/dossiers/" + dossier + "/documents/ai-extract", Map.of("text", TEXT, "typeCode", "HOP_DONG"))
                .expect(200).json().path("fields"));
        assertThat(conflict.get("issuedOn").path("agreesWithRule").asBoolean()).isFalse();
        assertThat(conflict.get("issuedOn").path("rule").asString()).isEqualTo("2026-03-05");
        assertThat(conflict.get("issuedOn").path("ruleDisplay").asString()).isEqualTo("05/03/2026");
        assertThat(conflict.get("issuedOn").path("level").asString()).isNotEqualTo("HIGH");

        // Another branch cannot use this dossier.
        as("t.staff.b").post("/api/v1/dossiers/" + dossier + "/documents/ai-extract", Map.of("text", TEXT, "typeCode", "HOP_DONG"))
                .expect(404);
    }

    @Test
    void fallsBackToTheRulesWhenOllamaIsNotRunning() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Không Có AI");
        FakeOllama.down = true;
        ollama.forgetStatus();
        var status = staff.get("/api/v1/extraction/status").expect(200).json();
        assertThat(status.path("available").asBoolean()).isFalse();
        assertThat(status.path("message").asString()).isNotBlank();
        int before = FakeOllama.calls.get();
        var result = staff.post("/api/v1/dossiers/" + dossier + "/documents/ai-extract", Map.of("text", TEXT, "typeCode", "HOP_DONG"))
                .expect(200).json();
        assertThat(result.path("available").asBoolean()).isFalse();
        assertThat(result.path("fields").size()).isZero();
        assertThat(FakeOllama.calls.get()).isEqualTo(before);
        // The rules still fill in the form.
        var check = staff.upload("/api/v1/dossiers/" + dossier + "/documents/check", "a.pdf", "application/pdf", pdf(TEXT), Map.of())
                .expect(200).json();
        assertThat(check.path("fields").path("documentNumber").asString()).isEqualTo("77/2026/HDTD");
        assertThat(check.path("text").asString()).contains("Ba ty dong");
    }

    @Test
    void savesOnlyConfirmedDetailsInTheirPlainForm() {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Lưu Thông Tin");
        var doc = uploadPdf(staff, dossier, TEXT, Map.of("details", "{\"amount\": \"3.000.000.000 đồng\", \"interestRate\": \"8,2 %/năm\","
                + " \"representative\": \"không thuộc hợp đồng\"}")).expect(200).json();
        assertThat(doc.path("details").path("amount").asString()).isEqualTo("3000000000");
        assertThat(doc.path("details").path("interestRate").asString()).isEqualTo("8,2%/năm");
        assertThat(doc.path("details").has("representative")).isFalse();
        String id = doc.path("document").path("id").asString();

        uploadPdf(staff, dossier, TEXT, Map.of("typeCode", "DKKD", "details", "{\"taxCode\": \"12345\"}")).expect(400);

        // Editing without details keeps them; changing the type drops the ones the new type does not have.
        var body = new HashMap<String, Object>(Map.of("typeCode", "HOP_DONG", "title", "Hợp đồng", "tags", java.util.List.of(), "note", ""));
        assertThat(staff.put("/api/v1/documents/" + id, body).expect(200).json().path("details").path("amount").asString()).isEqualTo("3000000000");
        body.put("details", Map.of("amount", "Ba tỷ đồng", "borrower", "Công ty Lưu Thông Tin"));
        var edited = staff.put("/api/v1/documents/" + id, body).expect(200).json().path("details");
        assertThat(edited.path("amount").asString()).isEqualTo("3000000000");
        assertThat(edited.path("borrower").asString()).isEqualTo("Công ty Lưu Thông Tin");
        body.remove("details");
        body.put("typeCode", "BIEN_BAN");
        assertThat(staff.put("/api/v1/documents/" + id, body).expect(200).json().path("details").size()).isZero();
    }

    @Test
    void measuresAiAgainstTheRulesForAdministrators() throws InterruptedException {
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Đo Độ Chính Xác");
        uploadPdf(staff, dossier, TEXT, Map.of("documentNumber", "77/2026/HDTD", "issuedOn", "2026-03-05", "expiresOn", "2027-03-05",
                "details", "{\"amount\": \"3000000000\"}")).expect(200);
        staff.post("/api/v1/extraction/evaluations", Map.of()).expect(403);

        FakeOllama.answer = "{\"documentNumber\": \"77/2026/HDTD\", \"issuedOn\": \"05/03/2026\", \"amount\": \"9.999.999.999\"}";
        var admin = as("t.admin");
        String id = admin.post("/api/v1/extraction/evaluations", Map.of()).expect(200).text("id");
        JsonNode latest = null;
        for (int i = 0; i < 100; i++) {
            latest = admin.get("/api/v1/extraction/evaluations/latest").expect(200).json().path("evaluation");
            if (!latest.path("status").asString().equals("RUNNING")) break;
            Thread.sleep(200);
        }
        assertThat(latest.path("id").asString()).isEqualTo(id);
        assertThat(latest.path("status").asString()).isEqualTo("DONE");
        JsonNode mine = null;
        for (JsonNode d : latest.path("documents")) if (d.path("dossierCode").asString().equals(code(dossier))) mine = d;
        assertThat(mine).isNotNull();
        var fields = byKey(mine.path("fields"));
        assertThat(fields.get("documentNumber").path("aiOk").asBoolean()).isTrue();
        assertThat(fields.get("documentNumber").path("ruleOk").asBoolean()).isTrue();
        // The AI left the expiry date out; together with the rules it is there. The two are counted apart.
        assertThat(fields.get("expiresOn").path("ai").isNull()).isTrue();
        assertThat(fields.get("expiresOn").path("combinedOk").asBoolean()).isTrue();
        assertThat(latest.path("combined").path("correct").asInt()).isGreaterThan(latest.path("ai").path("correct").asInt());
        // The made-up amount was blocked by the text check, so the AI counts as having missed it, not as wrong.
        assertThat(fields.get("amount").path("ai").isNull()).isTrue();
        assertThat(fields.get("amount").path("aiRejected").asString()).isEqualTo("9.999.999.999");
        assertThat(latest.path("blockedWrong").asInt()).isPositive();
        assertThat(byKey(latest.path("fields")).get("amount").path("hasRule").asBoolean()).isFalse();
    }

    private String code(String dossier) {
        return jdbc.sql("select code from dossiers where id = ?::uuid").param(dossier).query(String.class).single();
    }

    private static Map<String, JsonNode> byKey(JsonNode list) {
        var out = new HashMap<String, JsonNode>();
        list.forEach(n -> out.put(n.path("key").asString(), n));
        return out;
    }
}
