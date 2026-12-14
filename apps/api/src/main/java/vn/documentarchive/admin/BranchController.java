package vn.documentarchive.admin;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.Text;

@RestController
@RequestMapping("/api/v1/branches")
public class BranchController {
    public record Branch(UUID id, String code, String name, String address, boolean active, Instant createdAt,
                         long userCount, long customerCount) {}
    record BranchRequest(String code, String name, String address, Boolean active) {}

    private final JdbcClient jdbc;
    private final AuditService audit;

    public BranchController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    /** Every signed-in user can read branches to label and filter records. */
    @GetMapping
    List<Branch> list(Actor actor) {
        return jdbc.sql("""
                select b.id, b.code, b.name, b.address, b.active, b.created_at,
                  (select count(*) from users u where u.branch_id = b.id),
                  (select count(*) from customers c where c.branch_id = b.id)
                from branches b order by b.code""")
                .query((rs, n) -> new Branch(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getBoolean(5), rs.getTimestamp(6).toInstant(), rs.getLong(7), rs.getLong(8)))
                .list();
    }

    @PostMapping
    Branch create(Actor actor, @RequestBody BranchRequest body) {
        actor.requireAdmin();
        String code = Text.required(body.code(), "code", 20, "Mã chi nhánh").toUpperCase();
        if (!code.matches("[A-Z0-9_-]+")) throw ApiException.badRequest("code", "Mã chi nhánh chỉ gồm chữ in hoa, số, - và _.");
        UUID id = jdbc.sql("insert into branches (code, name, address) values (?, ?, ?) returning id")
                .params(code, Text.required(body.name(), "name", 200, "Tên chi nhánh"),
                        Text.optional(body.address(), "address", 300, "Địa chỉ"))
                .query(UUID.class).single();
        audit.record(actor, "BRANCH_CREATED", "BRANCH", id, code);
        return find(id);
    }

    @PutMapping("/{id}")
    Branch update(Actor actor, @PathVariable UUID id, @RequestBody BranchRequest body) {
        actor.requireAdmin();
        find(id);
        jdbc.sql("update branches set name = ?, address = ?, active = ? where id = ?")
                .params(Text.required(body.name(), "name", 200, "Tên chi nhánh"),
                        Text.optional(body.address(), "address", 300, "Địa chỉ"),
                        body.active() == null || body.active(), id)
                .update();
        audit.record(actor, "BRANCH_UPDATED", "BRANCH", id, body.name());
        return find(id);
    }

    private Branch find(UUID id) {
        return list(null).stream().filter(b -> b.id().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy chi nhánh."));
    }
}
