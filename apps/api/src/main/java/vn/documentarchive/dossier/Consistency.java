package vn.documentarchive.dossier;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import vn.documentarchive.document.BlobStore;
import vn.documentarchive.document.DocumentController;
import vn.documentarchive.document.FieldExtractor;
import vn.documentarchive.document.PartyExtractor;
import vn.documentarchive.document.SignatureInspector;

/**
 * Cross-checks the documents of one dossier against each other and against the customer record: the person who
 * signs a power of attorney or a contract is the legal representative on the latest business registration, a
 * power of attorney had not expired when the contract was signed, the charter capital agrees between registration
 * and charter, the ID card belongs to the representative, tax codes and the head office match the customer.
 * Rules only, on the text the archive has already read; every finding is a prompt for a person to look, not a verdict.
 */
@Service
public class Consistency {
    public enum Severity { ERROR, WARNING, INFO }

    public record Finding(Severity severity, String code, String title, String message, List<UUID> documentIds) {}
    public record Facts(String legalRepresentative, UUID representativeSource, Long charterCapital, String headOffice,
                        List<String> grantees) {}
    public record Report(Instant checkedAt, int documentsChecked, int documentsWithoutText, Facts facts, List<Finding> findings) {}

    private record Doc(UUID id, String typeCode, String title, LocalDate issuedOn, LocalDate expiresOn, Instant createdAt,
                       UUID versionId, String contentType, String scanStatus, String text, java.util.Map<String, String> details) {}
    private record Grant(Doc doc, String grantor, String grantee) {}

    private static final List<String> CONTRACTS = List.of("HOP_DONG", "PHU_LUC");

    private final JdbcClient jdbc;
    private final BlobStore blobs;

    public Consistency(JdbcClient jdbc, BlobStore blobs) {
        this.jdbc = jdbc;
        this.blobs = blobs;
    }

