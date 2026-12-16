package vn.documentarchive.dossier;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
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

/** Dossier types (opening an account, a loan, a guarantee…) and the documents each one requires. Managed by admins. */
@RestController
@RequestMapping("/api/v1/dossier-types")
public class DossierTypeController {
    public record Requirement(String documentTypeCode, String documentTypeName, boolean required, String note) {}
    public record DossierType(String code, String name, String description, boolean active, int sortOrder,
                              List<Requirement> requirements, long dossierCount) {}
    record RequirementRequest(String documentTypeCode, Boolean required, String note) {}
    record TypeRequest(String code, String name, String description, Boolean active, Integer sortOrder,
                       List<RequirementRequest> requirements) {}

    private final JdbcClient jdbc;
    private final AuditService audit;

    public DossierTypeController(JdbcClient jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @GetMapping
    List<DossierType> list(Actor actor) {
        var types = jdbc.sql("""
                select t.code, t.name, t.description, t.active, t.sort_order,
                  (select count(*) from dossiers d where d.type_code = t.code)
                from dossier_types t order by t.sort_order, t.name""")
                .query((rs, n) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getBoolean(4), rs.getInt(5), rs.getLong(6)})
                .list();
        var out = new ArrayList<DossierType>();
        for (Object[] t : types) {
            var requirements = jdbc.sql("""
                    select r.document_type_code, dt.name, r.required, r.note from dossier_type_requirements r
                      join document_types dt on dt.code = r.document_type_code
                    where r.dossier_type_code = ? order by r.sort_order, dt.sort_order""")
                    .param(t[0]).query((rs, n) -> new Requirement(rs.getString(1), rs.getString(2), rs.getBoolean(3), rs.getString(4)))
                    .list();
            out.add(new DossierType((String) t[0], (String) t[1], (String) t[2], (Boolean) t[3], (Integer) t[4], requirements, (Long) t[5]));
        }
        return out;
    }

    @PostMapping
    @Transactional
    DossierType create(Actor actor, @RequestBody TypeRequest body) {
        actor.requireAdmin();
        String code = Text.required(body.code(), "code", 40, "Mã loại hồ sơ").toUpperCase();
        if (!code.matches("[A-Z0-9_]+")) throw ApiException.badRequest("code", "Mã loại hồ sơ chỉ gồm chữ in hoa, số và dấu gạch dưới.");
        jdbc.sql("insert into dossier_types (code, name, description, sort_order) values (?, ?, ?, ?)")
                .params(code, Text.required(body.name(), "name", 200, "Tên loại hồ sơ"),
                        Text.optional(body.description(), "description", 500, "Mô tả"), body.sortOrder() == null ? 100 : body.sortOrder())
                .update();
        saveRequirements(code, body.requirements());
        audit.record(actor, "DOSSIER_TYPE_CREATED", "DOSSIER_TYPE", code, body.name());
        return find(code);
    }

    @PutMapping("/{code}")
    @Transactional
    DossierType update(Actor actor, @PathVariable String code, @RequestBody TypeRequest body) {
        actor.requireAdmin();
        find(code);
        jdbc.sql("update dossier_types set name = ?, description = ?, active = ?, sort_order = ? where code = ?")
                .params(Text.required(body.name(), "name", 200, "Tên loại hồ sơ"),
                        Text.optional(body.description(), "description", 500, "Mô tả"), body.active() == null || body.active(),
                        body.sortOrder() == null ? 100 : body.sortOrder(), code)
                .update();
        saveRequirements(code, body.requirements());
        audit.record(actor, "DOSSIER_TYPE_UPDATED", "DOSSIER_TYPE", code, body.name());
        return find(code);
    }

    private void saveRequirements(String code, List<RequirementRequest> requirements) {
        jdbc.sql("delete from dossier_type_requirements where dossier_type_code = ?").param(code).update();
        var seen = new HashSet<String>();
        int order = 10;
        for (RequirementRequest r : requirements == null ? List.<RequirementRequest>of() : requirements) {
            String type = Text.required(r.documentTypeCode(), "requirements", 40, "Loại tài liệu");
            if (!seen.add(type)) throw ApiException.badRequest("requirements", "Mỗi loại tài liệu chỉ có một dòng trong danh mục.");
            boolean exists = jdbc.sql("select count(*) from document_types where code = ?").param(type).query(Long.class).single() > 0;
            if (!exists) throw ApiException.badRequest("requirements", "Loại tài liệu " + type + " không tồn tại.");
            jdbc.sql("insert into dossier_type_requirements (dossier_type_code, document_type_code, required, note, sort_order) values (?, ?, ?, ?, ?)")
                    .params(code, type, r.required() == null || r.required(), Text.optional(r.note(), "requirements", 300, "Ghi chú"), order)
                    .update();
            order += 10;
        }
    }

    private DossierType find(String code) {
        return list(null).stream().filter(t -> t.code().equals(code)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy loại hồ sơ."));
    }
}
