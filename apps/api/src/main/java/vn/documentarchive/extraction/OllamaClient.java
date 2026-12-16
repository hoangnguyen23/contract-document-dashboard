package vn.documentarchive.extraction;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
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
 * Talks to Ollama on this server (or the bank's own network). Nothing is sent anywhere else: the address is set in
 * the configuration and defaults to localhost. One request runs at a time, because a CPU-only model gets slower, not
 * faster, when several documents are read together.
 */
@Component
public class OllamaClient {
    /** Whether Ollama answers and has the configured model. message explains what to do when it is not usable. */
    public record Status(boolean enabled, boolean available, String model, String message) {}

    /** The model's answer: the JSON object it produced, and how long it took. */
    public record Answer(JsonNode json, long millis) {}

    public static class Unavailable extends RuntimeException {
        public Unavailable(String message) {
            super(message);
        }
    }

    private final boolean enabled;
    private final String url;
    private final String model;
    private final Duration timeout;
    private final JsonMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final Semaphore oneAtATime = new Semaphore(1, true);
    private volatile Status cached;
    private volatile long cachedAt;

    OllamaClient(@Value("${archive.ai.enabled}") boolean enabled, @Value("${archive.ai.url}") String url,
                 @Value("${archive.ai.model}") String model, @Value("${archive.ai.timeout-seconds}") int timeoutSeconds,
                 JsonMapper json) {
        this.enabled = enabled;
        this.url = url.replaceAll("/+$", "");
        this.model = model;
        this.timeout = Duration.ofSeconds(timeoutSeconds);
        this.json = json;
    }

    public String model() {
        return model;
    }

    /** Asks again on the next status call, e.g. after Ollama was started or a model was pulled. */
    public void forgetStatus() {
        cached = null;
    }

    /** Asks Ollama which models it has; remembered for ten seconds so every upload does not ask again. */
    public Status status() {
        if (!enabled) return new Status(false, false, model, "Trích thông tin bằng AI đang tắt trong cấu hình máy chủ.");
        Status last = cached;
        if (last != null && System.currentTimeMillis() - cachedAt < 10_000) return last;
        Status now;
        try {
            var response = http.send(HttpRequest.newBuilder(URI.create(url + "/api/tags")).timeout(Duration.ofSeconds(3)).GET().build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            var names = new ArrayList<String>();
            if (response.statusCode() == 200) for (JsonNode m : json.readTree(response.body()).path("models")) names.add(m.path("name").asString());
            boolean installed = names.contains(model) || names.contains(model + ":latest");
            now = response.statusCode() != 200 ? new Status(true, false, model, "Ollama trả lỗi " + response.statusCode() + ".")
                    : installed ? new Status(true, true, model, null)
                    : new Status(true, false, model, "Ollama đang chạy nhưng chưa có mô hình " + model + " (chạy: ollama pull " + model + ").");
        } catch (Exception ex) {
            now = new Status(true, false, model, "Không kết nối được Ollama tại " + url + "; hệ thống chỉ dùng quy tắc.");
        }
        cached = now;
        cachedAt = System.currentTimeMillis();
        return now;
    }

    /**
     * Sends one prompt and makes the model answer with a JSON object of the given schema. Temperature 0, so the same
     * text gives the same answer. Throws Unavailable when Ollama cannot be used; the caller falls back to the rules.
     */
    public Answer extract(String system, String prompt, Map<String, Object> schema) {
        Status status = status();
        if (!status.available()) throw new Unavailable(status.message());
        try {
            if (!oneAtATime.tryAcquire(timeout.toSeconds(), TimeUnit.SECONDS)) throw new Unavailable("AI đang bận đọc tài liệu khác, hãy thử lại sau.");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new Unavailable("Đã dừng.");
        }
        long started = System.currentTimeMillis();
        try {
            var body = new LinkedHashMap<String, Object>();
            body.put("model", model);
            body.put("stream", false);
            body.put("format", schema);
            body.put("keep_alive", "30m");
            body.put("options", Map.of("temperature", 0, "num_ctx", 8192, "num_predict", 700));
            body.put("messages", List.of(Map.of("role", "system", "content", system), Map.of("role", "user", "content", prompt)));
            var response = http.send(HttpRequest.newBuilder(URI.create(url + "/api/chat")).timeout(timeout)
                            .header("Content-Type", "application/json")
                            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body), StandardCharsets.UTF_8)).build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() != 200) throw new Unavailable("Ollama trả lỗi " + response.statusCode() + ".");
            String content = json.readTree(response.body()).path("message").path("content").asString();
            return new Answer(json.readTree(content), System.currentTimeMillis() - started);
        } catch (Unavailable ex) {
            throw ex;
        } catch (java.net.http.HttpTimeoutException ex) {
            throw new Unavailable("AI đọc quá " + timeout.toSeconds() + " giây nên đã dừng; hệ thống chỉ dùng quy tắc.");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new Unavailable("Đã dừng.");
        } catch (Exception ex) {
            cached = null;
            throw new Unavailable("Không đọc được câu trả lời của AI (" + ex.getClass().getSimpleName() + "); hệ thống chỉ dùng quy tắc.");
        } finally {
            oneAtATime.release();
        }
    }
}