    public Report check(UUID dossierId) {
        var customer = jdbc.sql("select c.name, c.tax_code, c.address from dossiers d join customers c on c.id = d.customer_id where d.id = ?")
                .param(dossierId).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).single();
        List<Doc> docs = jdbc.sql("select x.id, x.type_code, x.title, x.issued_on, x.expires_on, x.created_at, v.id, v.content_type,"
                        + " v.scan_status, v.content_text, x.details::text from" + Checklist.source()
                        + " x join document_versions v on v.document_id = x.id and v.version_no = x.current_version order by x.created_at")
                .param(dossierId)
                .query((rs, n) -> new Doc(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, LocalDate.class),
                        rs.getObject(5, LocalDate.class), rs.getTimestamp(6).toInstant(), rs.getObject(7, UUID.class), rs.getString(8),
                        rs.getString(9), rs.getString(10), details(rs.getString(11))))
                .list();
        var findings = new ArrayList<Finding>();
        String taxMain = customer[1].replaceAll("-.*", "");

        // 1. Tax codes written in the documents.
        for (Doc d : docs) {
            var codes = FieldExtractor.taxCodes(d.text());
            if (!codes.isEmpty() && codes.stream().noneMatch(c -> c.replaceAll("-.*", "").equals(taxMain))) {
                findings.add(new Finding(Severity.ERROR, "TAX_CODE_MISMATCH", "Mã số thuế không khớp khách hàng",
                        "\"" + d.title() + "\" ghi mã số " + String.join(", ", codes) + ", khách hàng có mã số thuế " + customer[1] + ".",
                        List.of(d.id())));
            }
        }

        // The latest business registration (by issue date, then upload) says who represents the company.
        Doc registration = docs.stream().filter(d -> d.typeCode().equals("DKKD") && representative(d) != null)
                .max(Comparator.comparing((Doc d) -> d.issuedOn() == null ? LocalDate.MIN : d.issuedOn()).thenComparing(Doc::createdAt))
                .orElse(null);
        // Details a person confirmed (by hand or from an AI suggestion) win over what the rules read in the text.
        String rep = registration == null ? null : representative(registration);
        Long capital = registration == null ? null : registration.details().containsKey("charterCapital")
                ? Long.valueOf(registration.details().get("charterCapital")) : PartyExtractor.charterCapital(registration.text());
        String headOffice = registration == null ? null : registration.details().getOrDefault("address", PartyExtractor.headOffice(registration.text()));

        var grants = new ArrayList<Grant>();
        for (Doc d : docs) {
            if (!d.typeCode().equals("UY_QUYEN")) continue;
            String grantor = confirmedName(d, "grantor"), grantee = confirmedName(d, "grantee");
            if (grantor == null) grantor = PartyExtractor.grantor(d.text());
            if (grantee == null) grantee = PartyExtractor.grantee(d.text());
            if (grantor != null || grantee != null) grants.add(new Grant(d, grantor, grantee));
        }

        if (rep != null) {
            // 2. A power of attorney must be granted by the current legal representative.
            for (Grant g : grants) {
                if (g.grantor() == null || g.grantor().equals(rep)) continue;
                boolean changedSince = registration.issuedOn() != null && g.doc().issuedOn() != null && registration.issuedOn().isAfter(g.doc().issuedOn());
                findings.add(new Finding(Severity.WARNING, "GRANTOR_NOT_REPRESENTATIVE", "Người ủy quyền không phải người đại diện hiện tại",
                        "\"" + g.doc().title() + "\" do " + title(g.grantor()) + " ký ủy quyền, nhưng ĐKKD mới nhất ghi người đại diện theo pháp luật là "
                                + title(rep) + "." + (changedSince ? " ĐKKD được cấp sau ngày ủy quyền: người đại diện có thể đã thay đổi, giấy ủy quyền cũ cần được xác nhận lại." : ""),
                        List.of(g.doc().id(), registration.id())));
            }
            // 3. Each contract names the representative or someone they authorised.
            for (Doc d : docs) {
                if (!CONTRACTS.contains(d.typeCode()) || d.text() == null || PartyExtractor.mentions(d.text(), rep)) continue;
                boolean byGrantee = grants.stream().anyMatch(g -> rep.equals(g.grantor()) && PartyExtractor.mentions(d.text(), g.grantee()));
                if (!byGrantee) {
                    findings.add(new Finding(Severity.WARNING, "CONTRACT_SIGNER_UNKNOWN", "Không thấy người có thẩm quyền ký hợp đồng",
                            "\"" + d.title() + "\" không nhắc tới người đại diện theo pháp luật (" + title(rep)
                                    + ") hay người được người này ủy quyền trong hồ sơ.", List.of(d.id(), registration.id())));
                }
            }
            // 4. The ID card in the dossier belongs to the representative.
            for (Doc d : docs) {
                if (!d.typeCode().equals("GIAY_TO_NDD") || d.text() == null || d.text().isBlank()) continue;
                if (PartyExtractor.mentions(d.text(), rep)) continue;
                boolean grantee = grants.stream().anyMatch(g -> PartyExtractor.mentions(d.text(), g.grantee()));
                if (!grantee) {
                    findings.add(new Finding(Severity.WARNING, "ID_NOT_REPRESENTATIVE", "Giấy tờ tùy thân không phải của người đại diện",
                            "\"" + d.title() + "\" không mang tên " + title(rep) + " (người đại diện theo ĐKKD mới nhất) hay người được ủy quyền.",
                            List.of(d.id(), registration.id())));
                }
            }
            // 5. Digital signatures on contracts: at least one by the representative or a grantee.
            for (Doc d : docs) {
                if (!CONTRACTS.contains(d.typeCode()) || !"application/pdf".equals(d.contentType())
                        || !(d.scanStatus().equals("CLEAN") || d.scanStatus().equals("SKIPPED"))) continue;
                List<SignatureInspector.Signature> signatures;
                try {
                    signatures = SignatureInspector.inspect(blobs.read(d.versionId()));
                } catch (IOException | RuntimeException ex) {
                    continue;
                }
                if (signatures.isEmpty()) continue;
                var signers = signatures.stream().map(s -> PartyExtractor.foldName(s.signerName())).filter(Objects::nonNull).toList();
                boolean ok = signers.contains(rep) || grants.stream().anyMatch(g -> rep.equals(g.grantor()) && signers.contains(g.grantee()));
                if (!ok) {
                    findings.add(new Finding(Severity.WARNING, "SIGNATURE_NOT_REPRESENTATIVE", "Chữ ký số không phải của người đại diện",
                            "\"" + d.title() + "\" có " + signatures.size() + " chữ ký số (" + String.join(", ", signatures.stream()
                                    .map(s -> s.signerName() == null ? "không rõ tên" : s.signerName()).toList())
                                    + ") nhưng không có chữ ký nào của " + title(rep) + " hay người được ủy quyền.", List.of(d.id())));
                }
            }
        }

        // 6. A contract signed by a grantee after the power of attorney expired.
        for (Doc d : docs) {
            if (!CONTRACTS.contains(d.typeCode()) || d.issuedOn() == null || d.text() == null) continue;
            for (Grant g : grants) {
                if (g.grantee() == null || g.doc().expiresOn() == null || !PartyExtractor.mentions(d.text(), g.grantee())) continue;
                if (d.issuedOn().isAfter(g.doc().expiresOn())) {
                    findings.add(new Finding(Severity.ERROR, "POWER_OF_ATTORNEY_EXPIRED", "Ký hợp đồng khi giấy ủy quyền đã hết hạn",
                            "\"" + d.title() + "\" ký ngày " + vn(d.issuedOn()) + ", có " + title(g.grantee()) + " là người được ủy quyền, nhưng \""
                                    + g.doc().title() + "\" chỉ có giá trị đến " + vn(g.doc().expiresOn()) + ".", List.of(d.id(), g.doc().id())));
                }
            }
        }

        // 7. Charter capital: registration and charter agree.
        if (capital != null) {
            for (Doc d : docs) {
                if (!d.typeCode().equals("DIEU_LE")) continue;
                Long inCharter = PartyExtractor.charterCapital(d.text());
                if (inCharter != null && !inCharter.equals(capital)) {
                    findings.add(new Finding(Severity.WARNING, "CAPITAL_MISMATCH", "Vốn điều lệ không thống nhất",
                            "ĐKKD ghi vốn điều lệ " + money(capital) + " đồng, \"" + d.title() + "\" ghi " + money(inCharter)
                                    + " đồng. Điều lệ có thể chưa được cập nhật theo lần thay đổi đăng ký gần nhất.", List.of(registration.id(), d.id())));
                }
            }
        }

        // 8. Head office on the registration versus the customer record.
        if (headOffice != null && customer[2] != null && !customer[2].isBlank()
                && !similarAddress(headOffice, customer[2])) {
            findings.add(new Finding(Severity.INFO, "ADDRESS_DIFFERS", "Địa chỉ trụ sở khác hồ sơ khách hàng",
                    "ĐKKD ghi trụ sở \"" + headOffice + "\", thông tin khách hàng ghi \"" + customer[2] + "\". Cân nhắc cập nhật thông tin khách hàng.",
                    List.of(registration.id())));
        }

        findings.sort(Comparator.comparing(Finding::severity));
        var grantees = grants.stream().map(Grant::grantee).filter(Objects::nonNull).distinct().map(Consistency::title).toList();
        int withoutText = (int) docs.stream().filter(d -> d.text() == null || d.text().isBlank()).count();
        return new Report(Instant.now(), docs.size(), withoutText,
                new Facts(rep == null ? null : title(rep), registration == null ? null : registration.id(), capital, headOffice, grantees), findings);
    }

    /** Folded names back in title case for messages ("nguyen van an" → "Nguyen Van An"); diacritics are not restored. */
    private static String title(String folded) {
        var out = new StringBuilder();
        for (String w : folded.split(" ")) {
            if (w.isEmpty()) continue;
            if (!out.isEmpty()) out.append(' ');
            out.append(Character.toUpperCase(w.charAt(0))).append(w.substring(1));
        }
        return out.toString();
    }

    private static String representative(Doc d) {
        String confirmed = confirmedName(d, "representative");
        return confirmed != null ? confirmed : PartyExtractor.legalRepresentative(d.text());
    }

    private static String confirmedName(Doc d, String key) {
        return PartyExtractor.foldName(d.details().get(key));
    }

    private static final tools.jackson.databind.json.JsonMapper JSON = tools.jackson.databind.json.JsonMapper.builder().build();

    private static java.util.Map<String, String> details(String stored) {
        var out = new java.util.HashMap<String, String>();
        if (stored != null) JSON.readTree(stored).properties().forEach(e -> out.put(e.getKey(), e.getValue().asString()));
        return out;
    }

    private static boolean similarAddress(String a, String b) {
        String x = DocumentController.fold(a).replaceAll("[^a-z0-9]", ""), y = DocumentController.fold(b).replaceAll("[^a-z0-9]", "");
        return x.contains(y) || y.contains(x);
    }

    private static String vn(LocalDate date) {
        return "%02d/%02d/%d".formatted(date.getDayOfMonth(), date.getMonthValue(), date.getYear());
    }

    private static String money(long value) {
        return String.format(java.util.Locale.GERMANY, "%,d", value);
    }
}
