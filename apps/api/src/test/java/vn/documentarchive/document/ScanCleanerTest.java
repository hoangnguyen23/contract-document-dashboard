package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.Color;
import java.awt.image.BufferedImage;
import org.junit.jupiter.api.Test;

class ScanCleanerTest {

    private static BufferedImage desk(int w, int h) {
        var image = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setColor(new Color(0x7a, 0x75, 0x6c));
        g.fillRect(0, 0, w, h);
        g.dispose();
        return image;
    }

    private static void paper(BufferedImage image, int x, int y, int w, int h) {
        var g = image.createGraphics();
        g.setColor(new Color(0xf6, 0xf3, 0xea));
        g.fillRect(x, y, w, h);
        g.setColor(Color.DARK_GRAY);
        g.setFont(new java.awt.Font(java.awt.Font.SERIF, java.awt.Font.PLAIN, 20));
        for (int line = y + 50; line < y + h - 30; line += 30) g.drawString("Ben duoc uy quyen thuc hien cac cong viec sau day tai Ngan hang", x + 40, line);
        g.dispose();
    }

    @Test
    void trimsTheDeskAroundAFullPage() {
        var image = desk(1000, 1400);
        paper(image, 60, 50, 880, 1300);
        assertThat(ScanCleaner.paperBounds(image)).isNotNull().satisfies(b -> {
            assertThat(b[0]).isBetween(50, 70);
            assertThat(b[2]).isBetween(860, 900);
        });
    }

    @Test
    void findsASmallPaperOnALargeDesk() {
        // A one-table list or a receipt: a short sheet in the middle of an A4 scan, mostly desk around it.
        var image = desk(1000, 1400);
        paper(image, 60, 520, 880, 330);
        int[] b = ScanCleaner.paperBounds(image);
        assertThat(b).isNotNull();
        assertThat(b[1]).isBetween(500, 540);
        assertThat(b[3]).isBetween(310, 350);
    }

    @Test
    void leavesAPlainPageAlone() {
        var image = new BufferedImage(1000, 1400, BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0, 0, 1000, 1400);
        g.dispose();
        paper(image, 0, 0, 1000, 1400);
        assertThat(ScanCleaner.paperBounds(image)).isNull();
    }
}
