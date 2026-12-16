package vn.documentarchive;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import tools.jackson.databind.json.JsonMapper;

/**
 * Answers like Ollama with the qwen2.5:3b model: /api/tags lists it, /api/chat returns `answer` as the model's JSON.
 * `down` makes it fail, as when Ollama is not running.
 */
public final class FakeOllama {
    static volatile String answer = "{}";
    static volatile boolean down;
    static volatile String lastPrompt = "";
    static final AtomicInteger calls = new AtomicInteger();
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static HttpServer server;

    private FakeOllama() {}

    static synchronized String url() {
        if (server == null) {
            try {
                server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            } catch (IOException ex) {
                throw new IllegalStateException(ex);
            }
            server.createContext("/api/tags", ex -> reply(ex, down ? 503 : 200, "{\"models\":[{\"name\":\"qwen2.5:3b\"}]}"));
            server.createContext("/api/chat", ex -> {
                calls.incrementAndGet();
                var request = JSON.readTree(ex.getRequestBody().readAllBytes());
                lastPrompt = request.path("messages").get(1).path("content").asString();
                var body = JSON.createObjectNode();
                body.putObject("message").put("role", "assistant").put("content", answer);
                reply(ex, down ? 503 : 200, JSON.writeValueAsString(body));
            });
            server.start();
        }
        return "http://127.0.0.1:" + server.getAddress().getPort();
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
