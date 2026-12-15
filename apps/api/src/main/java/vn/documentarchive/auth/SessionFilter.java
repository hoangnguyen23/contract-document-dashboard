package vn.documentarchive.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.ErrorAdvice;

/** Resolves the session cookie, enforces CSRF on writes and exposes the signed-in {@link Actor}. */
@Component
public class SessionFilter extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(SessionFilter.class);
    public static final String COOKIE = "da-session";
    public static final String SESSION = "archive.session";
    public static final String ACTOR = "archive.actor";
    private final SessionService sessions;
    private final JsonMapper json;

    public SessionFilter(SessionService sessions, JsonMapper json) {
        this.sessions = sessions;
        this.json = json;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/v1/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        try {
            String path = request.getRequestURI();
            boolean bootstrap = path.equals("/api/v1/session") && request.getMethod().equals("GET");
            boolean login = path.equals("/api/v1/session/login") && request.getMethod().equals("POST");
            Optional<SessionService.Session> found = sessions.resolve(cookie(request));
            SessionService.Session session;
            if (found.isPresent()) {
                session = found.get();
            } else if (bootstrap) {
                var issued = sessions.issue(null);
                session = issued.session();
                setCookie(request, response, issued.token(), false);
            } else if (login) {
                throw new ApiException(HttpStatus.FORBIDDEN, "CSRF_INVALID", "Hãy tải lại trang rồi đăng nhập.", null);
            } else {
                throw ApiException.unauthenticated();
            }
            boolean safe = request.getMethod().equals("GET") || request.getMethod().equals("HEAD");
            if (!safe && !PasswordHash.tokenEquals(session.csrfToken(), request.getHeader("X-CSRF-Token")))
                throw new ApiException(HttpStatus.FORBIDDEN, "CSRF_INVALID", "CSRF token không hợp lệ. Hãy tải lại trang.", null);
            request.setAttribute(SESSION, session);
            if (session.userId() != null) {
                var user = sessions.user(session.userId()).filter(SessionService.SessionUser::active);
                if (user.isEmpty()) {
                    sessions.logout(session);
                    throw ApiException.unauthenticated();
                }
                var u = user.get();
                request.setAttribute(ACTOR, new Actor(u.id(), u.username(), u.displayName(), u.role(), u.branchId(),
                        request.getRemoteAddr()));
            } else if (!bootstrap && !login) {
                throw ApiException.unauthenticated();
            }
            chain.doFilter(request, response);
        } catch (ApiException ex) {
            write(request, response, ex);
        } catch (DataAccessException ex) {
            // The database cannot be reached while checking the session: answer in the usual shape, not a bare 500.
            LOG.warn("Session check failed for {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMostSpecificCause().toString());
            write(request, response, ErrorAdvice.databaseUnavailable());
        }
    }

    private void write(HttpServletRequest request, HttpServletResponse response, ApiException ex) throws IOException {
        if (response.isCommitted()) return;
        var problem = ErrorAdvice.problem(ex, request);
        response.setStatus(problem.getStatusCode().value());
        response.setContentType("application/problem+json;charset=UTF-8");
        response.getWriter().write(json.writeValueAsString(problem.getBody()));
    }

    static String cookie(HttpServletRequest request) {
        if (request.getCookies() == null) return null;
        for (Cookie cookie : request.getCookies()) if (cookie.getName().equals(COOKIE)) return cookie.getValue();
        return null;
    }

    static void setCookie(HttpServletRequest request, HttpServletResponse response, String value, boolean expire) {
        var cookie = ResponseCookie.from(COOKIE, value).secure(request.isSecure()).httpOnly(true).path("/").sameSite("Lax");
        if (expire) cookie.maxAge(0);
        response.addHeader("Set-Cookie", cookie.build().toString());
    }
}
