package vn.contractgovernance.api.signingportal;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;
import vn.contractgovernance.api.shared.ActorContext;
import vn.contractgovernance.api.shared.ApiException;
import vn.contractgovernance.api.shared.JsonSupport;

@RestController
public class SigningPortalController {
    private static final String STAFF = "/api/v1/contracts/{contractId}/signing-invitations";
    private static final String PORTAL = SigningPortalTransportFilter.PORTAL;
    private static final String COOKIE = "__Secure-cg-signing-portal";
    private static final int INVITATION_JSON_LIMIT = 8192;
    private static final int HANDWRITING_JSON_LIMIT = 710_000;

    private final SigningPortalService service;
    private final PortalDigitalSigning digital;
    private final SigningPortalCredentials credentials;
    private final ActorContext actors;
    private final JsonSupport json;
    private final ObjectReader requestReader;
    private final Clock clock;

    SigningPortalController(SigningPortalService service, SigningPortalCredentials credentials, ActorContext actors,
            JsonSupport json, JsonMapper mapper, Clock clock, PortalDigitalSigning digital) {
        this.service = service;
        this.credentials = credentials;
        this.actors = actors;
        this.json = json;
        this.requestReader = mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS,
                DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY);
        this.clock = clock;
        this.digital = digital;
    }

    @GetMapping(STAFF)
    public JsonNode invitations(@PathVariable UUID contractId, HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, false);
        return service.list(contractId, actors.current());
    }

    @PostMapping(STAFF)
    public ResponseEntity<JsonNode> create(@PathVariable UUID contractId, HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, true);
        return service.create(contractId, body(request, INVITATION_JSON_LIMIT), request.getHeader(HttpHeaders.IF_MATCH),
                request.getHeader("Idempotency-Key"), actors.current()).response();
    }

    @PostMapping(STAFF + "/{inviteId}/commands")
    public ResponseEntity<JsonNode> revoke(@PathVariable UUID contractId, @PathVariable UUID inviteId,
            HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, true);
        return service.revoke(contractId, inviteId, body(request, INVITATION_JSON_LIMIT), request.getHeader(HttpHeaders.IF_MATCH),
                request.getHeader("Idempotency-Key"), actors.current()).response();
    }

    @PostMapping(PORTAL + "/exchange")
    public ResponseEntity<JsonNode> exchange(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, true);
        var issued = service.exchange(body(request, INVITATION_JSON_LIMIT), request.getRemoteAddr());
        if (issued == null) throw ApiException.of("UNAUTHENTICATED", "Thông tin lời mời hoặc mã xác nhận không hợp lệ.");
        var remaining = Duration.between(clock.instant(), issued.expiresAt());
        if (remaining.isZero() || remaining.isNegative()) {
            throw ApiException.of("UNAUTHENTICATED", "Phiên ký không hợp lệ hoặc đã hết hạn.");
        }
        var cookie = ResponseCookie.from(COOKIE, issued.session()).path(PORTAL)
                .httpOnly(true).secure(true).sameSite("Strict").maxAge(remaining);
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE, cookie.build().toString())
                .body(json.object().put("csrfToken", issued.csrfToken()).put("expiresAt", JsonSupport.timestamp(issued.expiresAt())));
    }

    @GetMapping(PORTAL + "/request")
    public JsonNode request(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, false);
        return service.request(cookie(request));
    }

    @GetMapping(PORTAL + "/artifact")
    public ResponseEntity<byte[]> artifact(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, false);
        var artifact = service.artifact(cookie(request));
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).contentLength(artifact.bytes().length)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=approved-contract.pdf")
                .header("X-Content-SHA256", artifact.sha256()).body(artifact.bytes());
    }

    @GetMapping(PORTAL + "/status")
    public JsonNode status(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, false);
        return service.status(cookie(request));
    }

    @PostMapping(PORTAL + "/handwritten-evidence")
    public ResponseEntity<JsonNode> handwriting(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, true);
        return service.handwriting(cookie(request), request.getHeader("X-CSRF-Token"), request.getHeader("Idempotency-Key"),
                body(request, HANDWRITING_JSON_LIMIT)).response();
    }

    @GetMapping(PORTAL + "/digital-signing")
    public JsonNode digitalStatus(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, false);
        return digital.status(cookie(request));
    }

    @PostMapping(PORTAL + "/digital-signing")
    public JsonNode digitalCommand(HttpServletRequest request, HttpServletResponse response) {
        protect(request, response, true);
        return digital.command(cookie(request), request.getHeader("X-CSRF-Token"), request.getHeader("Idempotency-Key"),
                body(request, INVITATION_JSON_LIMIT));
    }

    private void protect(HttpServletRequest request, HttpServletResponse response, boolean mutation) {
        SigningPortalTransportFilter.privateHeaders(response);
        credentials.requireTransport(request.isSecure());
        if (mutation) credentials.requireOrigin(request.getHeader(HttpHeaders.ORIGIN));
    }

    private JsonNode body(HttpServletRequest request, int limit) {
        try {
            var contentType = request.getContentType();
            if (contentType == null || !MediaType.APPLICATION_JSON.isCompatibleWith(MediaType.parseMediaType(contentType))) {
                throw ApiException.of("MEDIA_UNSUPPORTED", "Yêu cầu phải là application/json.");
            }
        } catch (IllegalArgumentException failure) {
            throw ApiException.of("MEDIA_UNSUPPORTED", "Yêu cầu phải là application/json.");
        }
        try {
            if (request.getContentLengthLong() > limit) throw bodyTooLarge();
            var bytes = request.getInputStream().readNBytes(limit + 1);
            if (bytes.length > limit) throw bodyTooLarge();
            var text = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            var decoded = requestReader.readTree(text);
            if (decoded == null || decoded.isMissingNode()) throw ApiException.of("BAD_JSON", "JSON không đọc được.");
            return decoded;
        } catch (IOException | tools.jackson.core.JacksonException failure) {
            throw ApiException.of("BAD_JSON", "JSON không đọc được.");
        }
    }

    private static ApiException bodyTooLarge() { return ApiException.of("FILE_TOO_LARGE", "Yêu cầu cổng ký vượt kích thước cho phép."); }

    private static String cookie(HttpServletRequest request) {
        var cookies = request.getCookies();
        if (cookies == null) return null;
        String value = null;
        for (var cookie : cookies) {
            if (!COOKIE.equals(cookie.getName())) continue;
            if (value != null) return null;
            value = cookie.getValue();
        }
        return value;
    }
}
