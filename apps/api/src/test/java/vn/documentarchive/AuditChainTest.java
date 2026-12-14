package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class AuditChainTest extends ApiTest {

    @Test
    void theLogIsAppendOnlyAndTamperingIsDetected() {
        var admin = as("t.admin");
        admin.get("/api/v1/audit-logs/verify").expect(200);
        as("t.supervisor").get("/api/v1/audit-logs/verify").expect(403);

        var ok = admin.get("/api/v1/audit-logs/verify").expect(200).json();
        assertThat(ok.path("intact").asBoolean()).isTrue();
        assertThat(ok.path("entries").asLong()).isGreaterThan(1);
        assertThat(ok.path("lastHash").asString()).hasSize(64);
        long anchor = ok.path("lastChainNo").asLong();
        String anchorHash = ok.path("lastHash").asString();
        assertThat(admin.get("/api/v1/audit-logs/verify?anchorNo=" + anchor + "&anchorHash=" + anchorHash).expect(200).json()
                .path("anchorMatches").asBoolean()).isTrue();
        var wrongAnchor = admin.get("/api/v1/audit-logs/verify?anchorNo=" + anchor + "&anchorHash=" + "0".repeat(64)).expect(200).json();
        assertThat(wrongAnchor.path("intact").asBoolean()).isFalse();
        assertThat(wrongAnchor.path("anchorMatches").asBoolean()).isFalse();

        // The application role cannot change or remove entries.
        assertThatThrownBy(() -> jdbc.sql("update audit_logs set detail = 'x' where chain_no = 1").update())
                .rootCause().hasMessageContaining("chỉ được ghi thêm");
        assertThatThrownBy(() -> jdbc.sql("delete from audit_logs where chain_no = 1").update())
                .rootCause().hasMessageContaining("chỉ được ghi thêm");

        // Someone who switches the protection off and edits an entry is still caught.
        long target = jdbc.sql("select chain_no from audit_logs where action = 'LOGIN' order by chain_no limit 1")
                .query(Long.class).single();
        String original = jdbc.sql("select detail from audit_logs where chain_no = ?").param(target).query(String.class).optional().orElse(null);
        jdbc.sql("create table audit_removed_test (like audit_logs)").update();
        try {
            jdbc.sql("alter table audit_logs disable trigger audit_logs_append_only").update();
            jdbc.sql("update audit_logs set detail = 'đã sửa' where chain_no = ?").param(target).update();
            var changed = admin.get("/api/v1/audit-logs/verify").expect(200).json();
            assertThat(changed.path("intact").asBoolean()).isFalse();
            assertThat(changed.path("firstBreak").path("chainNo").asLong()).isEqualTo(target);
            assertThat(changed.path("firstBreak").path("reason").asString()).contains("bị sửa");

            jdbc.sql("update audit_logs set detail = ? where chain_no = ?").params(original, target).update();
            jdbc.sql("insert into audit_removed_test select * from audit_logs where chain_no = ?").param(target).update();
            jdbc.sql("delete from audit_logs where chain_no = ?").param(target).update();
            var missing = admin.get("/api/v1/audit-logs/verify").expect(200).json();
            assertThat(missing.path("firstBreak").path("chainNo").asLong()).isEqualTo(target + 1);
            assertThat(missing.path("firstBreak").path("reason").asString()).contains("bị xóa");
        } finally {
            jdbc.sql("alter table audit_logs disable trigger audit_logs_chain").update();
            jdbc.sql("insert into audit_logs select * from audit_removed_test r where not exists (select 1 from audit_logs where chain_no = r.chain_no)")
                    .update();
            jdbc.sql("alter table audit_logs enable trigger audit_logs_chain").update();
            jdbc.sql("alter table audit_logs enable trigger audit_logs_append_only").update();
            jdbc.sql("drop table audit_removed_test").update();
        }
        assertThat(admin.get("/api/v1/audit-logs/verify").expect(200).json().path("intact").asBoolean()).isTrue();
    }
}
