package vn.documentarchive.extraction;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.extraction.FieldCatalog.Kind;

class GroundingTest {
    private static final String CONTRACT = """
            NGÂN HÀNG TMCP HƯNG THỊNH                      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
            Số: 118/2026/HĐTD-HTB.HN                      Hà Nội, ngày 10 tháng 12 năm 2026
            HỢP ĐỒNG TÍN DỤNG HẠN MỨC
            BÊN VAY: CÔNG TY TNHH THƯƠNG MẠI MINH ANH
            Mã số doanh nghiệp: 0101234567
            Người đại diện: Ông/Bà Nguyễn Văn An – Chức vụ: Giám đốc
            1. Ngân hàng cấp cho Bên vay hạn mức tín dụng tối đa 12.000.000.000 đồng (Bằng chữ: Mười hai tỷ đồng).
            Lãi suất áp dụng cho kỳ đầu tiên là 7,9%/năm.
            Thời hạn duy trì hạn mức: kể từ ngày ký Hợp đồng đến hết ngày 10/12/2027.
            Phí bảo lãnh 2.500.000 đồng (Bằng chữ: Ba triệu đồng).""";

    @Test
    void readsAmountsWrittenInWords() {
        assertThat(VietnameseNumbers.parse("Mười hai tỷ đồng")).isEqualTo(12_000_000_000L);
        assertThat(VietnameseNumbers.parse("ba tỷ đồng")).isEqualTo(3_000_000_000L);
        assertThat(VietnameseNumbers.parse("Hai tỷ năm trăm triệu đồng chẵn")).isEqualTo(2_500_000_000L);
        assertThat(VietnameseNumbers.parse("Một trăm tám mươi sáu tỷ năm trăm triệu đồng")).isEqualTo(186_500_000_000L);
        assertThat(VietnameseNumbers.parse("Mười tám tỷ sáu trăm năm mươi triệu đồng")).isEqualTo(18_650_000_000L);
        assertThat(VietnameseNumbers.parse("một nghìn không trăm linh năm")).isEqualTo(1005L);
        assertThat(VietnameseNumbers.parse("hai mươi mốt")).isEqualTo(21L);
        assertThat(VietnameseNumbers.parse("một trăm linh tư")).isEqualTo(104L);
        assertThat(VietnameseNumbers.parse("hai ba")).isNull();
        assertThat(VietnameseNumbers.parse("đến hết ngày")).isNull();
    }

    @Test
    void normalizesEachKind() {
        assertThat(Values.normalize(Kind.MONEY, "12.000.000.000 đồng (Bằng chữ: Mười hai tỷ đồng)")).isEqualTo("12000000000");
        assertThat(Values.normalize(Kind.MONEY, "3 tỷ đồng")).isEqualTo("3000000000");
        assertThat(Values.normalize(Kind.MONEY, "Ba tỷ đồng")).isEqualTo("3000000000");
        assertThat(Values.normalize(Kind.DATE, "10/12/2027")).isEqualTo("2027-12-10");
        assertThat(Values.normalize(Kind.DATE, "ngày 10 tháng 12 năm 2026")).isEqualTo("2026-12-10");
        assertThat(Values.normalize(Kind.DATE, "sắp tới")).isNull();
        assertThat(Values.normalize(Kind.PERCENT, "7.9 %/năm")).isEqualTo("7,9%/năm");
        assertThat(Values.normalize(Kind.CODE, "Số: 118/2026/HĐTD-HTB.HN.")).isEqualTo("118/2026/HĐTD-HTB.HN");
        assertThat(Values.normalize(Kind.PERSON, "Ông/Bà: VÕ MINH TUẤN – Chức vụ: Giám đốc, Địa chỉ: 45 Nguyễn Huệ")).isEqualTo("Võ Minh Tuấn");
        assertThat(Values.normalize(Kind.PERSON, "Bà Trần Thị Kim Ngân")).isEqualTo("Trần Thị Kim Ngân");
        assertThat(Values.formatProblem(Kind.TEXT, "không")).isNotNull();
        assertThat(Values.formatProblem(Kind.TAX_CODE, "010123456")).isNotNull();
        assertThat(Values.formatProblem(Kind.TAX_CODE, "0101234567-001")).isNull();
        assertThat(Values.same(Kind.TEXT, "Ông Nguyễn Văn An", "NGUYỄN VĂN AN")).isTrue();
        assertThat(Values.same(Kind.TEXT, "Nguyễn Văn An", "Nguyễn Văn Ba")).isFalse();
    }

