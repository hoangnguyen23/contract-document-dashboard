package vn.documentarchive.live;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.Role;

/**
 * Pushes changes to the people who have the app open, so a document a supervisor sends back shows up on the staff's
 * screen at once, and tells everyone which colleagues are looking at the same dossier. Events only say what changed
 * (as the audit log records it); the browser then reloads what it shows through the normal, access-checked API.
 * People only hear about their own branch (admins about every branch). Nothing here is stored.
 */
@Service
public class LiveEvents {
    private static final Logger LOG = LoggerFactory.getLogger(LiveEvents.class);
    /** Actions that change nothing anyone else is looking at. */
    private static final Set<String> QUIET = Set.of("DOCUMENT_VIEWED", "DOCUMENT_DOWNLOADED", "LOGIN", "LOGIN_FAILED", "LOGOUT",
            "AUDIT_VERIFIED", "AUDIT_EXPORTED", "DOCUMENTS_EXPORTED", "DOSSIER_EXPORTED", "SEAL_VERIFIED", "PASSWORD_CHANGED",
            "TWO_FACTOR_ENABLED", "TWO_FACTOR_DISABLED", "TWO_FACTOR_RESET", "PASSWORD_RESET", "DOSSIER_SEAL_VERIFIED",
            "AI_EVALUATION_STARTED");
    /** Targets that belong to no branch: their changes are seen by everyone. */
    private static final Set<String> SHARED = Set.of("BRANCH", "DOCUMENT_TYPE", "DOSSIER_TYPE", "ABBREVIATION");
    /** Other targets that are not documents or dossiers, with the query that finds their branch. */
    private static final Map<String, String> BRANCH_OF = Map.of(
            "CUSTOMER", "select branch_id from customers where id = ?::uuid",
            "USER", "select branch_id from users where id = ?::uuid",
            "ACCESS_ALERT", "select branch_id from access_alerts where id = ?::uuid",
            "STORAGE_LOCATION", "select branch_id from storage_locations where id = ?::uuid");

    public record Change(String action, String targetType, String targetId, UUID dossierId, UUID documentId, UUID branchId,
                         String username, String displayName, String detail, Instant at) {}
    public record Viewer(UUID userId, String username, String displayName, Role role, boolean onDocument) {}
    public record Presence(UUID dossierId, List<Viewer> viewers) {}

    private static final class Client {
        final String id;
        final SseEmitter emitter;
        final UUID userId;
        final String username;
        final String displayName;
        final Role role;
        final UUID branchId;
        final String tokenDigest;
        volatile UUID dossierId;
        volatile UUID dossierBranch;
        volatile UUID documentId;

        Client(String id, SseEmitter emitter, Actor actor, String tokenDigest) {
            this.id = id;
            this.emitter = emitter;
            this.userId = actor.id();
            this.username = actor.username();
            this.displayName = actor.displayName();
            this.role = actor.role();
            this.branchId = actor.branchId();
            this.tokenDigest = tokenDigest;
        }

        boolean sees(UUID branch) {
            return role == Role.ADMIN || branch == null || branch.equals(branchId);
        }

        /** A change with no branch reaches everyone only when it is about a shared catalog; anything else only admins. */
        boolean sees(UUID branch, String targetType) {
            if (branch == null && !SHARED.contains(targetType)) return role == Role.ADMIN;
            return sees(branch);
        }
    }

