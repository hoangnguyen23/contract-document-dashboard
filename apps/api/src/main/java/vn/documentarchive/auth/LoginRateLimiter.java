package vn.documentarchive.auth;

import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import vn.documentarchive.common.ApiException;

/** At most 5 failed logins per username and address in a rolling 15 minutes. */
@Component
class LoginRateLimiter {
    private record Window(Instant start, int failures) {}
    private static final int LIMIT = 5;
    private static final long WINDOW_SECONDS = 15 * 60;
    private final ConcurrentHashMap<String, Window> failures = new ConcurrentHashMap<>();

    void check(String key) {
        Window window = failures.get(key);
        if (window != null && window.start().plusSeconds(WINDOW_SECONDS).isAfter(Instant.now()) && window.failures() >= LIMIT)
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED",
                    "Đăng nhập sai quá nhiều lần. Hãy thử lại sau 15 phút.", null);
    }

    void failed(String key) {
        failures.compute(key, (k, w) -> w == null || w.start().plusSeconds(WINDOW_SECONDS).isBefore(Instant.now())
                ? new Window(Instant.now(), 1) : new Window(w.start(), w.failures() + 1));
    }

    void succeeded(String key) { failures.remove(key); }
}
