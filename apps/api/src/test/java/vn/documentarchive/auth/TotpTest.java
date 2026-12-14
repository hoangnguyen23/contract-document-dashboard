package vn.documentarchive.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class TotpTest {
    // RFC 6238 appendix B: the SHA-1 seed "12345678901234567890"; 6-digit codes are the last 6 digits of the 8-digit ones.
    private static final String SECRET = Totp.base32("12345678901234567890".getBytes(StandardCharsets.US_ASCII));

    @Test
    void matchesTheRfcTestVectors() {
        assertThat(SECRET).isEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        assertThat(Totp.code(SECRET, Totp.step(59))).isEqualTo("287082");
        assertThat(Totp.code(SECRET, Totp.step(1111111109))).isEqualTo("081804");
        assertThat(Totp.code(SECRET, Totp.step(2000000000))).isEqualTo("279037");
    }

    @Test
    void acceptsOneStepOfDriftAndRefusesReplays() {
        long now = 1111111109;
        String previous = Totp.code(SECRET, Totp.step(now) - 1);
        assertThat(Totp.verify(SECRET, previous, now, null)).isEqualTo(Totp.step(now) - 1);
        assertThat(Totp.verify(SECRET, Totp.code(SECRET, Totp.step(now) - 2), now, null)).isEqualTo(-1);
        assertThat(Totp.verify(SECRET, previous, now, Totp.step(now) - 1)).isEqualTo(-1);
        assertThat(Totp.verify(SECRET, "12a456", now, null)).isEqualTo(-1);
        assertThat(Totp.base32Decode(Totp.newSecret())).hasSize(20);
    }
}
