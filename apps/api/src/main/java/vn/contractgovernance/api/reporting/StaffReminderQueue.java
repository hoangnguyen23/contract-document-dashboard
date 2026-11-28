package vn.contractgovernance.api.reporting;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class StaffReminderQueue {
    record Delivery(UUID id, UUID userId) {}

    private static final String ELIGIBLE = """
        with work as (
            select r.branch_id, (s.value->>'reviewerId')::uuid as user_id,
                   case s.value->>'level' when 'L1' then 'CHECKER' when 'L2' then 'MANAGER' end as staff_role
            from cg_entity r
            join cg_entity t on t.id=(r.body->>'targetId')::uuid and t.branch_id=r.branch_id
                and t.entity_type=case r.body->>'targetKind'
                    when 'DOSSIER' then 'Dossier' when 'CHANGE' then 'Change' when 'CONTROL_REQUEST' then 'ControlRequest' end
                and t.body->>'roundId'=r.id::text and t.body->>'state'='IN_REVIEW'
            cross join lateral jsonb_array_elements(r.body->'steps') s
            where r.entity_type='Round' and r.body->>'state'='OPEN' and s.value->>'state'='PENDING'
                and (r.body->>'dueAt')::timestamptz<?
            union all
            select c.branch_id, (r.body->>'assignedMakerId')::uuid, 'MAKER'
            from cg_entity c
            join cg_entity r on r.id=(c.body->>'relationshipId')::uuid and r.entity_type='Relationship' and r.branch_id=c.branch_id
            where c.entity_type='Contract' and (
                (c.body->>'state'='ACTIVE' and c.body->'currentVersion'->'terms'->>'termKind'='FIXED'
                    and (c.body->'currentVersion'->'terms'->>'endExclusive')::date>?::date
                    and (c.body->'currentVersion'->'terms'->>'endExclusive')::date<=?::date)
                or exists (select 1 from cg_entity o where o.branch_id=c.branch_id and o.entity_type='Obligation'
                    and o.body->>'contractId'=c.id::text and o.body->>'state' in ('OPEN','RETURNED')
                    and (o.body->>'currentDueAt')::timestamptz<?)
                or exists (select 1 from cg_entity n where n.branch_id=c.branch_id and n.entity_type='Notice'
                    and n.body->>'contractId'=c.id::text and n.body->>'state'='FAILED')
            )
        ), eligible as (
            select distinct u.id as user_id, u.body->>'email' as email
            from work w
            join cg_entity b on b.entity_type='Branch' and b.id=w.branch_id and b.body->>'active'='true'
            join cg_entity u on u.entity_type='User' and u.id=w.user_id and u.body->>'active'='true'
                and jsonb_exists(u.body->'branchIds',w.branch_id::text) and jsonb_exists(u.body->'roles',w.staff_role)
            where lower(split_part(u.body->>'email','@',2))=?
        )
        """;

    private final JdbcTemplate jdbc;

    StaffReminderQueue(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    void enqueue(LocalDate date, Instant now, String domain) {
        jdbc.update(ELIGIBLE + """
                insert into cg_staff_reminder_delivery(id, reminder_date, user_id, state, created_at)
                select gen_random_uuid(), ?, e.user_id, 'QUEUED', ? from eligible e
                where not exists (select 1 from cg_staff_reminder_delivery d where d.reminder_date=? and d.user_id=e.user_id)
                order by e.user_id limit 250 on conflict (reminder_date,user_id) do nothing
                """, Timestamp.from(now), date, date.plusDays(30), Timestamp.from(now), domain, date, Timestamp.from(now), date);
    }

    Optional<Delivery> claim(LocalDate date, Instant now) {
        return jdbc.query("""
                with next as (
                    select id from cg_staff_reminder_delivery where reminder_date=? and state='QUEUED'
                    order by created_at,id limit 1 for update skip locked
                )
                update cg_staff_reminder_delivery d set state='SENDING', attempt_at=?
                from next where d.id=next.id returning d.id,d.user_id
                """, (rs, row) -> new Delivery(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)), date, Timestamp.from(now))
                .stream().findFirst();
    }

    Optional<String> currentEmail(Delivery delivery, LocalDate date, Instant now, String domain) {
        return jdbc.query(ELIGIBLE + "select email from eligible where user_id=?",
                (rs, row) -> rs.getString(1), Timestamp.from(now), date, date.plusDays(30), Timestamp.from(now), domain,
                delivery.userId()).stream().findFirst();
    }

    void finish(Delivery delivery, String state, Instant now) {
        jdbc.update("update cg_staff_reminder_delivery set state=?,finished_at=? where id=? and state='SENDING'",
                state, Timestamp.from(now), delivery.id());
    }

    void expire(LocalDate date, Instant now) {
        jdbc.update("update cg_staff_reminder_delivery set state='SKIPPED',finished_at=? where state='QUEUED' and reminder_date<?",
                Timestamp.from(now), date);
        jdbc.update("update cg_staff_reminder_delivery set state='UNKNOWN',finished_at=? where state='SENDING' and attempt_at<?",
                Timestamp.from(now), Timestamp.from(now.minusSeconds(600)));
    }
}
