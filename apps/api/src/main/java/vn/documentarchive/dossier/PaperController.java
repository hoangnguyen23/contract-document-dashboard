package vn.documentarchive.dossier;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.AccessGrants;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Text;

/**
 * The paper side of a dossier: the branch's store-room locations (cabinet, shelf, box), where each paper folder is
 * kept, and who has borrowed it until when. Overdue folders show up on the home page.
 */
@RestController
@RequestMapping("/api/v1")
class PaperController {
    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");

    record Location(UUID id, UUID branchId, String branchCode, String code, String name, Integer capacity, boolean active,
                    long dossierCount, long lentCount) {}
    record LocationInput(String code, String name, Integer capacity, Boolean active, UUID branchId) {}
    record Loan(UUID id, UUID dossierId, String dossierCode, String dossierTitle, String customerName, String locationName,
                String borrowerName, String borrowerUnit, String purpose, LocalDate dueOn, String lentByName, Instant lentAt,
                Instant returnedAt, String returnedByName, String returnNote, boolean overdue) {}
    record Paper(Location location, Loan currentLoan, List<Loan> history) {}
    record LocationChoice(UUID locationId) {}
    record LoanInput(String borrowerName, String borrowerUnit, String purpose, String dueOn) {}
    record ReturnInput(String note) {}

    private static final String LOCATION = """
            select l.id, l.branch_id, b.code, l.code, l.name, l.capacity, l.active,
              (select count(*) from dossiers d where d.location_id = l.id),
              (select count(*) from dossiers d join dossier_loans o on o.dossier_id = d.id and o.returned_at is null where d.location_id = l.id)
            from storage_locations l join branches b on b.id = l.branch_id""";
    private static final String LOAN = """
            select o.id, d.id, d.code, d.title, c.name, sl.name, o.borrower_name, o.borrower_unit, o.purpose, o.due_on,
              lu.display_name, o.lent_at, o.returned_at, ru.display_name, o.return_note,
              o.returned_at is null and o.due_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date
            from dossier_loans o join dossiers d on d.id = o.dossier_id join customers c on c.id = d.customer_id
              left join storage_locations sl on sl.id = d.location_id
              left join users lu on lu.id = o.lent_by left join users ru on ru.id = o.returned_by""";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final AccessGrants access;

