package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class SearchTextTest {

    @Test
    void foldRemovesVietnameseDiacriticsAndKeepsLength() {
        String text = "Giấy Ủy Quyền Đặc Biệt";
        assertThat(DocumentController.fold(text)).isEqualTo("giay uy quyen dac biet");
        assertThat(DocumentController.fold(text)).hasSameSizeAs(text);
    }

    @Test
    void searchWordsAreFoldedDeduplicatedAndCapped() {
        assertThat(DocumentController.searchWords("  Hợp đồng, HOP dong;  15/2026 ")).containsExactly("hop", "dong", "15", "2026");
        assertThat(DocumentController.searchWords("a b c d e f g h i j")).hasSize(8);
        assertThat(DocumentController.searchWords(" ")).isEmpty();
    }

    @Test
    void snippetShowsTextAroundTheFirstMatchedWord() {
        String text = "x".repeat(200) + " Người được ủy quyền: Trần Văn Bình " + "y".repeat(200);
        String snippet = DocumentController.snippet(text, "uy quyen");
        assertThat(snippet).startsWith("…").endsWith("…").contains("ủy quyền");
        assertThat(DocumentController.snippet(text, "khong co")).isNull();
    }
}
