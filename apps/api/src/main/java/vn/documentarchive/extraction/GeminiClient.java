package vn.documentarchive.extraction;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Talks to Google's Gemini API. The text of the document that is read leaves this server; the file itself, the
 * customer's record and the user's name are not sent. One request runs at a time, and a request turned away for
 * coming too fast is sent again after the wait Google asks for, because the free plan allows few requests a minute.
 */
@Component
public class GeminiClient {
    /** Whether the service answers and accepts the key and the model. message explains what to do when it does not. */
    public record Status(boolean enabled, boolean available, String model, String message) {}

    /** The model's answer: the JSON object it produced, and how long it took. */
    public record Answer(JsonNode json, long millis) {}

    public static class Unavailable extends RuntimeException {
        public Unavailable(String message) {
            super(message);
        }
    }

    private static final int MAX_OUTPUT_TOKENS = 4096;

    private final boolean enabled;
    private final String url;
    private final String model;
    private final String key;
    private final Duration timeout;
    private final JsonMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final Semaphore oneAtATime = new Semaphore(1, true);
    private volatile Status cached;
    private volatile long cachedAt;

    GeminiClient(@Value("${archive.ai.enabled}") boolean enabled, @Value("${archive.ai.url}") String url,
                 @Value("${archive.ai.model}") String model, @Value("${archive.ai.key}") String key,
                 @Value("${archive.ai.timeout-seconds}") int timeoutSeconds, JsonMapper json) {
        this.enabled = enabled;
        this.url = url.replaceAll("/+$", "");
        this.model = model;
        this.key = key.strip();
        this.timeout = Duration.ofSeconds(timeoutSeconds);
        this.json = json;
    }

    public String model() {
        return model;
    }

    /** Asks again on the next status call. */
    public void forgetStatus() {
        cached = null;
    }

    /**
     * Asks for the model's description, which costs none of the plan's requests and checks the key as well. A good
     * answer is remembered for a minute and a bad one for ten seconds, so every upload does not ask again.
     */
    public Status status() {
        if (!enabled) return new Status(false, false, model, "Trích thông tin bằng AI đang tắt trong cấu hình máy chủ");
        if (key.isEmpty()) return new Status(true, false, model, "Chưa có khóa Gemini API trong cấu hình máy chủ (CG_AI_KEY)");
        Status last = cached;
        if (last != null && System.currentTimeMillis() - cachedAt < (last.available() ? 60_000 : 10_000)) return last;
        Status now;
        try {
            var response = http.send(request("").timeout(Duration.ofSeconds(8)).GET().build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            now = response.statusCode() == 200 ? new Status(true, true, model, null) : new Status(true, false, model, problem(response));
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return new Status(true, false, model, "Đã dừng");
        } catch (Exception ex) {
            now = new Status(true, false, model, "Không kết nối được Gemini API; hãy kiểm tra mạng của máy chủ");
        }
        cached = now;
        cachedAt = System.currentTimeMillis();
        return now;
    }

    /**
     * Sends one prompt and makes the model answer with a JSON object of the given schema. Throws Unavailable when the
     * service cannot be used; the caller falls back to the rules.
     */
    public Answer extract(String system, String prompt, Map<String, Object> schema) {
        Status status = status();
        if (!status.available()) throw new Unavailable(status.message());
        long deadline = System.nanoTime() + timeout.toNanos();
        try {
            if (!oneAtATime.tryAcquire(timeout.toSeconds(), TimeUnit.SECONDS)) throw new Unavailable("AI đang bận đọc tài liệu khác, hãy thử lại sau");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new Unavailable("Đã dừng");
        }
        try {
            String body = json.writeValueAsString(body(system, prompt, schema));
            while (true) {
                long started = System.currentTimeMillis();
                long left = deadline - System.nanoTime();
                if (left <= 0) throw new java.net.http.HttpTimeoutException("deadline");
                var response = http.send(request(":generateContent").timeout(Duration.ofNanos(left)).header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (response.statusCode() == 200) return new Answer(json.readTree(content(json.readTree(response.body()))), System.currentTimeMillis() - started);
                long wait = retryAfterMillis(response);
                if (wait < 0 || System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(wait) >= deadline) {
                    // A key or model that stopped working shows in the status at once; a used-up quota is no reason to check them.
                    if (response.statusCode() != 429) cached = null;
                    throw new Unavailable(problem(response));
                }
                Thread.sleep(wait);
            }
        } catch (Unavailable ex) {
            throw ex;
        } catch (java.net.http.HttpTimeoutException ex) {
            throw new Unavailable("AI không trả lời trong " + timeout.toSeconds() + " giây nên đã dừng");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new Unavailable("Đã dừng");
        } catch (Exception ex) {
            cached = null;
            throw new Unavailable("Không đọc được câu trả lời của AI (" + ex.getClass().getSimpleName() + ")");
        } finally {
            oneAtATime.release();
        }
    }

    private HttpRequest.Builder request(String method) {
        // The key goes in a header, never in the address, so it cannot end up in a log of addresses.
        return HttpRequest.newBuilder(URI.create(url + "/v1beta/models/" + model + method)).header("x-goog-api-key", key);
    }

    private static Map<String, Object> body(String system, String prompt, Map<String, Object> schema) {
        var body = new LinkedHashMap<String, Object>();
        body.put("systemInstruction", Map.of("parts", List.of(Map.of("text", system))));
        body.put("contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", prompt)))));
        body.put("generationConfig", Map.of("maxOutputTokens", MAX_OUTPUT_TOKENS,
                "responseFormat", Map.of("text", Map.of("mimeType", "APPLICATION_JSON", "schema", schema))));
        return body;
    }

    /** The text of the answer, without the model's own thoughts. */
    private static String content(JsonNode response) {
        var candidate = response.path("candidates").path(0);
        var text = new StringBuilder();
        for (JsonNode part : candidate.path("content").path("parts"))
            if (!part.path("thought").asBoolean(false)) text.append(part.path("text").asString(""));
        String reason = candidate.path("finishReason").asString(response.path("promptFeedback").path("blockReason").asString("không rõ lý do"));
        if (text.isEmpty() || reason.equals("MAX_TOKENS")) throw new Unavailable("AI không trả lời cho tài liệu này (" + reason + ")");
        return text.toString();
    }

    /** How long to wait before sending a refused request again, or -1 when that would not help. */
    private long retryAfterMillis(HttpResponse<String> response) {
        if (response.statusCode() == 503) return 2_000;
        if (response.statusCode() != 429) return -1;
        try {
            for (JsonNode detail : json.readTree(response.body()).path("error").path("details")) {
                String delay = detail.path("retryDelay").asString("");
                if (delay.matches("\\d+(\\.\\d+)?s")) return Math.max(500, (long) (Double.parseDouble(delay.substring(0, delay.length() - 1)) * 1000) + 250);
            }
        } catch (RuntimeException ex) {
            // Not JSON: wait a while, as below.
        }
        return 10_000;
    }

    /** Why the service refused, in words for the screen. Never repeats the service's own text, which may quote the request. */
    private String problem(HttpResponse<String> response) {
        int status = response.statusCode();
        if (status == 401 || status == 403 || response.body().contains("API_KEY_INVALID")) return "Gemini API không nhận khóa trong cấu hình máy chủ (CG_AI_KEY)";
        return switch (status) {
            case 404 -> "Gemini API không có mô hình " + model + " (CG_AI_MODEL)";
            case 429 -> "Đã dùng hết lượt gọi Gemini API lúc này, hãy thử lại sau";
            default -> "Gemini API trả lỗi " + status;
        };
    }
}
