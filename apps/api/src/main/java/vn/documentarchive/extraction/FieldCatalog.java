package vn.documentarchive.extraction;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import vn.documentarchive.common.ApiException;

/**
 * Which details are read from each kind of document. The three common fields (number, issue and expiry date) are the
 * document's own metadata columns; the others are stored, once a person has confirmed them, in documents.details.
 */
public final class FieldCatalog {
    public enum Kind { TEXT, PERSON, CODE, DATE, MONEY, PERCENT, TAX_CODE }

    /** One field: its key, its label on screen, how it is checked, and how the model is told to find it. */
    public record Field(String key, String label, Kind kind, String hint) {}

    public static final List<Field> COMMON = List.of(
            new Field("documentNumber", "Số hiệu văn bản", Kind.CODE,
                    "số hiệu của chính văn bản này, thường ghi sau chữ \"Số:\" ở đầu văn bản; chép đúng nguyên văn, null nếu văn bản không ghi số hiệu"),
            new Field("issuedOn", "Ngày ban hành / ký", Kind.DATE,
                    "ngày ký, ngày lập hoặc ngày cấp văn bản, viết dạng DD/MM/YYYY"),
            new Field("expiresOn", "Ngày hết hạn", Kind.DATE,
                    "ngày văn bản hết hiệu lực (\"có giá trị đến\", \"hiệu lực đến\", \"đến hết ngày\"), viết dạng DD/MM/YYYY"));

    private static final Field AMOUNT = new Field("amount", "Số tiền", Kind.MONEY,
            "số tiền chính của văn bản (hạn mức, khoản vay, số tiền bảo lãnh), chép nguyên văn phần viết bằng số, ví dụ 12.000.000.000 đồng");

    private static final Map<String, List<Field>> DETAILS = Map.of(
            "HOP_DONG", List.of(
                    new Field("borrower", "Bên vay / khách hàng", Kind.TEXT, "tên doanh nghiệp là bên vay hoặc bên khách hàng ký hợp đồng"),
                    AMOUNT,
                    new Field("interestRate", "Lãi suất", Kind.PERCENT, "lãi suất cho vay áp dụng, ví dụ 7,9%/năm"),
                    new Field("term", "Thời hạn", Kind.TEXT, "thời hạn cho vay hoặc thời hạn hợp đồng, chép nguyên văn cụm từ nói về thời hạn"),
                    new Field("collateral", "Tài sản bảo đảm", Kind.TEXT, "tài sản bảo đảm cho khoản vay, chép nguyên văn")),
            "DKKD", List.of(
                    new Field("taxCode", "Mã số thuế", Kind.TAX_CODE, "mã số doanh nghiệp / mã số thuế, 10 hoặc 13 chữ số"),
                    new Field("companyName", "Tên doanh nghiệp", Kind.TEXT, "tên công ty viết bằng tiếng Việt"),
                    new Field("representative", "Người đại diện theo pháp luật", Kind.PERSON, "chỉ họ và tên người đại diện theo pháp luật"),
                    new Field("charterCapital", "Vốn điều lệ", Kind.MONEY, "vốn điều lệ, chép nguyên văn phần viết bằng số, ví dụ 15.000.000.000 đồng"),
                    new Field("address", "Địa chỉ trụ sở", Kind.TEXT, "địa chỉ trụ sở chính, chép nguyên văn")),
            "UY_QUYEN", List.of(
                    new Field("grantor", "Người ủy quyền", Kind.PERSON, "chỉ họ và tên người ký ủy quyền (bên ủy quyền), không kèm chức vụ, địa chỉ"),
                    new Field("grantee", "Người được ủy quyền", Kind.PERSON, "chỉ họ và tên người được ủy quyền, không kèm chức vụ, địa chỉ"),
                    new Field("scope", "Phạm vi ủy quyền", Kind.TEXT, "các việc được ủy quyền, chép nguyên văn, các ý cách nhau bằng dấu chấm phẩy")),
            "BAO_LANH", List.of(
                    AMOUNT,
                    new Field("beneficiary", "Bên thụ hưởng", Kind.TEXT, "tên bên nhận bảo lãnh (bên thụ hưởng, \"Kính gửi\")")));

    private FieldCatalog() {}

    /** The details stored for one document type, without the common fields; empty for types without any. */
    public static List<Field> details(String typeCode) {
        return typeCode == null ? List.of() : DETAILS.getOrDefault(typeCode, List.of());
    }

    /** How the common fields read on papers where they mean something particular. */
    private static final Map<String, Map<String, String>> COMMON_HINTS = Map.of(
            "DKKD", Map.of("documentNumber", "mã số doanh nghiệp (10 chữ số) ghi trên giấy chứng nhận",
                    "issuedOn", "ngày đăng ký thay đổi gần nhất nếu có (\"Đăng ký thay đổi lần thứ ...\"), nếu không có thì ngày đăng ký lần đầu, viết dạng DD/MM/YYYY"),
            "GIAY_TO_NDD", Map.of("documentNumber", "số căn cước / số định danh cá nhân (12 chữ số) của người ghi trên giấy tờ; không lấy số chứng thực bản sao",
                    "issuedOn", "ngày cấp căn cước, viết dạng DD/MM/YYYY",
                    "expiresOn", "ngày hết hạn ghi trên căn cước (\"Có giá trị đến\"), viết dạng DD/MM/YYYY"));

    /** Everything the model is asked for on a document of this type. */
    public static List<Field> all(String typeCode) {
        var hints = typeCode == null ? Map.<String, String>of() : COMMON_HINTS.getOrDefault(typeCode, Map.of());
        var common = COMMON.stream().map(f -> hints.containsKey(f.key()) ? new Field(f.key(), f.label(), f.kind(), hints.get(f.key())) : f);
        return Stream.concat(common, details(typeCode).stream()).toList();
    }

    public static boolean isCommon(String key) {
        return COMMON.stream().anyMatch(f -> f.key().equals(key));
    }

    public static Map<String, List<Field>> byType() {
        return new java.util.TreeMap<>(DETAILS);
    }

    /**
     * Checks the details a person saved for a document and stores each value in its plain form (money as digits,
     * dates as ISO). Keys the document type does not have are dropped, so changing a document's type is harmless.
     */
    public static Map<String, String> clean(String typeCode, Map<String, String> details) {
        var out = new LinkedHashMap<String, String>();
        if (details == null) return out;
        for (Field field : details(typeCode)) {
            String raw = details.get(field.key());
            if (raw == null || raw.isBlank()) continue;
            if (raw.length() > 500) throw ApiException.badRequest("details." + field.key(), field.label() + " tối đa 500 ký tự.");
            String value = Values.normalize(field.kind(), raw);
            String problem = value == null ? "không đúng định dạng." : Values.formatProblem(field.kind(), value);
            if (problem != null) throw ApiException.badRequest("details." + field.key(), field.label() + " " + problem);
            out.put(field.key(), value);
        }
        return out;
    }
}