    private final Map<String, Client> clients = new ConcurrentHashMap<>();
    /** One thread sends everything, so events reach each browser in order and a slow one never holds up a request. */
    private final ExecutorService sender = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "live-events");
        thread.setDaemon(true);
        return thread;
    });
    private final JdbcClient jdbc;
    private final long idleSeconds;

    public LiveEvents(JdbcClient jdbc, @Value("${archive.idle-minutes:30}") int idleMinutes) {
        this.jdbc = jdbc;
        this.idleSeconds = idleMinutes * 60L;
    }

    /** Opens the event stream of one browser tab. The first event, "hello", gives the tab its connection id. */
    public SseEmitter connect(Actor actor, String tokenDigest) {
        // No timeout: the stream lives as long as the tab and its session; pings below find closed or expired ones.
        SseEmitter emitter = new SseEmitter(0L);
        String id = UUID.randomUUID().toString();
        Client client = new Client(id, emitter, actor, tokenDigest);
        clients.put(id, client);
        Runnable gone = () -> drop(id);
        emitter.onCompletion(gone);
        emitter.onTimeout(gone);
        emitter.onError(e -> gone.run());
        sender.submit(() -> send(client, "hello", Map.of("connectionId", id, "at", Instant.now())));
        return emitter;
    }

    /** Called for every audit entry; delivered once the change is committed, so nobody reloads data that is not there yet. */
    public void changed(String action, String targetType, Object targetId, String username, String displayName, String detail,
                        UUID actorBranch) {
        if (QUIET.contains(action) || clients.isEmpty()) return;
        Runnable publish = () -> sender.submit(() -> deliver(action, targetType, targetId == null ? null : targetId.toString(),
                username, displayName, detail, actorBranch));
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() { publish.run(); }
            });
        } else {
            publish.run();
        }
    }

    private void deliver(String action, String targetType, String targetId, String username, String displayName, String detail,
                         UUID actorBranch) {
        UUID dossier = null, document = null, branch = actorBranch;
        try {
            if ("DOCUMENT".equals(targetType) && targetId != null) {
                var row = jdbc.sql("select doc.id, d.id, d.branch_id from documents doc join dossiers d on d.id = doc.dossier_id where doc.id = ?::uuid")
                        .param(targetId).query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                                rs.getObject(3, UUID.class)}).optional().orElse(null);
                if (row != null) { document = row[0]; dossier = row[1]; branch = row[2]; }
            } else if ("DOSSIER".equals(targetType) && targetId != null) {
                dossier = UUID.fromString(targetId);
                branch = jdbc.sql("select branch_id from dossiers where id = ?").param(dossier).query(UUID.class).optional().orElse(actorBranch);
            } else if (targetType != null && BRANCH_OF.containsKey(targetType) && targetId != null) {
                // An admin (no branch) changing a customer or user of a branch must not tell the other branches about it.
                branch = jdbc.sql(BRANCH_OF.get(targetType)).param(targetId).query(UUID.class).optional().orElse(null);
            }
        } catch (RuntimeException ex) {
            LOG.debug("Live event target not found: {}", ex.toString());
        }
        var change = new Change(action, targetType, targetId, dossier, document, branch, username, displayName, detail, Instant.now());
        for (Client client : clients.values()) if (client.sees(branch, targetType)) send(client, "change", change);
    }

    /** What a tab is showing now: a dossier (and a document in it), or nothing. Returns who else is on that dossier. */
    public Presence look(Actor actor, String connectionId, UUID dossierId, UUID dossierBranch, UUID documentId) {
        Client client = clients.get(connectionId == null ? "" : connectionId);
        if (client == null || !client.userId.equals(actor.id())) return new Presence(dossierId, dossierId == null ? List.of() : viewers(dossierId));
        UUID before = client.dossierId;
        UUID beforeBranch = client.dossierBranch;
        client.dossierId = dossierId;
        client.dossierBranch = dossierBranch;
        client.documentId = dossierId == null ? null : documentId;
        sender.submit(() -> {
            if (before != null && !before.equals(dossierId)) announce(before, beforeBranch);
            if (dossierId != null) announce(dossierId, dossierBranch);
        });
        return new Presence(dossierId, dossierId == null ? List.of() : viewers(dossierId));
    }

    /** The people with this dossier open, one entry per person, the one on a document first. */
    public List<Viewer> viewers(UUID dossierId) {
        Map<UUID, Viewer> byUser = new LinkedHashMap<>();
        for (Client c : clients.values()) {
            if (!dossierId.equals(c.dossierId)) continue;
            Viewer v = new Viewer(c.userId, c.username, c.displayName, c.role, c.documentId != null);
            byUser.merge(c.userId, v, (a, b) -> a.onDocument() ? a : b);
        }
        var list = new ArrayList<>(byUser.values());
        list.sort(Comparator.comparing(Viewer::displayName));
        return list;
    }

    private void announce(UUID dossierId, UUID branch) {
        var presence = new Presence(dossierId, viewers(dossierId));
        for (Client client : clients.values()) if (client.sees(branch)) send(client, "presence", presence);
    }

    public int connections() {
        return clients.size();
    }

    /**
     * Every 25 seconds: a comment line keeps proxies from closing quiet streams and reveals tabs that went away, and
     * streams whose session ended (signed out, idle, expired) are closed so a forgotten tab stops receiving events.
     */
    @Scheduled(fixedDelay = 25_000, initialDelay = 25_000)
    void heartbeat() {
        if (clients.isEmpty()) return;
        var digests = clients.values().stream().map(c -> c.tokenDigest).distinct().toArray(String[]::new);
        Set<String> alive;
        try {
            alive = Set.copyOf(jdbc.sql("""
                    select token_digest from sessions where token_digest = any(?) and expires_at > now()
                      and user_id is not null and last_seen_at > now() - ?::interval""")
                    .params(digests, idleSeconds + " seconds").query(String.class).list());
        } catch (RuntimeException ex) {
            LOG.debug("Live heartbeat could not check sessions: {}", ex.toString());
            return;
        }
        sender.submit(() -> {
            for (Client client : List.copyOf(clients.values())) {
                if (!alive.contains(client.tokenDigest)) {
                    send(client, "signed-out", Map.of("at", Instant.now()));
                    client.emitter.complete();
                    drop(client.id);
                } else {
                    try {
                        client.emitter.send(SseEmitter.event().comment("ping"));
                    } catch (IOException | IllegalStateException ex) {
                        drop(client.id);
                    }
                }
            }
        });
    }

    private void send(Client client, String name, Object data) {
        try {
            client.emitter.send(SseEmitter.event().name(name).data(data, MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException ex) {
            drop(client.id);
        }
    }

    private void drop(String id) {
        Client client = clients.remove(id);
        if (client != null && client.dossierId != null) {
            UUID dossier = client.dossierId, branch = client.dossierBranch;
            sender.submit(() -> announce(dossier, branch));
        }
    }
}