    PaperController(JdbcClient jdbc, AuditService audit, AccessGrants access) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.access = access;
    }

    @GetMapping("/storage-locations")
    List<Location> locations(Actor actor, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        return jdbc.sql(LOCATION + (branch == null ? "" : " where l.branch_id = ?") + " order by b.code, l.code")
                .params(branch == null ? List.of() : List.of(branch)).query(this::mapLocation).list();
    }

    @PostMapping("/storage-locations")
    @Transactional
    Location createLocation(Actor actor, @RequestBody LocationInput body) {
        actor.requireSupervisor();
        UUID branch = actor.isAdmin() && body.branchId() != null ? body.branchId() : actor.branchId();
        if (branch == null) throw ApiException.badRequest("branchId", "Hãy chọn chi nhánh của kho.");
        String code = Text.required(body.code(), "code", 40, "Mã vị trí").toUpperCase();
        String name = Text.required(body.name(), "name", 200, "Mô tả vị trí");
        checkCapacity(body.capacity());
        UUID id;
        try {
            id = jdbc.sql("insert into storage_locations (branch_id, code, name, capacity) values (?, ?, ?, ?) returning id")
                    .params(branch, code, name, body.capacity()).query(UUID.class).single();
        } catch (DuplicateKeyException ex) {
            throw ApiException.badRequest("code", "Chi nhánh đã có vị trí mã " + code + ".");
        }
        audit.record(actor, "STORAGE_LOCATION_CREATED", "STORAGE_LOCATION", id, code + " – " + name);
        return location(id);
    }

    @PutMapping("/storage-locations/{id}")
    @Transactional
    Location updateLocation(Actor actor, @PathVariable UUID id, @RequestBody LocationInput body) {
        actor.requireSupervisor();
        Location current = location(id);
        actor.requireBranch(current.branchId());
        String name = Text.required(body.name(), "name", 200, "Mô tả vị trí");
        checkCapacity(body.capacity());
        if (body.capacity() != null && body.capacity() < current.dossierCount())
            throw ApiException.badRequest("capacity", "Vị trí đang chứa " + current.dossierCount() + " hồ sơ, sức chứa không thể nhỏ hơn.");
        boolean active = body.active() == null || body.active();
        jdbc.sql("update storage_locations set name = ?, capacity = ?, active = ? where id = ?").params(name, body.capacity(), active, id).update();
        audit.record(actor, "STORAGE_LOCATION_UPDATED", "STORAGE_LOCATION", id, current.code() + " – " + name + (active ? "" : " (ngừng dùng)"));
        return location(id);
    }

    @GetMapping("/dossiers/{id}/paper")
    Paper paper(Actor actor, @PathVariable UUID id) {
        var dossier = dossier(id);
        access.requireRead(actor, dossier.branchId, id);
        Location location = dossier.locationId == null ? null : location(dossier.locationId);
        List<Loan> history = jdbc.sql(LOAN + " where o.dossier_id = ? order by o.lent_at desc").param(id).query(this::mapLoan).list();
        Loan open = history.stream().filter(l -> l.returnedAt() == null).findFirst().orElse(null);
        return new Paper(location, open, history);
    }

    /** Files the paper folder at a location of its branch, or clears it with null. */
    @PutMapping("/dossiers/{id}/location")
    @Transactional
    Paper setLocation(Actor actor, @PathVariable UUID id, @RequestBody LocationChoice body) {
        var dossier = lockDossier(id);
        actor.requireBranch(dossier.branchId);
        if (body.locationId() != null) {
            Location target = location(body.locationId());
            if (!target.branchId().equals(dossier.branchId)) throw ApiException.badRequest("locationId", "Vị trí phải thuộc kho của chi nhánh quản lý hồ sơ.");
            if (!target.active()) throw ApiException.badRequest("locationId", "Vị trí này đã ngừng sử dụng.");
            boolean already = body.locationId().equals(dossier.locationId);
            if (!already && target.capacity() != null && target.dossierCount() >= target.capacity())
                throw ApiException.conflict("LOCATION_FULL", "Vị trí " + target.code() + " đã đủ " + target.capacity() + " hồ sơ.");
        } else if (openLoan(id) != null) {
            throw ApiException.conflict("DOSSIER_LENT", "Hồ sơ giấy đang được mượn, hãy ghi nhận trả trước.");
        }
        jdbc.sql("update dossiers set location_id = ? where id = ?").params(body.locationId(), id).update();
        String where = body.locationId() == null ? "Bỏ vị trí lưu kho" : location(body.locationId()).code() + " – " + location(body.locationId()).name();
        audit.record(actor, "DOSSIER_LOCATION_SET", "DOSSIER", id, where);
        return paper(actor, id);
    }

    @PostMapping("/dossiers/{id}/loans")
    @Transactional
    Paper lend(Actor actor, @PathVariable UUID id, @RequestBody LoanInput body) {
        var dossier = lockDossier(id);
        actor.requireBranch(dossier.branchId);
        if (dossier.locationId == null) throw ApiException.conflict("NO_LOCATION", "Hồ sơ giấy chưa được xếp vào kho, chưa thể cho mượn.");
        if (openLoan(id) != null) throw ApiException.conflict("DOSSIER_LENT", "Hồ sơ giấy đang được mượn, chưa trả.");
        String borrower = Text.required(body.borrowerName(), "borrowerName", 120, "Người mượn");
        String unit = Text.optional(body.borrowerUnit(), "borrowerUnit", 120, "Đơn vị");
        String purpose = Text.required(body.purpose(), "purpose", 500, "Mục đích mượn");
        LocalDate due = Text.date(body.dueOn(), "dueOn", "Hạn trả");
        LocalDate today = LocalDate.now(VN);
        if (due == null) throw ApiException.badRequest("dueOn", "Hạn trả là bắt buộc.");
        if (due.isBefore(today)) throw ApiException.badRequest("dueOn", "Hạn trả không thể trước hôm nay.");
        if (due.isAfter(today.plusDays(90))) throw ApiException.badRequest("dueOn", "Mỗi lần mượn tối đa 90 ngày.");
        UUID loan = jdbc.sql("""
                insert into dossier_loans (dossier_id, borrower_name, borrower_unit, purpose, due_on, lent_by)
                values (?, ?, ?, ?, ?, ?) returning id""")
                .params(id, borrower, unit, purpose, due, actor.id()).query(UUID.class).single();
        audit.record(actor, "DOSSIER_LENT", "DOSSIER", id, borrower + (unit == null ? "" : " (" + unit + ")") + ", hạn trả " + due + " – " + purpose);
        return paper(actor, id);
    }

    @PostMapping("/loans/{loanId}/return")
    @Transactional
    Paper giveBack(Actor actor, @PathVariable UUID loanId, @RequestBody(required = false) ReturnInput body) {
        UUID id = jdbc.sql("select dossier_id from dossier_loans where id = ?").param(loanId).query(UUID.class).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy lượt mượn."));
        var dossier = lockDossier(id);
        actor.requireBranch(dossier.branchId);
        String note = Text.optional(body == null ? null : body.note(), "note", 500, "Ghi chú");
        int changed = jdbc.sql("update dossier_loans set returned_at = now(), returned_by = ?, return_note = ? where id = ? and returned_at is null")
                .params(actor.id(), note, loanId).update();
        if (changed == 0) throw ApiException.conflict("LOAN_RETURNED", "Lượt mượn này đã được ghi nhận trả.");
        audit.record(actor, "DOSSIER_RETURNED", "DOSSIER", id, note == null ? "Đã trả hồ sơ giấy" : "Đã trả hồ sơ giấy – " + note);
        return paper(actor, id);
    }

    /** Folders out on loan in the actor's branch (or every branch for admins); "overdue" keeps only those past due. */
    @GetMapping("/loans")
    List<Loan> loans(Actor actor, @RequestParam(defaultValue = "open") String status, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        List<Object> params = new ArrayList<>();
        StringBuilder where = new StringBuilder(" where o.returned_at is null");
        if (status.equals("overdue")) where.append(" and o.due_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date");
        if (branch != null) {
            where.append(" and d.branch_id = ?");
            params.add(branch);
        }
        return jdbc.sql(LOAN + where + " order by o.due_on, o.lent_at").params(params).query(this::mapLoan).list();
    }

    private static void checkCapacity(Integer capacity) {
        if (capacity != null && (capacity < 1 || capacity > 100_000)) throw ApiException.badRequest("capacity", "Sức chứa từ 1 đến 100.000 hồ sơ.");
    }

    private record DossierRow(UUID branchId, UUID locationId) {}

    private DossierRow dossier(UUID id) {
        return jdbc.sql("select branch_id, location_id from dossiers where id = ?").param(id)
                .query((rs, n) -> new DossierRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class))).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
    }

    private DossierRow lockDossier(UUID id) {
        return jdbc.sql("select branch_id, location_id from dossiers where id = ? for update").param(id)
                .query((rs, n) -> new DossierRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class))).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy hồ sơ."));
    }

    private UUID openLoan(UUID dossierId) {
        return jdbc.sql("select id from dossier_loans where dossier_id = ? and returned_at is null").param(dossierId)
                .query(UUID.class).optional().orElse(null);
    }

    private Location location(UUID id) {
        return jdbc.sql(LOCATION + " where l.id = ?").param(id).query(this::mapLocation).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy vị trí lưu kho."));
    }

    private Location mapLocation(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Location(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
                (Integer) rs.getObject(6), rs.getBoolean(7), rs.getLong(8), rs.getLong(9));
    }

    private Loan mapLoan(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Loan(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
                rs.getString(6), rs.getString(7), rs.getString(8), rs.getString(9), rs.getObject(10, LocalDate.class), rs.getString(11),
                rs.getObject(12, java.time.OffsetDateTime.class).toInstant(), toInstant(rs.getObject(13, java.time.OffsetDateTime.class)),
                rs.getString(14), rs.getString(15), rs.getBoolean(16));
    }

    private static Instant toInstant(java.time.OffsetDateTime time) {
        return time == null ? null : time.toInstant();
    }
}
