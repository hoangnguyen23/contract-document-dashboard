package vn.documentarchive.document;

import java.awt.AlphaComposite;
import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.cos.COSDictionary;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.PDResources;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;
import vn.documentarchive.common.Actor;

/**
 * Stamps the name of the person, their branch, the time and their address across every page of a file they view or
 * download, so a photo or copy that leaks can be traced back. Signed PDFs are stamped in an incremental update: the
 * signed bytes stay untouched and each signature still verifies, shown as "file extended after signing".
 * The stored file is never changed.
 */
public final class Watermarker {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private Watermarker() {}

    /** The stamp text for a person at this moment: name, user name, branch, time (Vietnam) and IP. Without diacritics, for the PDF base fonts. */
    public static String line(Actor actor, String branchCode) {
        String time = ZonedDateTime.now(ZoneId.of("Asia/Ho_Chi_Minh")).format(TIME);
        return ascii(actor.displayName()) + " - " + actor.username() + " - " + (branchCode == null ? "Toan he thong" : branchCode)
                + " - " + time + (actor.ipAddress() == null ? "" : " - " + actor.ipAddress());
    }

    /** The file with the stamp, or the file unchanged when it is of a kind that cannot be stamped or cannot be read. */
    public static byte[] stamp(byte[] file, String contentType, String line) {
        try {
            return switch (contentType) {
                case "application/pdf" -> pdf(file, line);
                case "image/jpeg" -> image(file, line, "jpg");
                case "image/png" -> image(file, line, "png");
                default -> file;
            };
        } catch (IOException | RuntimeException ex) {
            return file;
        }
    }

    private static byte[] pdf(byte[] file, String line) throws IOException {
        try (PDDocument document = Loader.loadPDF(file)) {
            boolean signed = !document.getSignatureDictionaries().isEmpty();
            var font = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
            var faint = new PDExtendedGraphicsState();
            faint.setNonStrokingAlphaConstant(0.16f);
            for (PDPage page : document.getPages()) {
                PDRectangle box = page.getCropBox();
                float diagonal = (float) Math.hypot(box.getWidth(), box.getHeight());
                float size = Math.max(9f, Math.min(22f, diagonal / 48f));
                float width = font.getStringWidth(line) / 1000f * size;
                double angle = Math.atan2(box.getHeight(), box.getWidth());
                try (var stream = new PDPageContentStream(document, page, PDPageContentStream.AppendMode.APPEND, true, true)) {
                    stream.setGraphicsStateParameters(faint);
                    stream.setNonStrokingColor(0.75f, 0.1f, 0.1f);
                    stream.beginText();
                    stream.setFont(font, size);
                    // Three copies along the diagonal: centre, and a third of the way either side.
                    for (int i = -1; i <= 1; i++) {
                        float cx = box.getLowerLeftX() + box.getWidth() / 2 + i * box.getWidth() / 3;
                        float cy = box.getLowerLeftY() + box.getHeight() / 2 + i * box.getHeight() / 3;
                        var matrix = Matrix.getRotateInstance(angle, cx, cy);
                        matrix.translate(-width / 2, -size / 2);
                        stream.setTextMatrix(matrix);
                        stream.showText(line);
                    }
                    stream.endText();
                }
                if (signed) markChanged(page);
            }
            var out = new ByteArrayOutputStream();
            if (signed) {
                document.getDocumentCatalog().getCOSObject().setNeedToBeUpdated(true);
                document.getPages().getCOSObject().setNeedToBeUpdated(true);
                document.saveIncremental(out);
            } else {
                document.save(out);
            }
            return out.toByteArray();
        }
    }

    /** Flags what an appended content stream touches, so an incremental save writes it. */
    private static void markChanged(PDPage page) {
        COSDictionary dict = page.getCOSObject();
        dict.setNeedToBeUpdated(true);
        PDResources resources = page.getResources();
        if (resources != null) {
            resources.getCOSObject().setNeedToBeUpdated(true);
            for (COSName kind : new COSName[] {COSName.EXT_G_STATE, COSName.FONT}) {
                var sub = resources.getCOSObject().getCOSDictionary(kind);
                if (sub != null) sub.setNeedToBeUpdated(true);
            }
        }
        var contents = dict.getDictionaryObject(COSName.CONTENTS);
        if (contents instanceof org.apache.pdfbox.cos.COSUpdateInfo info) info.setNeedToBeUpdated(true);
    }

    private static byte[] image(byte[] file, String line, String format) throws IOException {
        BufferedImage source = ImageIO.read(new ByteArrayInputStream(file));
        if (source == null) return file;
        int w = source.getWidth(), h = source.getHeight();
        var image = new BufferedImage(w, h, format.equals("png") ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        try {
            g.drawImage(source, 0, 0, null);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            int size = Math.max(12, (int) (Math.hypot(w, h) / 48));
            g.setFont(new Font(Font.SANS_SERIF, Font.BOLD, size));
            g.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, 0.22f));
            g.setColor(new Color(190, 25, 25));
            int width = g.getFontMetrics().stringWidth(line);
            double angle = -Math.atan2(h, w);
            for (int i = -1; i <= 1; i++) {
                var saved = g.getTransform();
                g.transform(AffineTransform.getRotateInstance(angle, w / 2.0 + i * w / 3.0, h / 2.0 - i * h / 3.0));
                g.drawString(line, (int) (w / 2.0 + i * w / 3.0 - width / 2.0), (int) (h / 2.0 - i * h / 3.0 + size / 2.0));
                g.setTransform(saved);
            }
        } finally {
            g.dispose();
        }
        var out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    private static String ascii(String value) {
        if (value == null) return "";
        String folded = java.text.Normalizer.normalize(value.replace('đ', 'd').replace('Đ', 'D'), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "");
        return folded.replaceAll("[^\\x20-\\x7E]", "");
    }
}
