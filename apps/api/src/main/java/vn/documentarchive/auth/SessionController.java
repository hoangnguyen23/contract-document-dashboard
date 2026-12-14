package vn.documentarchive.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.AuditService;

@RestController
@RequestMapping("/api/v1/session")
public class SessionController {
    record LoginRequest(String username, String password, String code) {}
    record CodeRequest(String code) {}
    record DisableRequest(String password) {}
    record PasswordRequest(String currentPassword, String newPassword) {}

    private final SessionService sessions;
    private final AuditService audit;

    public SessionController(SessionService sessions, AuditService audit) {
        this.sessions = sessions;
        this.audit = audit;
    }

    @GetMapping
    Map<String, Object> current(HttpServletRequest request) {
        return sessions.representation(session(request));
    }

    @PostMapping("/login")
    Map<String, Object> login(@RequestBody LoginRequest body, HttpServletRequest request, HttpServletResponse response) {
        var issued = sessions.login(session(request), body.username(), body.password(), body.code(), request.getRemoteAddr());
        SessionFilter.setCookie(request, response, issued.token(), false);
        return sessions.representation(issued.session());
    }

    @PostMapping("/logout")
    ResponseEntity<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        Object actor = request.getAttribute(SessionFilter.ACTOR);
        if (actor instanceof Actor a) audit.record(a, "LOGOUT", "USER", a.id(), null);
        sessions.logout(session(request));
        SessionFilter.setCookie(request, response, "", true);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/password")
    ResponseEntity<Void> changePassword(Actor actor, @RequestBody PasswordRequest body) {
        sessions.changePassword(actor.id(), body.currentPassword(), body.newPassword());
        audit.record(actor, "PASSWORD_CHANGED", "USER", actor.id(), null);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/two-factor/setup")
    Map<String, String> setupTwoFactor(Actor actor) {
        return sessions.startTwoFactor(actor.id());
    }

    @PostMapping("/two-factor/enable")
    ResponseEntity<Void> enableTwoFactor(Actor actor, @RequestBody CodeRequest body) {
        sessions.enableTwoFactor(actor.id(), body.code());
        audit.record(actor, "TWO_FACTOR_ENABLED", "USER", actor.id(), null);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/two-factor/disable")
    ResponseEntity<Void> disableTwoFactor(Actor actor, @RequestBody DisableRequest body) {
        sessions.disableTwoFactor(actor.id(), body.password());
        audit.record(actor, "TWO_FACTOR_DISABLED", "USER", actor.id(), null);
        return ResponseEntity.noContent().build();
    }

    private static SessionService.Session session(HttpServletRequest request) {
        return (SessionService.Session) request.getAttribute(SessionFilter.SESSION);
    }
}
