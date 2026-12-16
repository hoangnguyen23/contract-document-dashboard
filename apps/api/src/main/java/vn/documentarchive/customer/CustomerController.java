package vn.documentarchive.customer;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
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
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.common.AuditService;
import vn.documentarchive.common.PageResult;
import vn.documentarchive.common.Text;

/** Corporate customers that own dossiers; each customer belongs to one branch. */
@RestController
@RequestMapping("/api/v1/customers")
public class CustomerController {
    public record Customer(UUID id, UUID branchId, String branchCode, String branchName, String name, String taxCode,
                           String address, String contactName, String contactPhone, String contactEmail, String note,
                           long dossierCount, long documentCount, Instant createdAt, Instant updatedAt) {}
    record CustomerRequest(UUID branchId, String name, String taxCode, String address, String contactName,
                           String contactPhone, String contactEmail, String note) {}

    private static final String SELECT = """
            select c.id, c.branch_id, b.code, b.name, c.name, c.tax_code, c.address, c.contact_name, c.contact_phone,
              c.contact_email, c.note,
              (select count(*) from dossiers d where d.customer_id = c.id and d.kind = 'BUSINESS'),
              (select count(*) from documents doc join dossiers d on d.id = doc.dossier_id
                 where d.customer_id = c.id and doc.deleted_at is null),
              c.created_at, c.updated_at
            from customers c join branches b on b.id = c.branch_id""";
    private final JdbcClient jdbc;
    private final AuditService audit;

    public CustomerController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @GetMapping
    PageResult<Customer> list(Actor actor, @RequestParam(required = false) String q,
                              @RequestParam(required = false) UUID branchId,
                              @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size) {
        List<String> where = new ArrayList<>();
        List<Object> params = new ArrayList<>();
        UUID branch = actor.scopeBranch(branchId);
        if (branch != null) { where.add("c.branch_id = ?"); params.add(branch); }
        if (q != null && !q.isBlank()) {
            where.add("(unaccent(lower(c.name)) like unaccent(lower(?)) or c.tax_code like ?)");
            params.add(Text.likePattern(q));
            params.add(Text.likePattern(q));
        }
        String filter = where.isEmpty() ? "" : " where " + String.join(" and ", where);
        int p = PageResult.page(page), s = PageResult.size(size);
        long total = jdbc.sql("select count(*) from customers c" + filter).params(params).query(Long.class).single();
        List<Object> paged = new ArrayList<>(params);
        paged.add(s);
        paged.add(p * s);
        var items = jdbc.sql(SELECT + filter + " order by c.updated_at desc limit ? offset ?").params(paged).query(this::map).list();
        return new PageResult<>(items, total, p, s);
    }

    @GetMapping("/{id}")
    Customer get(Actor actor, @PathVariable UUID id) {
        Customer customer = find(id);
        actor.requireBranch(customer.branchId());
        return customer;
    }

    @PostMapping
    Customer create(Actor actor, @RequestBody CustomerRequest body) {
        UUID branch = actor.isAdmin() ? body.branchId() : actor.branchId();
        if (branch == null) throw ApiException.badRequest("branchId", "Hãy chọn chi nhánh quản lý khách hàng.");
        UUID id = jdbc.sql("""
                insert into customers (branch_id, name, tax_code, address, contact_name, contact_phone, contact_email, note, created_by)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?) returning id""")
                .params(branch, Text.required(body.name(), "name", 250, "Tên doanh nghiệp"), taxCode(body.taxCode()),
                        Text.optional(body.address(), "address", 300, "Địa chỉ"),
                        Text.optional(body.contactName(), "contactName", 120, "Người liên hệ"),
                        Text.optional(body.contactPhone(), "contactPhone", 30, "Số điện thoại"),
                        email(body.contactEmail()), Text.optional(body.note(), "note", 1000, "Ghi chú"), actor.id())
                .query(UUID.class).single();
        audit.record(actor, "CUSTOMER_CREATED", "CUSTOMER", id, body.name());
        return find(id);
    }

    @PutMapping("/{id}")
    @Transactional
    Customer update(Actor actor, @PathVariable UUID id, @RequestBody CustomerRequest body) {
        Customer current = get(actor, id);
        UUID branch = actor.isAdmin() && body.branchId() != null ? body.branchId() : current.branchId();
        jdbc.sql("""
                update customers set branch_id = ?, name = ?, tax_code = ?, address = ?, contact_name = ?, contact_phone = ?,
                  contact_email = ?, note = ?, updated_at = now() where id = ?""")
                .params(branch, Text.required(body.name(), "name", 250, "Tên doanh nghiệp"), taxCode(body.taxCode()),
                        Text.optional(body.address(), "address", 300, "Địa chỉ"),
                        Text.optional(body.contactName(), "contactName", 120, "Người liên hệ"),
                        Text.optional(body.contactPhone(), "contactPhone", 30, "Số điện thoại"),
                        email(body.contactEmail()), Text.optional(body.note(), "note", 1000, "Ghi chú"), id)
                .update();
        // A customer's dossiers always follow the customer when an admin moves it to another branch.
        if (!branch.equals(current.branchId()))
            jdbc.sql("update dossiers set branch_id = ? where customer_id = ?").params(branch, id).update();
        audit.record(actor, "CUSTOMER_UPDATED", "CUSTOMER", id, body.name());
        return find(id);
    }

    private static String taxCode(String value) {
        String code = Text.required(value, "taxCode", 20, "Mã số thuế");
        if (!code.matches("\\d{10}(-\\d{3})?"))
            throw ApiException.badRequest("taxCode", "Mã số thuế gồm 10 chữ số, hoặc 10 chữ số kèm -XXX cho đơn vị phụ thuộc.");
        return code;
    }

    private static String email(String value) {
        String email = Text.optional(value, "contactEmail", 200, "Email");
        if (email != null && !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
            throw ApiException.badRequest("contactEmail", "Email không hợp lệ.");
        return email;
    }

    private Customer find(UUID id) {
        return jdbc.sql(SELECT + " where c.id = ?").param(id).query(this::map).optional()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy khách hàng."));
    }

    private Customer map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Customer(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
                rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10),
                rs.getString(11), rs.getLong(12), rs.getLong(13), rs.getTimestamp(14).toInstant(),
                rs.getTimestamp(15).toInstant());
    }
}
