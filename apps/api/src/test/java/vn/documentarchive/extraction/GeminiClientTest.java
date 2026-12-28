package vn.documentarchive.extraction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import vn.documentarchive.FakeGemini;

/** What is sent to the Gemini API, and what happens when it refuses. */
class GeminiClientTest {
    private static final Map<String, Object> SCHEMA = Map.of("type", "object", "properties", Map.of("a", Map.of("type", List.of("string", "null"))), "required", List.of("a"));

    private static GeminiClient client(String model, String key, int seconds) {
        return new GeminiClient(true, FakeGemini.url(), model, key, seconds, JsonMapper.builder().build());
    }

    @AfterEach
    void reset() {
        FakeGemini.reset();
    }

    @Test
    void sendsTheSchemaAndReadsTheAnswerWithoutTheThoughts() {
        FakeGemini.answer = "{\"a\": \"12/2026\"}";
        var answer = client(FakeGemini.MODEL, FakeGemini.KEY, 5).extract("hệ thống", "văn bản", SCHEMA);
        assertThat(answer.json().path("a").asString()).isEqualTo("12/2026");
        var sent = FakeGemini.lastRequest;
        assertThat(sent.path("systemInstruction").path("parts").path(0).path("text").asString()).isEqualTo("hệ thống");
        assertThat(sent.path("contents").path(0).path("parts").path(0).path("text").asString()).isEqualTo("văn bản");
        assertThat(sent.path("generationConfig").path("responseFormat").path("text").path("schema").path("required").path(0).asString()).isEqualTo("a");
    }

    @Test
    void waitsAndSendsAgainWhenItWasTooFast() {
        FakeGemini.tooFast.set(1);
        int before = FakeGemini.calls.get();
        assertThat(client(FakeGemini.MODEL, FakeGemini.KEY, 10).extract("s", "p", SCHEMA).json().isObject()).isTrue();
        assertThat(FakeGemini.calls.get()).isEqualTo(before + 2);
    }

    @Test
    void givesUpAtOnceWhenTheWaitIsLongerThanTheTimeLimit() {
        FakeGemini.tooFast.set(1);
        FakeGemini.retryDelay = "3600s";
        int before = FakeGemini.calls.get();
        var client = client(FakeGemini.MODEL, FakeGemini.KEY, 5);
        assertThatThrownBy(() -> client.extract("s", "p", SCHEMA)).isInstanceOf(GeminiClient.Unavailable.class).hasMessageContaining("hết lượt");
        assertThat(FakeGemini.calls.get()).isEqualTo(before + 1);
    }

    @Test
    void saysWhatIsWrongWithTheKeyOrTheModelAndNeverShowsTheKey() {
        assertThat(client(FakeGemini.MODEL, " ", 5).status().message()).contains("Chưa có khóa");
        var wrongKey = client(FakeGemini.MODEL, "secret-value", 5).status();
        assertThat(wrongKey.available()).isFalse();
        assertThat(wrongKey.message()).contains("không nhận khóa").doesNotContain("secret-value");
        assertThat(client("no-such-model", FakeGemini.KEY, 5).status().message()).contains("no-such-model");
    }

    @Test
    void anAnswerCutShortOrBlockedIsNotUsed() {
        FakeGemini.answer = "{\"a\": \"12/";
        FakeGemini.finishReason = "MAX_TOKENS";
        var client = client(FakeGemini.MODEL, FakeGemini.KEY, 5);
        assertThatThrownBy(() -> client.extract("s", "p", SCHEMA)).isInstanceOf(GeminiClient.Unavailable.class).hasMessageContaining("MAX_TOKENS");
    }
}
