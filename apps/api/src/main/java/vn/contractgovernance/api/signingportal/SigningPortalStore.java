package vn.contractgovernance.api.signingportal;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import vn.contractgovernance.api.shared.ApiException;

@Component
final class SigningPortalStore {
    record Invitation(UUID id, UUID contractId, UUID revisionId, UUID artifactId, String artifactHash, String sourceHash,
                      String recipientHash, UUID issuedBy, UUID portalActorId, String createFingerprint,
                      String confirmationMac, int attempts, int version, Instant createdAt, Instant expiresAt,
                      Instant redeemedAt, Instant revokedAt, UUID revokeKey, String revokeFingerprint,
                      Instant submittedAt, UUID submissionKey, String submissionHash, UUID evidenceFileId) {
        String status(Instant now) {
            if (revokedAt != null) return "REVOKED";
            if (submittedAt != null) return "SUBMITTED";
            if (!now.isBefore(expiresAt)) return "EXPIRED";
            if (attempts >= 5) return "LOCKED";
            return redeemedAt == null ? "ISSUED" : "REDEEMED";
        }
    }

    record Session(UUID invitationId, Instant expiresAt) {}

    private final JdbcTemplate jdbc;
    SigningPortalStore(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    Optional<Invitation> byToken(String tokenHash) {
        return jdbc.query("select * from cg_signing_invitation where token_hash=?", SigningPortalStore::map, tokenHash).stream().findFirst();
    }

    Optional<Invitation> byCreate(UUID actorId, UUID key) {
        return jdbc.query("select * from cg_signing_invitation where issued_by=? and create_key=?", SigningPortalStore::map,
                actorId, key).stream().findFirst();
    }

    Invitation lock(UUID id) {
        return jdbc.query("select * from cg_signing_invitation where id=? for update", SigningPortalStore::map,
                id).stream().findFirst().orElseThrow(() -> ApiException.of("NOT_FOUND", "Không tìm thấy lời mời."));
    }

    Invitation invitation(UUID id) {
        return jdbc.query("select * from cg_signing_invitation where id=?", SigningPortalStore::map,
                id).stream().findFirst().orElseThrow(() -> ApiException.of("UNAUTHENTICATED", "Phiên ký không hợp lệ hoặc đã hết hạn."));
    }

    List<Invitation> list(UUID contractId) {
        return jdbc.query("""
                select * from cg_signing_invitation where contract_id=?
                order by created_at desc,id desc limit 50
                """, SigningPortalStore::map, contractId);
    }

    boolean hasLiveInvitation(UUID contractId, Instant now) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from cg_signing_invitation where contract_id=? and expires_at>? and revoked_at is null
                    and attempts<5 and submitted_at is null)
                """, Boolean.class, contractId, timestamp(now)));
    }

    void arbitrateCreate(UUID actor, UUID key) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("select pg_try_advisory_xact_lock(hashtextextended(?,0))",
                Boolean.class, "signing-invitation:" + actor + ":" + key))) {
            throw ApiException.of("IDEMPOTENCY_IN_PROGRESS", "Yêu cầu tạo lời mời đang được xử lý.");
        }
    }

    Invitation create(UUID contractId, SigningPortalSource.Binding source, UUID actor, UUID key, String fingerprint,
            UUID id, String tokenHash, String confirmationMac, Instant now, Instant expiry) {
        jdbc.update("""
                insert into cg_signing_invitation(id,contract_id,approved_revision_id,artifact_id,artifact_hash,source_hash,
                    recipient_binding_hash,issued_by,portal_actor_id,create_key,create_fingerprint,token_hash,
                    confirmation_mac,created_at,expires_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """, id, contractId, source.revisionId(), source.artifactId(), source.artifactHash(), source.sourceHash(),
                source.recipientHash(), actor, UUID.randomUUID(), key, fingerprint, tokenHash, confirmationMac,
                timestamp(now), timestamp(expiry));
        return lock(id);
    }

    void failedAttempt(Invitation invite, Instant now) {
        jdbc.update("update cg_signing_invitation set attempts=attempts+1, version=version+1 where id=?", invite.id());
        if (invite.attempts() == 4) record(invite, "LOCKED", invite.portalActorId(), now, null);
    }

    void redeem(Invitation invite, String sessionHash, Instant now, Instant expiry) {
        jdbc.update("update cg_signing_invitation set redeemed_at=?, version=version+1 where id=?", timestamp(now), invite.id());
        jdbc.update("insert into cg_signing_portal_session(invitation_id,session_hash,expires_at) values(?,?,?)",
                invite.id(), sessionHash, timestamp(expiry));
        record(invite, "REDEEMED", invite.portalActorId(), now, null);
    }

    Optional<Session> session(String sessionHash) {
        return jdbc.query("select invitation_id,expires_at from cg_signing_portal_session where session_hash=?",
                (rs, rowNum) -> new Session(uuid(rs, "invitation_id"), instant(rs, "expires_at")), sessionHash).stream().findFirst();
    }

    Invitation revoke(Invitation invite, UUID key, String fingerprint, String reason, UUID actor, Instant now) {
        jdbc.update("""
                update cg_signing_invitation set revoked_at=?, revoke_key=?, revoke_fingerprint=?, revoke_reason=?,
                    version=version+1 where id=?
                """, timestamp(now), key, fingerprint, reason, invite.id());
        jdbc.update("delete from cg_signing_portal_session where invitation_id=?", invite.id());
        record(invite, "REVOKED", actor, now, null);
        return lock(invite.id());
    }

    Invitation submit(Invitation invite, UUID key, String hash, UUID file, Instant now) {
        jdbc.update("""
                update cg_signing_invitation set submitted_at=?, submission_key=?, submission_hash=?, evidence_file_id=?,
                    version=version+1 where id=?
                """, timestamp(now), key, hash, file, invite.id());
        record(invite, "SUBMITTED", invite.portalActorId(), now, file);
        return lock(invite.id());
    }

    boolean acceptExchange(String bucketHash, Instant start) {
        return jdbc.query("""
                insert into cg_signing_portal_rate(bucket_hash,bucket_start,attempts) values(?,?,1)
                on conflict(bucket_hash,bucket_start) do update set attempts=cg_signing_portal_rate.attempts+1
                where cg_signing_portal_rate.attempts<25 returning attempts
                """, (rs, rowNum) -> rs.getInt(1), bucketHash, timestamp(start)).stream().findFirst().isPresent();
    }

    void record(Invitation invite, String kind, UUID actor, Instant now, UUID file) {
        jdbc.update("""
                insert into cg_signing_portal_event(invitation_id,kind,actor_id,recorded_at,evidence_file_id)
                values(?,?,?,?,?)
                """, invite.id(), kind, actor, timestamp(now), file);
    }

    void purgeAccessState(Instant now) {
        jdbc.update("delete from cg_signing_portal_session where expires_at<=?", timestamp(now));
        jdbc.update("delete from cg_signing_portal_rate where bucket_start<?", timestamp(now.minusSeconds(900)));
    }

    private static Invitation map(ResultSet rs, int rowNum) throws SQLException {
        return new Invitation(uuid(rs, "id"), uuid(rs, "contract_id"), uuid(rs, "approved_revision_id"),
                uuid(rs, "artifact_id"), rs.getString("artifact_hash"), rs.getString("source_hash"),
                rs.getString("recipient_binding_hash"), uuid(rs, "issued_by"), uuid(rs, "portal_actor_id"),
                rs.getString("create_fingerprint"), rs.getString("confirmation_mac"), rs.getInt("attempts"),
                rs.getInt("version"), instant(rs, "created_at"), instant(rs, "expires_at"), instant(rs, "redeemed_at"),
                instant(rs, "revoked_at"), uuid(rs, "revoke_key"), rs.getString("revoke_fingerprint"),
                instant(rs, "submitted_at"), uuid(rs, "submission_key"), rs.getString("submission_hash"), uuid(rs, "evidence_file_id"));
    }

    private static UUID uuid(ResultSet rs, String column) throws SQLException { return rs.getObject(column, UUID.class); }
    private static Timestamp timestamp(Instant instant) { return Timestamp.from(instant); }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
