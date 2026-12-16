package vn.documentarchive.common;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Read access beyond the user's own branch: an approved, unexpired grant for one dossier lets its holder view that
 * dossier and its documents (including the shared legal papers linked into it), never change them.
 */
@Service
public class AccessGrants {
    private static final String ACTIVE = "g.requester_id = ? and g.status = 'APPROVED' and g.expires_at > now()";

    private final JdbcClient jdbc;

    public AccessGrants(JdbcClient jdbc) { this.jdbc = jdbc; }

    public boolean hasGrant(Actor actor, UUID dossierId) {
        if (actor == null || dossierId == null) return false;
        return jdbc.sql("select count(*) from access_grants g where " + ACTIVE + " and g.dossier_id = ?")
                .params(actor.id(), dossierId).query(Long.class).single() > 0;
    }

    /** Own branch, or a grant for the dossier. Outside both, "not found" as for any other branch. */
    public void requireRead(Actor actor, UUID branchId, UUID dossierId) {
        if (actor.canAccessBranch(branchId) || hasGrant(actor, dossierId)) return;
        actor.requireBranch(branchId);
    }

    /** Own branch, a grant for the document's dossier, or a grant for a dossier the document is linked into. */
    public void requireReadDocument(Actor actor, UUID branchId, UUID dossierId, UUID documentId) {
        if (actor.canAccessBranch(branchId) || hasGrant(actor, dossierId)) return;
        long linked = jdbc.sql("select count(*) from access_grants g join dossier_document_links l on l.dossier_id = g.dossier_id where "
                + ACTIVE + " and l.document_id = ?").params(actor.id(), documentId).query(Long.class).single();
        if (linked == 0) actor.requireBranch(branchId);
    }
}
