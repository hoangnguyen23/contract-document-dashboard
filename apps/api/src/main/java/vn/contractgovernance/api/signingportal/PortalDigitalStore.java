package vn.contractgovernance.api.signingportal;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.contractgovernance.api.smartca.SmartCaPdfEnvelope;

@Repository
final class PortalDigitalStore {
    record Work(UUID invite, UUID key, UUID transaction, UUID document, UUID provider, String state, String hash,
                String digest, String pin, byte[] signer, byte[] issuer, byte[] prepared, int sourceSize, Instant created, Instant pollAfter) {}
    record View(UUID documentId, String state) {}

    private final JdbcTemplate jdbc;

    PortalDigitalStore(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    Optional<Work> get(UUID id) {
        return jdbc.query("select * from cg_portal_smartca_transaction where invitation_id=?", (rs, row) -> new Work(id,
                rs.getObject("request_key", UUID.class), rs.getObject("partner_transaction_id", UUID.class),
                rs.getObject("document_id", UUID.class), rs.getObject("provider_transaction_id", UUID.class), rs.getString("state"),
                rs.getString("source_hash"), rs.getString("signed_digest"), rs.getString("signer_key_hash"), rs.getBytes("signer_cert"),
                rs.getBytes("issuer_cert"), rs.getBytes("prepared_pdf"), rs.getInt("source_size"),
                rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("poll_after").toInstant()), id).stream().findFirst();
    }

    Optional<View> view(UUID id) {
        return jdbc.query("select document_id,state from cg_portal_smartca_transaction where invitation_id=?",
                (rs, row) -> new View(rs.getObject(1, UUID.class), rs.getString(2)), id).stream().findFirst();
    }

    Work reserve(UUID id, UUID key, String hash, Instant now) {
        jdbc.update("""
                insert into cg_portal_smartca_transaction(invitation_id,request_key,partner_transaction_id,document_id,
                       state,source_hash,created_at,updated_at,poll_after)
                values (?,?,?,?,'PREPARING',?,?,?,?)
                """, id, key, UUID.randomUUID(), UUID.randomUUID(), hash, time(now), time(now), time(now.plusSeconds(120)));
        return get(id).orElseThrow();
    }

    boolean stage(Work work, SmartCaPdfEnvelope.Prepared pdf, String pin, byte[] signer, byte[] issuer, Instant now) {
        return jdbc.update("""
                update cg_portal_smartca_transaction set state='STARTING', signed_digest=?, signer_key_hash=?,
                    signer_cert=?, issuer_cert=?, prepared_pdf=?, source_size=?, updated_at=?, poll_after=?
                where invitation_id=? and state='PREPARING'
                """, pdf.providerRequest().sha256(), pin, signer, issuer, pdf.pdf(), pdf.sourceLength(), time(now),
                time(now.plusSeconds(120)), work.invite()) == 1;
    }

    void waiting(Work work, UUID provider, Instant now) {
        jdbc.update("""
                update cg_portal_smartca_transaction set provider_transaction_id=?,state='WAITING',updated_at=?,poll_after=?
                where invitation_id=? and state in ('STARTING','UNKNOWN') and provider_transaction_id is null
                """, provider, time(now), time(now.plusSeconds(10)), work.invite());
    }

    boolean claimPoll(Work work, Instant now) {
        return jdbc.update("""
                update cg_portal_smartca_transaction set updated_at=?,poll_after=?
                where invitation_id=? and state in ('WAITING','UNKNOWN') and provider_transaction_id=? and poll_after<=?
                """, time(now), time(now.plusSeconds(30)), work.invite(), work.provider(), time(now)) == 1;
    }

    void conclude(Work work, String state, Instant now, boolean keepPrepared) {
        jdbc.update("""
                update cg_portal_smartca_transaction set state=?,updated_at=?,poll_after=?,
                    prepared_pdf=case when ? then prepared_pdf else null end
                where invitation_id=? and state in ('PREPARING','STARTING','WAITING','UNKNOWN')
                """, state, time(now), time(now.plusSeconds(10)), keepPrepared, work.invite());
    }

    void submitted(Work work, Instant signedAt, Instant now) {
        int count = jdbc.update("""
                update cg_portal_smartca_transaction set state='SUBMITTED',signed_at=?,updated_at=?,prepared_pdf=null
                where invitation_id=? and state in ('WAITING','UNKNOWN') and provider_transaction_id=?
                """, time(signedAt), time(now), work.invite(), work.provider());
        if (count != 1) throw new IllegalStateException("SmartCA transaction no longer owns the submission");
    }

    boolean blocksHandwriting(UUID invite) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from cg_portal_smartca_transaction where invitation_id=?
                    and state in ('PREPARING','STARTING','WAITING','UNKNOWN'))
                """, Boolean.class, invite));
    }

    Optional<Instant> signedAt(UUID invite) {
        return jdbc.query("select signed_at from cg_portal_smartca_transaction where invitation_id=? and state='SUBMITTED'",
                (rs, row) -> rs.getTimestamp(1).toInstant(), invite).stream().findFirst();
    }

    void expire(Instant now) {
        jdbc.update("""
                update cg_portal_smartca_transaction d set state='EXPIRED',updated_at=?,prepared_pdf=null
                from cg_signing_invitation i where i.id=d.invitation_id and d.state in ('PREPARING','STARTING','WAITING','UNKNOWN')
                    and (i.expires_at<=? or i.revoked_at is not null)
                """, time(now), time(now));
        jdbc.update("""
                update cg_portal_smartca_transaction set state=case when state='PREPARING' then 'REJECTED' else 'UNKNOWN' end,
                    updated_at=? where state in ('PREPARING','STARTING') and poll_after<=?
                """, time(now), time(now));
    }

    private static Timestamp time(Instant instant) { return Timestamp.from(instant); }
}
