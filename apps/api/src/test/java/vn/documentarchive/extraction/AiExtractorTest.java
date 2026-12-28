package vn.documentarchive.extraction;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import vn.documentarchive.extraction.AiExtractor.Origin;
import vn.documentarchive.extraction.AiExtractor.Suggestion;

/** How the model's answer and the rules are put together, with a fixed answer in place of the model. */
class AiExtractorTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String TEXT = "HỢP ĐỒNG TÍN DỤNG\nSố: 12/2026/HĐTD\nHôm nay, ngày 05/03/2026, tại Hà Nội.\n"
            + "Hợp đồng có hiệu lực đến ngày 05/03/2028.\nĐợt trả nợ thứ nhất: 10/06/2026.";

    private static Map<String, Suggestion> read(String answer) {
        var gemini = new GeminiClient(true, "http://127.0.0.1:1", "none", "none", 1, JSON) {
            @Override
            public Answer extract(String system, String prompt, Map<String, Object> schema) {
                return new Answer(JSON.readTree(answer), 1);
            }
        };
        var result = new AiExtractor(gemini, 6000).extract(TEXT, "HOP_DONG", "Hợp đồng");
        return result.fields().stream().collect(Collectors.toMap(Suggestion::key, Function.identity()));
    }

    @Test
    void theClearerLabelledDateWinsAndBothReadingsAreKept() {
        var issued = read("{\"issuedOn\": \"10/06/2026\"}").get("issuedOn");
        assertThat(issued.value()).isEqualTo("2026-03-05");
        assertThat(issued.origin()).isEqualTo(Origin.RULE);
        assertThat(issued.ai()).isEqualTo("2026-06-10");
        assertThat(issued.agreesWithRule()).isFalse();
        assertThat(issued.level()).isNotEqualTo("HIGH");
    }

    @Test
    void aRuleFillsWhatTheModelLeftOutButNeverCountsAsSure() {
        var number = read("{}").get("documentNumber");
        assertThat(number.value()).isEqualTo("12/2026/HĐTD");
        assertThat(number.origin()).isEqualTo(Origin.RULE);
        assertThat(number.ai()).isNull();
        assertThat(number.confidence()).isLessThanOrEqualTo(70);
    }

    @Test
    void agreementIsTheModelsReadingWithHighConfidence() {
        var expires = read("{\"expiresOn\": \"05/03/2028\"}").get("expiresOn");
        assertThat(expires.origin()).isEqualTo(Origin.AI);
        assertThat(expires.agreesWithRule()).isTrue();
        assertThat(expires.level()).isEqualTo("HIGH");
    }
}
