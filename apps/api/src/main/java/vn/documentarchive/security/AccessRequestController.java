package vn.documentarchive.security;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Text;

/**
 * Requests for temporary, read-only access to a dossier of another branch, e.g. a customer served at another branch
 * or an internal check. The dossier's branch supervisor (or an admin) decides; access ends by itself after the hours
 * granted, or earlier when revoked.
 */
@RestController
@RequestMapping("/api/v1/access-requests")
public class AccessRequestController {
    public record AccessRequest(UUID id, UUID dossierId, String dossierCode, String dossierTitle, String customerName,
                                String dossierBranchCode, UUID requesterId, String requesterName, String requesterBranchCode,
                                String reason, int hours, String status, boolean active, String decidedByName, Instant decidedAt,
                                String decisionNote, Instant expiresAt, Instant createdAt) {}
    record NewRequest(String dossierCode, String reason, Integer hours) {}
    record Decision(Boolean approve, String note) {}

    private static final String SELECT = """
            select g.id, d.id, d.code, d.title, c.name, db.code, g.requester_id, ru.display_name, rb.code, g.reason, g.hours,
              g.status, g.status = 'APPROVED' and g.expires_at > now(), du.display_name, g.decided_at, g.decision_note,
              g.expires_at, g.created_at
            from access_grants g join dossiers d on d.id = g.dossier_id join customers c on c.id = d.customer_id
              join branches db on db.id = d.branch_id join users ru on ru.id = g.requester_id
              left join branches rb on rb.id = ru.branch_id left join users du on du.id = g.decided_by""";

    private final JdbcClient jdbc;
    private final AuditService audit;

    public AccessRequestController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    /** Asks for access to a dossier by its exact code, which the person learns from the customer or a colleague. */
    @PostMapping
    @Transactional
    AccessRequest request(Actor actor, @RequestBody NewRequest body) {
        if (actor.isAdmin()) throw ApiException.badRequest("dossierCode", "Quản trị viên đã xem được mọi chi nhánh.");
        String code = Text.required(body.dossierCode(), "dossierCode", 40, "Mã hồ sơ").toUpperCase();
        String reason = Text.required(body.reason(), "reason", 500, "Lý do");
        if (reason.length() < 10) throw ApiException.badRequest("reason", "Hãy ghi rõ lý do (ít nhất 10 ký tự) để người duyệt đánh giá.");
        int hours = body.hours() == null ? 8 : body.hours();
        if (hours < 1 || hours > 72) throw ApiException.badRequest("hours", "Thời hạn từ 1 đến 72 giờ.");
        var dossier = jdbc.sql("select id, branch_id, kind from dossiers where code = ?").param(code)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ có mã " + code + "."));
        if (actor.canAccessBranch((UUID) dossier[1])) throw ApiException.badRequest("dossierCode", "Hồ sơ này thuộc chi nhánh của bạn, bạn đã xem được.");
        if ("LEGAL".equals(dossier[2])) throw ApiException.badRequest("dossierCode", "Hãy xin quyền xem hồ sơ nghiệp vụ; giấy tờ pháp lý liên kết sẽ xem được cùng hồ sơ.");
        long open = jdbc.sql("""
                select count(*) from access_grants where dossier_id = ? and requester_id = ?
                  and (status = 'PENDING' or (status = 'APPROVED' and expires_at > now()))""")
                .params(dossier[0], actor.id()).query(Long.class).single();
        if (open > 0) throw ApiException.conflict("ACCESS_ALREADY_REQUESTED", "Bạn đã có yêu cầu đang chờ hoặc quyền còn hiệu lực với hồ sơ này.");
        UUID id = jdbc.sql("insert into access_grants (dossier_id, requester_id, reason, hours) values (?, ?, ?, ?) returning id")
                .params(dossier[0], actor.id(), reason, hours).query(UUID.class).single();
        audit.record(actor, "ACCESS_REQUESTED", "DOSSIER", dossier[0], code + ", " + hours + " giờ – " + reason);
        return find(id);
    }

