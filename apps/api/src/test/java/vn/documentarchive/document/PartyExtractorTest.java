package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class PartyExtractorTest {

    @Test
    void readsRepresentativeAndCapitalFromRegistration() {
        String text = """
                GIẤY CHỨNG NHẬN ĐĂNG KÝ DOANH NGHIỆP
                2. Địa chỉ trụ sở chính
                3. Vốn điều lệ
                Vốn điều lệ: 15.000.000.000 đồng. Bằng chữ: Mười lăm tỷ đồng.
                5. Người đại diện theo pháp luật của công ty
                Họ và tên: NGUYỄN VĂN AN   Giới tính: Nam
                Chức danh: Giám đốc""";
        assertThat(PartyExtractor.legalRepresentative(text)).isEqualTo("nguyen van an");
        assertThat(PartyExtractor.charterCapital(text)).isEqualTo(15_000_000_000L);
    }

    @Test
    void readsBothSidesOfAPowerOfAttorney() {
        String text = """
                GIẤY ỦY QUYỀN
                BÊN ỦY QUYỀN
                Ông/Bà: Đỗ Văn Hùng – Chức vụ: Tổng Giám đốc
                BÊN ĐƯỢC ỦY QUYỀN
                Ông/Bà: Trịnh Quốc Bảo – Chức vụ: Phó Tổng Giám đốc""";
        assertThat(PartyExtractor.grantor(text)).isEqualTo("do van hung");
        assertThat(PartyExtractor.grantee(text)).isEqualTo("trinh quoc bao");
        assertThat(PartyExtractor.mentions("Đại diện: Ông TRỊNH QUỐC BẢO", "trinh quoc bao")).isTrue();
        assertThat(PartyExtractor.foldName("Ông Đỗ Văn Hùng")).isEqualTo("do van hung");
    }

    @Test
    void returnsNothingWhenAbsent() {
        assertThat(PartyExtractor.legalRepresentative("Hợp đồng mua bán")).isNull();
        assertThat(PartyExtractor.grantor(null)).isNull();
        assertThat(PartyExtractor.charterCapital("vốn điều lệ chưa góp")).isNull();
    }
}
