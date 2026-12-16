package vn.documentarchive.dossier;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import vn.documentarchive.common.ApiException;

/**
 * What a dossier of a given type must contain, and how far the dossier is from it. A kind of document counts as
 * present when the dossier holds at least one document of that kind that has not expired and that the supervisor
 * has not sent back.
 */
@Service
public class Checklist {
    public enum ItemStatus { OK, MISSING, EXPIRED, REJECTED }

    public record Item(String documentTypeCode, String documentTypeName, boolean required, String note, long documentCount,
                       ItemStatus status) {}
    public record Result(String dossierTypeCode, String dossierTypeName, List<Item> items, int requiredTotal, int requiredMet,
                         int percent, List<Extra> extras) {
        public List<Item> missingRequired() {
            return items.stream().filter(i -> i.required() && i.status() != ItemStatus.OK).toList();
        }
    }
    /** Documents in the dossier whose kind the checklist does not ask for. */
    public record Extra(String documentTypeCode, String documentTypeName, long documentCount) {}

    private final JdbcClient jdbc;

    public Checklist(JdbcClient jdbc) { this.jdbc = jdbc; }

    public Result of(UUID dossierId) {
        var type = jdbc.sql("select t.code, t.name from dossiers d join dossier_types t on t.code = d.type_code where d.id = ?")
                .param(dossierId).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional().orElse(null);
        List<Extra> extras = jdbc.sql("""
                select t.code, t.name, count(*) from""" + source() + """
                 x join document_types t on t.code = x.type_code
                where not exists (select 1 from dossier_type_requirements r join dossiers d on d.type_code = r.dossier_type_code
                                  where d.id = ? and r.document_type_code = x.type_code)
                group by t.code, t.name, t.sort_order order by t.sort_order""")
                .params(dossierId, dossierId)
                .query((rs, n) -> new Extra(rs.getString(1), rs.getString(2), rs.getLong(3))).list();
        if (type == null) return new Result(null, null, List.of(), 0, 0, 100, extras);
        LocalDate today = LocalDate.now();
        String present = "(select count(*) from" + source() + " x where x.type_code = r.document_type_code";
        String valid = " and (x.expires_on is null or x.expires_on >= ?)";
        var items = jdbc.sql("select r.document_type_code, t.name, r.required, r.note, "
                        + present + "), " + present + valid + "), " + present + valid + " and " + ACCEPTABLE + ")"
                        + " from dossier_type_requirements r join document_types t on t.code = r.document_type_code"
                        + " where r.dossier_type_code = ? order by r.sort_order, t.sort_order")
                .params(dossierId, dossierId, today, dossierId, today, type[0])
                .query((rs, n) -> {
                    long all = rs.getLong(5), current = rs.getLong(6), accepted = rs.getLong(7);
                    ItemStatus status = all == 0 ? ItemStatus.MISSING : current == 0 ? ItemStatus.EXPIRED
                            : accepted == 0 ? ItemStatus.REJECTED : ItemStatus.OK;
                    return new Item(rs.getString(1), rs.getString(2), rs.getBoolean(3), rs.getString(4), all, status);
                }).list();
        int total = (int) items.stream().filter(Item::required).count();
        int met = (int) items.stream().filter(i -> i.required() && i.status() == ItemStatus.OK).count();
        return new Result(type[0], type[1], items, total, met, total == 0 ? 100 : met * 100 / total, extras);
    }

    /** Refuses to confirm a dossier that still lacks a required kind of document. */
    public void requireComplete(UUID dossierId) {
        var missing = of(dossierId).missingRequired();
        if (missing.isEmpty()) return;
        String names = String.join("; ", missing.stream().map(i -> i.documentTypeName() + switch (i.status()) {
            case EXPIRED -> " (đã hết hạn)";
            case REJECTED -> " (bị trả lại)";
            default -> "";
        }).toList());
        throw ApiException.conflict("DOSSIER_INCOMPLETE", "Hồ sơ còn thiếu giấy tờ bắt buộc: " + names + ".");
    }

    /** Condition on a document row x that it has not been sent back by the supervisor. */
    private static final String ACCEPTABLE = "x.review_status <> 'REJECTED'";

    /**
     * The live documents of a dossier, as a SQL source with one parameter (the dossier id): its own documents and the
     * customer's shared legal papers linked into it.
     */
    public static String source() {
        return " (select doc.* from documents doc, dossiers doc_scope where doc_scope.id = ? and doc.deleted_at is null"
                + " and (doc.dossier_id = doc_scope.id or doc.id in (select l.document_id from dossier_document_links l"
                + " where l.dossier_id = doc_scope.id)))";
    }
}
