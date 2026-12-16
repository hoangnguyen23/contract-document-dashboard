package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** A browser-like client: keeps the session cookie and sends the CSRF token on writes. */
public final class ApiClient {
    static final JsonMapper JSON = JsonMapper.builder().build();

    public record Response(int status, byte[] body, HttpResponse<byte[]> raw) {
        public JsonNode json() {
            return body.length == 0 ? JSON.nullNode() : JSON.readTree(body);
        }

        public String text(String field) {
            return json().path(field).asString();
        }

        public Response expect(int expected) {
            assertThat(status).as("HTTP status, body: %s", new String(body, StandardCharsets.UTF_8)).isEqualTo(expected);
            return this;
        }

        public String code() {
            return json().path("code").asString();
        }
    }

    private final String base;
    private final HttpClient http;
    private String csrf = "";

    ApiClient(int port) {
        this.base = "http://127.0.0.1:" + port;
        this.http = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
    }

    /** Opens an anonymous session, which hands out the CSRF token needed to log in. */
    public ApiClient open() {
        get("/api/v1/session").expect(200);
        return this;
    }

    public Response login(String username, String password) {
        return post("/api/v1/session/login", Map.of("username", username, "password", password));
    }

    public Response get(String path) {
        return send(HttpRequest.newBuilder(URI.create(base + path)).GET());
    }

    /** Opens a streaming GET (server-sent events) with this client's session; the caller closes the stream. */
    public java.io.InputStream stream(String path) {
        try {
            var response = http.send(HttpRequest.newBuilder(URI.create(base + path)).header("Accept", "text/event-stream").GET().build(),
                    HttpResponse.BodyHandlers.ofInputStream());
            assertThat(response.statusCode()).isEqualTo(200);
            return response.body();
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    public Response post(String path, Object body) {
        return send(json(path).POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))));
    }

    public Response put(String path, Object body) {
        return send(json(path).PUT(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))));
    }

    public Response delete(String path) {
        return send(HttpRequest.newBuilder(URI.create(base + path)).header("X-CSRF-Token", csrf).DELETE());
    }

    /** Sends a raw JSON body as it is, e.g. one that is cut off. */
    public Response send(String method, String path, String rawBody) {
        return send(json(path).method(method, HttpRequest.BodyPublishers.ofString(rawBody)));
    }

    /** Sends a write without the CSRF header, as a forged cross-site request would. */
    public Response postWithoutCsrf(String path, Object body) {
        return send(HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))));
    }

    public Response upload(String path, String fileName, String contentType, byte[] content, Map<String, String> fields) {
        String boundary = "----test" + UUID.randomUUID();
        var out = new ByteArrayOutputStream();
        for (var field : fields.entrySet()) {
            out.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + field.getKey() + "\"\r\n\r\n"
                    + field.getValue() + "\r\n").getBytes(StandardCharsets.UTF_8));
        }
        out.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + fileName
                + "\"\r\nContent-Type: " + contentType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.writeBytes(content);
        out.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        return send(HttpRequest.newBuilder(URI.create(base + path))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .header("X-CSRF-Token", csrf)
                .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray())));
    }

    private HttpRequest.Builder json(String path) {
        return HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", "application/json").header("X-CSRF-Token", csrf);
    }

    private Response send(HttpRequest.Builder request) {
        try {
            var response = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
            var result = new Response(response.statusCode(), response.body(), response);
            if (response.headers().firstValue("Content-Type").orElse("").contains("json") && result.body().length > 0) {
                JsonNode token = result.json().path("csrfToken");
                if (token.isString()) csrf = token.asString();
            }
            return result;
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
