package vn.contractgovernance.api.signingportal;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.contractgovernance.api.shared.ApiException;

@Component
final class SigningPortalCredentials {
    private final boolean enabled;
    private final byte[] secret;
    private final SecureRandom random = new SecureRandom();
    private final String origin;

    SigningPortalCredentials(@Value("${CG_SIGNING_PORTAL_ENABLED:false}") boolean enabled,
            @Value("${CG_SIGNING_PORTAL_SECRET:}") String configuredSecret,
            @Value("${CG_SIGNING_PORTAL_ORIGIN:}") String configuredOrigin) {
        this.enabled = enabled;
        this.secret = enabled ? decodeSecret(configuredSecret) : new byte[0];
        this.origin = enabled ? httpsOrigin(configuredOrigin) : "";
    }

    void requireEnabled() {
        if (!enabled) throw ApiException.of("NOT_FOUND", "Không tìm thấy tài nguyên.");
    }

    boolean enabled() { return enabled; }

    void requireTransport(boolean secure) {
        requireEnabled();
        if (!secure) throw ApiException.of("NOT_FOUND", "Không tìm thấy tài nguyên.");
    }

    void requireOrigin(String requestOrigin) {
        if (!origin.equals(requestOrigin)) throw ApiException.of("CSRF_INVALID", "Nguồn gửi yêu cầu không hợp lệ.");
    }

    String token() {
        var bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    String code() {
        return String.format(Locale.ROOT, "%08d", random.nextInt(100_000_000));
    }

    String mac(String domain, String value) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, mac.getAlgorithm()));
            return HexFormat.of().formatHex(mac.doFinal((domain + ":" + value).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("Portal credential MAC unavailable", failure);
        }
    }

    String confirmationMac(UUID invitation, String code) { return mac("confirmation", invitation + ":" + code); }
    String csrf(String session) { return mac("csrf", session); }

    boolean validToken(String value) { return value != null && value.matches("[A-Za-z0-9_-]{43}"); }

    boolean matches(String expected, String supplied) {
        return supplied != null && MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),
                supplied.getBytes(StandardCharsets.US_ASCII));
    }

    private static byte[] decodeSecret(String value) {
        byte[] decoded;
        try { decoded = Base64.getDecoder().decode(value); }
        catch (IllegalArgumentException failure) { throw new IllegalArgumentException("CG_SIGNING_PORTAL_SECRET must be base64"); }
        if (decoded.length < 32) throw new IllegalArgumentException("CG_SIGNING_PORTAL_SECRET must contain at least 32 random bytes");
        return decoded;
    }

    private static String httpsOrigin(String value) {
        URI uri = URI.create(value);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                || uri.getRawPath() == null || !uri.getRawPath().isEmpty()
                || uri.getRawQuery() != null || uri.getRawFragment() != null) {
            throw new IllegalArgumentException("CG_SIGNING_PORTAL_ORIGIN must be an exact HTTPS origin");
        }
        return value;
    }
}
