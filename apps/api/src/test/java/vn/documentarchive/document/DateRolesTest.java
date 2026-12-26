package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class DateRolesTest {
    @Test
    void tellsTheIssueDateFromTheOtherDates() {
        String text = "CÔNG TY TNHH AN BÌNH\nHà Nội, ngày 05 tháng 03 năm 2026\nCăn cứ Hợp đồng số 11/2025/HĐ ngày 10/01/2025;\n"
                + "Ông Trần Văn Nam, sinh ngày 02/02/1980.\nGiấy này có hiệu lực đến hết ngày 05/03/2027.";
        LocalDate issued = LocalDate.of(2026, 3, 5);
        assertThat(DateRoles.issued(text, "GIAY_UY_QUYEN")).isEqualTo(issued);
        assertThat(DateRoles.expires(text, issued)).isEqualTo(LocalDate.of(2027, 3, 5));
        assertThat(DateRoles.issueScore(text, LocalDate.of(1980, 2, 2), "GIAY_UY_QUYEN")).isZero();
        assertThat(DateRoles.issueScore(text, LocalDate.of(2025, 1, 10), "GIAY_UY_QUYEN")).isLessThan(DateRoles.LABELLED);
    }

    @Test
    void readsTheNumberAndDateOnTheTitleLine() {
        assertThat(DateRoles.issued("HỢP ĐỒNG TÍN DỤNG Số: 21/2026/HĐTD ngày 01/02/2026. Ký lại ngày 02 tháng 03 năm 2026.", "HOP_DONG"))
                .isEqualTo(LocalDate.of(2026, 2, 1));
        // A clearer label still wins over a contract named at the top.
        assertThat(DateRoles.issued("Hợp đồng tín dụng số 21/2025/HĐTD ngày 01/02/2025\nHôm nay, ngày 05/03/2026, hai bên ký phụ lục.", "HOP_DONG"))
                .isEqualTo(LocalDate.of(2026, 3, 5));
    }

    @Test
    void takesTheEndOfAPeriodAndNotADeadline() {
        assertThat(DateRoles.expires("Thời hạn thuê: từ ngày 01/02/2026 đến ngày 31/01/2029.", null)).isEqualTo(LocalDate.of(2029, 1, 31));
        assertThat(DateRoles.expires("Bên B nộp báo cáo trước ngày 30/06/2026.", null)).isNull();
    }
}