    @Test
    void findsValuesInTheTextAndRejectsMadeUpOnes() {
        var number = Grounding.locate(Kind.CODE, "118/2026/HĐTD-HTB.HN", CONTRACT);
        assertThat(CONTRACT.substring(number.start(), number.end())).isEqualTo("118/2026/HĐTD-HTB.HN");
        assertThat(number.exact()).isTrue();
        // Written without diacritics by the model: still found, but marked as not exact.
        assertThat(Grounding.locate(Kind.TEXT, "Cong ty TNHH Thuong mai Minh Anh", CONTRACT).exact()).isFalse();
        assertThat(Grounding.locate(Kind.TEXT, "Công ty TNHH Thương mại Minh Anh", CONTRACT).exact()).isTrue();

        var amount = Grounding.locate(Kind.MONEY, "12000000000", CONTRACT);
        assertThat(amount.wordsAgree()).isTrue();
        assertThat(CONTRACT.substring(amount.start(), amount.end())).startsWith("12.000.000.000 đồng").endsWith("Mười hai tỷ");
        // Figures and words disagree: found, but flagged.
        var fee = Grounding.locate(Kind.MONEY, "2500000", CONTRACT);
        assertThat(fee.wordsAgree()).isFalse();
        assertThat(fee.note()).contains("3.000.000");

        assertThat(CONTRACT.substring(Grounding.locate(Kind.DATE, "2027-12-10", CONTRACT).start()).startsWith("10/12/2027")).isTrue();
        assertThat(Grounding.locate(Kind.DATE, "2026-12-10", CONTRACT)).isNotNull();
        assertThat(Grounding.locate(Kind.PERCENT, "7,9%/năm", CONTRACT)).isNotNull();
        assertThat(Grounding.locate(Kind.TAX_CODE, "0101234567", CONTRACT)).isNotNull();

        // Made up: none of these are in the text.
        assertThat(Grounding.locate(Kind.MONEY, "15000000000", CONTRACT)).isNull();
        assertThat(Grounding.locate(Kind.DATE, "2028-01-01", CONTRACT)).isNull();
        assertThat(Grounding.locate(Kind.TEXT, "Trần Thị Bình", CONTRACT)).isNull();
        assertThat(Grounding.locate(Kind.TAX_CODE, "0109999999", CONTRACT)).isNull();
        assertThat(Grounding.locate(Kind.PERCENT, "8,5%", CONTRACT)).isNull();
    }

    @Test
    void findsAListPartByPart() {
        String text = "NỘI DUNG ỦY QUYỀN\n1. Ký séc, ủy nhiệm chi từ tài khoản của Công ty;\n2. Nhận sổ phụ, sao kê tài khoản.";
        assertThat(Grounding.locate(Kind.TEXT, "Ký séc, ủy nhiệm chi từ tài khoản của Công ty; Nhận sổ phụ, sao kê tài khoản", text)).isNotNull();
        assertThat(Grounding.locate(Kind.TEXT, "Ký séc, ủy nhiệm chi; Vay vốn không giới hạn", text)).isNull();
    }

    @Test
    void cleansWhatPeopleSave() {
        assertThat(FieldCatalog.clean("HOP_DONG", Map.of("amount", "12.000.000.000", "interestRate", "7,9%/năm", "taxCode", "0101234567")))
                .containsExactly(Map.entry("amount", "12000000000"), Map.entry("interestRate", "7,9%/năm"));
        try {
            FieldCatalog.clean("DKKD", Map.of("taxCode", "12345"));
            throw new AssertionError("expected a format error");
        } catch (ApiException ex) {
            assertThat(ex.field()).isEqualTo("details.taxCode");
        }
    }
}
