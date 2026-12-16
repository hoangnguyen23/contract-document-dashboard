package vn.documentarchive.live;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vn.documentarchive.auth.SessionFilter;
import vn.documentarchive.auth.SessionService;
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;

/** The live event stream of a browser tab, and "who is looking at this dossier". */
@RestController
@RequestMapping("/api/v1/live")
class LiveController {
    record Look(String connectionId, UUID dossierId, UUID documentId) {}

    private final LiveEvents live;
    private final JdbcClient jdbc;
    private final AccessGrants access;

    LiveController(LiveEvents live, JdbcClient jdbc, AccessGrants access) {
        this.live = live;
        this.jdbc = jdbc;
        this.access = access;
    }

    @GetMapping(produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    SseEmitter stream(Actor actor, HttpServletRequest request, HttpServletResponse response) {
        // Tells nginx and other proxies to pass events on at once instead of collecting them.
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader("Cache-Control", "no-store");
        var session = (SessionService.Session) request.getAttribute(SessionFilter.SESSION);
        return live.connect(actor, session.tokenDigest());
    }

    /** Reports what this tab shows; opening a dossier is not logged here (the documents opened in it are). */
    @PostMapping("/presence")
    LiveEvents.Presence look(Actor actor, @RequestBody Look body) {
        UUID branch = null;
        if (body.dossierId() != null) {
            branch = branchOf(body.dossierId());
            access.requireRead(actor, branch, body.dossierId());
        }
        return live.look(actor, body.connectionId(), body.dossierId(), branch, body.documentId());
    }

    @GetMapping("/presence")
    LiveEvents.Presence viewers(Actor actor, @RequestParam UUID dossierId) {
        access.requireRead(actor, branchOf(dossierId), dossierId);
        return new LiveEvents.Presence(dossierId, live.viewers(dossierId));
    }

    private UUID branchOf(UUID dossierId) {
        return jdbc.sql("select branch_id from dossiers where id = ?").param(dossierId).query(UUID.class).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
    }
}
