package vn.contractgovernance.api.signingportal;

import java.io.IOException;
import java.util.Set;
import java.util.regex.Pattern;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;
import vn.contractgovernance.api.shared.ApiException;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
final class SigningPortalTransportFilter extends OncePerRequestFilter {
    private static final String NAMESPACE = "/api/signing-portal";
    static final String PORTAL = NAMESPACE + "/v1";
    private static final Pattern STAFF = Pattern.compile("/api/v1/contracts/[^/]+/signing-invitations(?:/[^/]+/commands)?");
    private static final Set<String> ROUTES = Set.of(
            "POST " + PORTAL + "/exchange",
            "GET " + PORTAL + "/request",
            "GET " + PORTAL + "/artifact",
            "GET " + PORTAL + "/status",
            "GET " + PORTAL + "/digital-signing",
            "POST " + PORTAL + "/digital-signing",
            "POST " + PORTAL + "/handwritten-evidence");

    private final SigningPortalCredentials credentials;
    private final HandlerExceptionResolver resolver;

    SigningPortalTransportFilter(SigningPortalCredentials credentials,
            @Qualifier("handlerExceptionResolver") HandlerExceptionResolver resolver) {
        this.credentials = credentials;
        this.resolver = resolver;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = path(request);
        return !isPortalPath(path) && !STAFF.matcher(path).matches();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = path(request);
        privateHeaders(response);
        try {
            credentials.requireTransport(request.isSecure());
            if (isPortalPath(path) && !ROUTES.contains(request.getMethod() + " " + path)) {
                throw ApiException.of("NOT_FOUND", "Không tìm thấy tài nguyên.");
            }
            if (request.getMethod().equals("POST")) credentials.requireOrigin(request.getHeader(HttpHeaders.ORIGIN));
        } catch (ApiException failure) {
            resolver.resolveException(request, response, null, failure);
            return;
        }
        chain.doFilter(request, response);
    }

    static void privateHeaders(HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }

    private static boolean isPortalPath(String path) { return path.equals(NAMESPACE) || path.startsWith(NAMESPACE + "/"); }
    private static String path(HttpServletRequest request) {
        return request.getRequestURI().substring(request.getContextPath().length());
    }
}
