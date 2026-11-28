package vn.contractgovernance.api.smartca;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.interfaces.RSAPublicKey;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.Date;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.contractgovernance.api.shared.JsonSupport;

/** VNPT SmartCA developer API v4.1, app-confirmed hash signing (section 3). */
@Component
public class SmartCaClient {
    private static final String UAT_HOST = "rmgateway.vnptit.vn";
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(8);
    private static final int MAX_RESPONSE = 256 * 1024;
    private static final int MAX_B64_CERTIFICATE = 16 * 1024;
    private static final int MAX_B64_TIMESTAMP = 64 * 1024;
    private static final int MAX_B64_SIGNATURE = 2048;
    private static final int MAX_CERTIFICATES = 16;
    private static final byte[] SHA256_DIGEST_INFO = HexFormat.of().parseHex("3031300d060960864801650304020105000420");
    private static final String WAITING = "sig_wait_for_user_confirm";
    private static final String SUCCESS = "SUCCESS";
    private static final JsonMapper JSON = JsonMapper.builder()
        .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
        .build();

    public enum Failure { UNCONFIGURED, REJECTED, UNAVAILABLE, UNCONFIRMED, INVALID_RESPONSE, INVALID_SIGNATURE }
    public enum Progress { WAITING, UNKNOWN, SIGNATURE_BYTES_VERIFIED }

    public static final class GatewayFailure extends RuntimeException {
        private final Failure failure;

        private GatewayFailure(Failure failure) {
            super("SmartCA sandbox: " + failure.name());
            this.failure = failure;
        }

        public Failure failure() { return failure; }
    }

    /** Established by an authorized caller from verified enrollment. Never log providerSubscriberId. */
    public record SignerBinding(String providerSubscriberId, String certificateSerial, String publicKeySha256) {
        public SignerBinding {
            if (providerSubscriberId == null || !providerSubscriberId.matches("[A-Za-z0-9-]{1,32}") ||
                certificateSerial == null || !certificateSerial.matches("[0-9A-Fa-f]{1,64}") ||
                !isSha256(publicKeySha256)) throw new IllegalArgumentException("Invalid SmartCA signer binding");
        }

        @Override public String toString() { return "SmartCaSignerBinding[redacted]"; }
    }

    public record PreparedDigest(UUID partnerTransactionId, UUID documentId, String sha256) {
        public PreparedDigest {
            if (partnerTransactionId == null || documentId == null || !isSha256(sha256)) {
                throw new IllegalArgumentException("Invalid SmartCA digest request");
            }
        }
    }

    /** Persist with prepared bytes and signer binding before any later status processing. */
    public record Transaction(UUID providerTransactionId, PreparedDigest prepared, String publicKeySha256) {
        public Transaction {
            if (providerTransactionId == null || prepared == null || !isSha256(publicKeySha256)) {
                throw new IllegalArgumentException("Invalid SmartCA transaction");
            }
        }
    }

    /** Provider intermediates are candidates for independent path validation. */
    public record CertificateInfo(X509Certificate leaf, List<X509Certificate> issuerCandidates) {
        public CertificateInfo { issuerCandidates = List.copyOf(issuerCandidates); }
        @Override public String toString() { return "SmartCaCertificateInfo[redacted]"; }
    }

    public record PollResult(Progress progress, byte[] signature, byte[] unverifiedTimestamp) {
        public PollResult {
            signature = signature == null ? null : signature.clone();
            unverifiedTimestamp = unverifiedTimestamp == null ? null : unverifiedTimestamp.clone();
        }
        @Override public byte[] signature() { return signature == null ? null : signature.clone(); }
        @Override public byte[] unverifiedTimestamp() { return unverifiedTimestamp == null ? null : unverifiedTimestamp.clone(); }
    }

    private final Clock clock;
    private final URI base;
    private final String partnerId;
    private final String partnerPassword;
    private final HttpClient client;

