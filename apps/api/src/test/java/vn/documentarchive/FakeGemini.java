package vn.documentarchive;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Answers like the Gemini API: GET describes the model, POST …:generateContent returns `answer` as the model's JSON.
 * `down` makes it fail, `tooFast` refuses that many requests with 429 first, and any key but KEY is turned away.
 */
public final class FakeGemini {
    public static final String KEY = "test-key";
    public static final String MODEL = "gemini-test";
    public static volatile String answer = "{}";
    public static volatile boolean down;
    /** How the model stopped; anything else than STOP is an answer that cannot be used. */
    public static volatile String finishReason = "STOP";
    public static volatile String retryDelay = "0.1s";
    public static final AtomicInteger tooFast = new AtomicInteger();
    public static final AtomicInteger calls = new AtomicInteger();
    static volatile String lastPrompt = "";
    public static volatile JsonNode lastRequest;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static HttpServer server;

    private FakeGemini() {}

    public static void reset() {
        answer = "{}";
        down = false;
        finishReason = "STOP";
        retryDelay = "0.1s";
        tooFast.set(0);
    }

    public static synchronized String url() {
        if (server == null) {
            try {
                server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            } catch (IOException ex) {
                throw new IllegalStateException(ex);
            }
            server.createContext("/v1beta/models/" + MODEL, FakeGemini::handle);
            server.start();
        }
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private static void handle(HttpExchange ex) throws IOException {
        byte[] sent = ex.getRequestBody().readAllBytes();
        if (down) {
            reply(ex, 500, "{}");
        } else if (!KEY.equals(ex.getRequestHeaders().getFirst("x-goog-api-key"))) {
            reply(ex, 400, "{\"error\":{\"code\":400,\"details\":[{\"reason\":\"API_KEY_INVALID\"}]}}");
        } else if (!ex.getRequestURI().getPath().endsWith(":generateContent")) {
            reply(ex, 200, "{\"name\":\"models/" + MODEL + "\"}");
        } else {
            calls.incrementAndGet();
            if (tooFast.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
                reply(ex, 429, "{\"error\":{\"code\":429,\"details\":[{\"@type\":\"type.googleapis.com/google.rpc.RetryInfo\",\"retryDelay\":\"" + retryDelay + "\"}]}}");
                return;
            }
            lastRequest = JSON.readTree(sent);
            lastPrompt = lastRequest.path("contents").path(0).path("parts").path(0).path("text").asString();
            var body = JSON.createObjectNode();
            var candidate = body.putArray("candidates").addObject().put("finishReason", finishReason);
            var parts = candidate.putObject("content").put("role", "model").putArray("parts");
            parts.addObject().put("text", "Suy nghĩ của mô hình.").put("thought", true);
            parts.addObject().put("text", answer);
            reply(ex, 200, JSON.writeValueAsString(body));
        }
    }

    private static void reply(HttpExchange ex, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        try (var out = ex.getResponseBody()) {
            out.write(bytes);
        }
    }
}
