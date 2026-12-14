package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class FieldExtractorTest {

    @Test
    void readsAContractHeader() {
        var f = FieldExtractor.extract("""
                NGÂN HÀNG TMCP KIỂM THỬ                CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                Số: 125/2026/HĐTD-B01                   Hà Nội, ngày 15 tháng 3 năm 2026
                HỢP ĐỒNG TÍN DỤNG
                Bên vay: CÔNG TY TNHH THƯƠNG MẠI MINH ANH
                Mã số thuế: 0101234567
                Hợp đồng có hiệu lực đến ngày 15/03/2027.
                """);
        assertThat(f.documentNumber()).isEqualTo("125/2026/HĐTD-B01");
        assertThat(f.issuedOn()).isEqualTo(LocalDate.of(2026, 3, 15));
        assertThat(f.expiresOn()).isEqualTo(LocalDate.of(2027, 3, 15));
        assertThat(f.taxCode()).isEqualTo("0101234567");
        assertThat(f.companyName()).isEqualTo("CÔNG TY TNHH THƯƠNG MẠI MINH ANH");
    }

    @Test
    void readsABusinessRegistrationCertificate() {
        var f = FieldExtractor.extract("""
                GIẤY CHỨNG NHẬN ĐĂNG KÝ DOANH NGHIỆP
                CÔNG TY CỔ PHẦN
                Mã số doanh nghiệp: 0 1 0 9 8 7 6 5 4 3
                Đăng ký lần đầu: ngày 02 tháng 01 năm 2019
                1. Tên công ty
                Tên công ty viết bằng tiếng Việt: CÔNG TY CỔ PHẦN XÂY DỰNG HẢI ĐĂNG Tên viết tắt: HAI DANG JSC
                Ngày cấp: 20/05/2025
                """);
        assertThat(f.taxCode()).isEqualTo("0109876543");
        assertThat(f.companyName()).isEqualTo("CÔNG TY CỔ PHẦN XÂY DỰNG HẢI ĐĂNG");
        assertThat(f.issuedOn()).isEqualTo(LocalDate.of(2025, 5, 20));
        assertThat(f.expiresOn()).isNull();
        assertThat(f.documentNumber()).isNull();
    }

    @Test
    void worksWithoutDiacriticsAndIgnoresNonsense() {
        var f = FieldExtractor.extract("Giay uy quyen so: UQ-07/2026 ngay 01/02/2026, MST 0312345678-001, co gia tri den 31/12/2026");
        assertThat(f.documentNumber()).isEqualTo("UQ-07/2026");
        assertThat(f.taxCode()).isEqualTo("0312345678-001");
        assertThat(f.issuedOn()).isEqualTo(LocalDate.of(2026, 2, 1));
        assertThat(f.expiresOn()).isEqualTo(LocalDate.of(2026, 12, 31));

        var none = FieldExtractor.extract("Số lượng: 3 bản. Ngày 31/02/2026 không tồn tại. Số tiền 500.000.000 đồng.");
        assertThat(none.issuedOn()).isNull();
        assertThat(none.documentNumber()).isNull();
        assertThat(FieldExtractor.extract(null).isEmpty()).isTrue();
    }
}