    public SmartCaClient(Clock clock,
                         @Value("${cg.smartca.sandbox.enabled:false}") boolean enabled,
                         @Value("${cg.smartca.sandbox.origin:}") String origin,
                         @Value("${cg.smartca.sandbox.partner-id:}") String partnerId,
                         @Value("${cg.smartca.sandbox.partner-password:}") String partnerPassword) {
        this.clock = clock;
        this.base = enabled ? sandboxBase(origin, partnerId, partnerPassword) : null;
        this.partnerId = enabled ? partnerId : "";
        this.partnerPassword = enabled ? partnerPassword : "";
        this.client = enabled ? HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NEVER).build() : null;
    }

    public boolean isConfigured() { return base != null; }

    public CertificateInfo lookupCertificate(SignerBinding binding, UUID lookupTransactionId) {
        final var request = credentials(binding).put("transaction_id", lookupTransactionId.toString());
        final var reply = post("v1/credentials/get_certificate", JSON.writeValueAsString(request), false);
        requireSuccess(reply);
        var candidates = reply.path("data").path("user_certificates");
        if (!candidates.isArray() || candidates.size() > MAX_CERTIFICATES) throw fail(Failure.INVALID_RESPONSE);
        final var expectedSerial = normalizeSerial(binding.certificateSerial());
        JsonNode selected = null;
        for (var candidate : candidates) {
            var serial = candidate.path("serial_number");
            if (serial.isTextual() && serial.asString().matches("[0-9A-Fa-f]{1,64}") && expectedSerial.equals(normalizeSerial(serial.asString()))) {
                if (selected != null) throw fail(Failure.INVALID_RESPONSE);
                selected = candidate;
            }
        }
        if (selected == null || !"SMARTCA".equals(selected.path("service_type").asString()) ||
            !"Đang hoạt động".equals(selected.path("cert_status").asString())) throw fail(Failure.REJECTED);
        var echoedId = selected.path("transaction_id");
        if (!echoedId.isMissingNode() && !lookupTransactionId.toString().equals(echoedId.asString())) {
            throw fail(Failure.INVALID_RESPONSE);
        }
        var cert = certificate(selected.path("cert_data"));
        if (!expectedSerial.equals(cert.getSerialNumber().toString(16)) || !isBoundRsaCertificate(cert, binding.publicKeySha256())) {
            throw fail(Failure.INVALID_RESPONSE);
        }
        var intermediate = selected.path("chain_data").path("ca_cert");
        List<X509Certificate> issuers = intermediate.isMissingNode() || intermediate.isNull() ? List.of() : List.of(certificate(intermediate));
        return new CertificateInfo(cert, issuers);
    }

    /** After a transmission failure the acceptance status is UNCONFIRMED. Do not start an unrelated transaction. */
    public Transaction start(SignerBinding binding, CertificateInfo certificate, SmartCaPdfEnvelope.Prepared pdf) {
        var cert = certificate.leaf();
        if (!normalizeSerial(binding.certificateSerial()).equals(cert.getSerialNumber().toString(16)) ||
            !isBoundRsaCertificate(cert, binding.publicKeySha256())) throw fail(Failure.REJECTED);
        SmartCaPdfEnvelope.checkPrepared(pdf, cert);
        var prepared = pdf.providerRequest();
        var request = credentials(binding).put("transaction_id", prepared.partnerTransactionId().toString());
        request.putArray("sign_files").addObject().put("file_type", "pdf").put("sign_type", "hash")
            .put("data_to_be_signed", prepared.sha256()).put("doc_id", prepared.documentId().toString());
        var reply = post("v1/signatures/sign", JSON.writeValueAsString(request), true);
        var code = statusCode(reply);
        if (isKnownRejection(code)) throw fail(Failure.REJECTED);
        var data = reply.path("data");
        if (code != 200 || !WAITING.equals(reply.path("message").asString()) ||
            !prepared.partnerTransactionId().toString().equals(data.path("transaction_id").asString())) {
            throw fail(Failure.UNCONFIRMED);
        }
        try {
            return new Transaction(providerUuid(data.path("tran_code")), prepared, binding.publicKeySha256());
        } catch (IllegalArgumentException exception) {
            throw fail(Failure.UNCONFIRMED);
        }
    }

    /** A successful result covers the digest and pinned key only. Chain, revocation and timestamp are separate. */
    public PollResult poll(Transaction transaction, CertificateInfo certificate) {
        var providerId = transaction.providerTransactionId().toString();
        // The provider's status route uses an empty POST body. Partner credentials stay on the two authenticated calls.
        var reply = post("v1/signatures/sign/" + providerId + "/status", null, false);
        var message = reply.path("message").asString();
        var data = reply.path("data");
        if (!providerId.equals(data.path("transaction_id").asString()) || statusCode(reply) != 200) {
            return new PollResult(Progress.UNKNOWN, null, null);
        }
        if (WAITING.equals(message) && (data.path("signatures").isMissingNode() ||
            data.path("signatures").isArray() && data.path("signatures").isEmpty())) {
            return new PollResult(Progress.WAITING, null, null);
        }
        if (!SUCCESS.equals(message)) return new PollResult(Progress.UNKNOWN, null, null);

        var signatures = data.path("signatures");
        if (!signatures.isArray() || signatures.size() != 1) throw fail(Failure.INVALID_RESPONSE);
        var signedFile = signatures.path(0);
        if (!transaction.prepared().documentId().toString().equals(signedFile.path("doc_id").asString())) {
            throw fail(Failure.INVALID_RESPONSE);
        }
        var raw = base64(signedFile.path("signature_value"), MAX_B64_SIGNATURE);
        var timestamp = signedFile.path("timestamp_signature");
        byte[] timestampBytes = null;
        if (!timestamp.isNull() && !timestamp.isMissingNode() && !"".equals(timestamp.asString())) {
            timestampBytes = base64(timestamp, MAX_B64_TIMESTAMP);
        }
        var cert = certificate.leaf();
        if (!isBoundRsaCertificate(cert, transaction.publicKeySha256()) ||
            !verifyRsaSha256(cert, transaction.prepared().sha256(), raw)) throw fail(Failure.INVALID_SIGNATURE);
        return new PollResult(Progress.SIGNATURE_BYTES_VERIFIED, raw, timestampBytes);
    }

    private ObjectNode credentials(SignerBinding binding) {
        return JSON.createObjectNode().put("sp_id", partnerId).put("sp_password", partnerPassword)
            .put("user_id", binding.providerSubscriberId()).put("serial_number", binding.certificateSerial());
    }

    private JsonNode post(String path, String jsonBody, boolean createTransaction) {
        if (!isConfigured()) throw fail(Failure.UNCONFIGURED);
        var request = HttpRequest.newBuilder(base.resolve(path)).timeout(REQUEST_TIMEOUT)
            .header("Accept", "application/json").header("Content-Type", "application/json")
            .POST(jsonBody == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(jsonBody, StandardCharsets.UTF_8))
            .build();
        var future = client.sendAsync(request, ignored -> HttpResponse.BodySubscribers.limiting(HttpResponse.BodySubscribers.ofByteArray(), MAX_RESPONSE));
        try {
            var response = future.get(REQUEST_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
            if (!response.headers().firstValue("Content-Type").map(type -> type.split(";", 2)[0].strip().equalsIgnoreCase("application/json")).orElse(false)) {
                throw fail(createTransaction ? Failure.UNCONFIRMED : Failure.INVALID_RESPONSE);
            }
            var envelope = JSON.readTree(response.body());
            if (envelope == null || !envelope.isObject()) throw fail(createTransaction ? Failure.UNCONFIRMED : Failure.INVALID_RESPONSE);
            var httpStatus = response.statusCode();
            if (httpStatus == 200) return envelope;
            if (isKnownRejection(httpStatus) && statusCode(envelope) == httpStatus) throw fail(Failure.REJECTED);
            throw fail(createTransaction ? Failure.UNCONFIRMED : Failure.UNAVAILABLE);
        } catch (InterruptedException exception) {
            future.cancel(true);
            Thread.currentThread().interrupt();
            throw fail(createTransaction ? Failure.UNCONFIRMED : Failure.UNAVAILABLE);
        } catch (TimeoutException | ExecutionException exception) {
            future.cancel(true);
            throw fail(createTransaction ? Failure.UNCONFIRMED : Failure.UNAVAILABLE);
        } catch (tools.jackson.core.JacksonException exception) {
            throw fail(createTransaction ? Failure.UNCONFIRMED : Failure.INVALID_RESPONSE);
        }
    }

    private boolean isBoundRsaCertificate(X509Certificate cert, String fingerprint) {
        if (!(cert.getPublicKey() instanceof RSAPublicKey rsa) || rsa.getModulus().bitLength() < 2048 ||
            rsa.getModulus().bitLength() > 8192 || cert.getBasicConstraints() >= 0) return false;
        var usage = cert.getKeyUsage();
        if (usage != null && !(usage.length > 0 && usage[0] || usage.length > 1 && usage[1])) return false;
        try { cert.checkValidity(Date.from(clock.instant())); }
        catch (GeneralSecurityException exception) { return false; }
        return MessageDigest.isEqual(HexFormat.of().parseHex(fingerprint), HexFormat.of().parseHex(JsonSupport.sha256(rsa.getEncoded())));
    }

    private static boolean verifyRsaSha256(X509Certificate cert, String digest, byte[] signature) {
        var rsa = (RSAPublicKey) cert.getPublicKey();
        if (signature.length != (rsa.getModulus().bitLength() + 7) / 8) return false;
        try {
            // SmartCA's prehashed RSA response is checked against the SHA-256 DigestInfo, not double-hashed.
            Signature verify = Signature.getInstance("NONEwithRSA");
            verify.initVerify(rsa);
            verify.update(SHA256_DIGEST_INFO);
            verify.update(HexFormat.of().parseHex(digest));
            return verify.verify(signature);
        } catch (GeneralSecurityException exception) { return false; }
    }

    private static X509Certificate certificate(JsonNode node) {
        var stream = new ByteArrayInputStream(base64(node, MAX_B64_CERTIFICATE));
        try {
            var certificate = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(stream);
            if (stream.available() == 0) return certificate;
        } catch (GeneralSecurityException exception) { throw fail(Failure.INVALID_RESPONSE); }
        throw fail(Failure.INVALID_RESPONSE);
    }

    private static byte[] base64(JsonNode node, int maxLength) {
        if (!node.isTextual() || node.asString().isEmpty() || node.asString().length() > maxLength) throw fail(Failure.INVALID_RESPONSE);
        try { return Base64.getDecoder().decode(node.asString()); }
        catch (IllegalArgumentException exception) { throw fail(Failure.INVALID_RESPONSE); }
    }

    private static UUID providerUuid(JsonNode value) {
        if (!value.isTextual() || !value.asString().matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) {
            throw new IllegalArgumentException("Invalid SmartCA transaction identifier");
        }
        return UUID.fromString(value.asString());
    }

    private static int statusCode(JsonNode reply) {
        var status = reply.path("status_code");
        return status.isInt() ? status.asInt() : -1;
    }

    private static void requireSuccess(JsonNode reply) {
        var code = statusCode(reply);
        if (code == 200) return;
        throw fail(isKnownRejection(code) ? Failure.REJECTED : Failure.INVALID_RESPONSE);
    }

    private static boolean isKnownRejection(int code) { return code == 400 || code == 401 || code == 403; }

    private static boolean isSha256(String value) { return value != null && value.matches("[0-9a-f]{64}"); }

    private static String normalizeSerial(String value) { return value.toLowerCase(Locale.ROOT).replaceFirst("^0+(?!$)", ""); }

    private static URI sandboxBase(String configured, String id, String password) {
        final URI origin;
        try { origin = URI.create(configured); }
        catch (IllegalArgumentException exception) { throw new IllegalStateException("Invalid SmartCA sandbox configuration"); }
        if (!"https".equals(origin.getScheme()) || !UAT_HOST.equals(origin.getHost()) ||
            origin.getPort() != -1 || origin.getRawUserInfo() != null || origin.getRawQuery() != null || origin.getRawFragment() != null ||
            !(origin.getRawPath().isEmpty() || "/".equals(origin.getRawPath())) || id.isBlank() || password.isBlank() ||
            id.length() > 256 || password.length() > 1024) throw new IllegalStateException("Invalid SmartCA sandbox configuration");
        return URI.create("https://" + origin.getHost() + "/sca/sp769/");
    }

    private static GatewayFailure fail(Failure failure) { return new GatewayFailure(failure); }
}
