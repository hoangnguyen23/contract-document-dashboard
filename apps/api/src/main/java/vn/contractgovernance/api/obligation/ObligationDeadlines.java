package vn.contractgovernance.api.obligation;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import vn.contractgovernance.api.shared.JsonSupport;

/** Database deadlines and unique breach events survive restarts. The cursor only provides fairness. */
@Component
public class ObligationDeadlines {
    private static final Logger log = LoggerFactory.getLogger(ObligationDeadlines.class);
    private static final int PAGE_SIZE = 50;
    // V011 indexes canonical UTC timestamps (fixed-width milliseconds) and the duty ID.
    private static final String DUE = """
            select d.id, d.body->>'currentDueAt' as due
            from cg_entity d
            where d.entity_type='Obligation'
              and d.body->>'state' not in ('CLOSED','CANCELLED')
              and (d.body->>'currentDueAt') <= ?
              and not exists (
                  select 1 from cg_lifecycle_obligation_breach b
                  where b.obligation_id=d.id and b.due_revision=(d.body->>'dueRevision')::integer
              )
            """;
    private static final String AFTER = " and ((d.body->>'currentDueAt'), d.id) > (?, ?) ";
    private static final String ORDER = " order by (d.body->>'currentDueAt'), d.id limit ?";

    private record Due(UUID id, String at) {}

    private final DutyEvidence evidence;
    private final LifecycleObligations lifecycle;
    private final TransactionTemplate tx;
    private Due cursor;
    private Instant through;

    public ObligationDeadlines(DutyEvidence evidence, LifecycleObligations lifecycle,
            PlatformTransactionManager manager) {
        this.evidence = evidence;
        this.lifecycle = lifecycle;
        this.tx = new TransactionTemplate(manager);
    }

    @Scheduled(fixedDelayString = "${cg.obligation-poll-ms:15000}")
    public void poll() {
        // Freeze the upper bound for one sweep. Even a full page of failing rows must not
        // prevent progress, and a continuous stream of new deadlines must not prevent retries.
        if (cursor == null) through = evidence.clock.instant();
        var page = candidates(cursor, through);
        if (page.isEmpty() && cursor != null) {
            cursor = null;
            through = evidence.clock.instant();
            page = candidates(null, through);
        }
        for (var candidate : page) {
            try {
                // Re-read the operative revision and check strict now > due under the parent locks.
                tx.executeWithoutResult(status ->
                        lifecycle.synchronizeBreach(evidence.lock("Obligation", candidate.id())));
            } catch (RuntimeException failure) {
                log.warn("Obligation deadline processing deferred for opaque duty {} ({})",
                        candidate.id(), failure.getClass().getSimpleName());
            }
        }
        cursor = page.size() == PAGE_SIZE ? page.getLast() : null;
    }

    private List<Due> candidates(Due after, Instant cutoff) {
        var upper = JsonSupport.timestamp(cutoff);
        Object[] args = after == null
                ? new Object[]{upper, PAGE_SIZE}
                : new Object[]{upper, after.at(), after.id(), PAGE_SIZE};
        return evidence.store.jdbc().query(DUE + (after == null ? "" : AFTER) + ORDER,
                (rs, row) -> new Due(rs.getObject("id", UUID.class), rs.getString("due")), args);
    }
}