    /** "mine": my requests. "incoming": requests for dossiers of my branch (supervisors) or of every branch (admins). */
    @GetMapping
    List<AccessRequest> list(Actor actor, @RequestParam(defaultValue = "mine") String scope) {
        var where = new ArrayList<String>();
        var params = new ArrayList<Object>();
        if (scope.equals("incoming")) {
            actor.requireSupervisor();
            if (!actor.isAdmin()) { where.add("d.branch_id = ?"); params.add(actor.branchId()); }
        } else {
            where.add("g.requester_id = ?");
            params.add(actor.id());
        }
        where.add("g.created_at > now() - interval '90 days'");
        return jdbc.sql(SELECT + " where " + String.join(" and ", where)
                        + " order by g.status = 'PENDING' desc, (g.status = 'APPROVED' and g.expires_at > now()) desc, g.created_at desc limit 200")
                .params(params).query(this::map).list();
    }

    @PostMapping("/{id}/decide")
    @Transactional
    AccessRequest decide(Actor actor, @PathVariable UUID id, @RequestBody Decision body) {
        actor.requireSupervisor();
        AccessRequest current = forDecider(actor, id);
        if (current.requesterId().equals(actor.id())) throw ApiException.forbidden("Không tự duyệt yêu cầu của chính mình.");
        if (!current.status().equals("PENDING")) throw ApiException.conflict("ACCESS_DECIDED", "Yêu cầu này đã được xử lý.");
        boolean approve = Boolean.TRUE.equals(body.approve());
        String note = Text.optional(body.note(), "note", 500, "Ghi chú");
        if (!approve && note == null) throw ApiException.badRequest("note", "Hãy ghi lý do từ chối.");
        jdbc.sql("""
                update access_grants set status = ?, decided_by = ?, decided_at = now(), decision_note = ?,
                  expires_at = case when ? then now() + make_interval(hours => hours) end where id = ?""")
                .params(approve ? "APPROVED" : "REJECTED", actor.id(), note, approve, id).update();
        audit.record(actor, approve ? "ACCESS_APPROVED" : "ACCESS_REJECTED", "DOSSIER", current.dossierId(),
                current.dossierCode() + " cho " + current.requesterName() + (approve ? ", " + current.hours() + " giờ" : "")
                        + (note == null ? "" : " – " + note));
        return find(id);
    }

    /** Ends access before it expires: by the person who holds it, or by the dossier's branch supervisor or an admin. */
    @PostMapping("/{id}/revoke")
    @Transactional
    AccessRequest revoke(Actor actor, @PathVariable UUID id) {
        AccessRequest current = find(id);
        boolean own = current.requesterId().equals(actor.id());
        if (!own) {
            actor.requireSupervisor();
            forDecider(actor, id);
        }
        if (!current.active() && !current.status().equals("PENDING"))
            throw ApiException.conflict("ACCESS_NOT_ACTIVE", "Quyền này đã hết hiệu lực hoặc đã bị từ chối.");
        jdbc.sql("update access_grants set status = 'REVOKED', expires_at = least(coalesce(expires_at, now()), now()) where id = ?").param(id).update();
        audit.record(actor, "ACCESS_REVOKED", "DOSSIER", current.dossierId(), current.dossierCode() + " của " + current.requesterName());
        return find(id);
    }

    private AccessRequest forDecider(Actor actor, UUID id) {
        AccessRequest current = find(id);
        UUID branch = jdbc.sql("select branch_id from dossiers where id = ?").param(current.dossierId()).query(UUID.class).single();
        actor.requireBranch(branch);
        return current;
    }

    private AccessRequest find(UUID id) {
        return jdbc.sql(SELECT + " where g.id = ?").param(id).query(this::map).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy yêu cầu."));
    }

    private AccessRequest map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new AccessRequest(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
                rs.getString(5), rs.getString(6), rs.getObject(7, UUID.class), rs.getString(8), rs.getString(9), rs.getString(10),
                rs.getInt(11), rs.getString(12), rs.getBoolean(13), rs.getString(14), ts(rs, 15), rs.getString(16), ts(rs, 17),
                rs.getTimestamp(18).toInstant());
    }

    private static Instant ts(java.sql.ResultSet rs, int column) throws java.sql.SQLException {
        var value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
