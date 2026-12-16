package vn.documentarchive.dossier;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.Calendar;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;

/**
 * A plain A4 record in Vietnamese (seal record, disposal record), laid out top to bottom with wrapping and new pages,
 * then signed with the archive's seal key.
 */
final class RecordPdf implements AutoCloseable {
    private static final float MARGIN = 56;
    private final PDDocument doc = new PDDocument();
    final PDFont regular;
    final PDFont bold;
    private PDPageContentStream out;
    private float y;

    RecordPdf() throws IOException {
        regular = font("/fonts/DejaVuSans.ttf");
        bold = font("/fonts/DejaVuSans-Bold.ttf");
        newPage();
    }

    private PDFont font(String resource) throws IOException {
        try (InputStream in = RecordPdf.class.getResourceAsStream(resource)) {
            if (in == null) throw new IOException("Missing font " + resource);
            return PDType0Font.load(doc, in);
        }
    }

    private static float width() { return PDRectangle.A4.getWidth() - 2 * MARGIN; }

    private void newPage() throws IOException {
        if (out != null) out.close();
        var page = new PDPage(PDRectangle.A4);
        doc.addPage(page);
        out = new PDPageContentStream(doc, page);
        y = PDRectangle.A4.getHeight() - MARGIN;
    }

    void gap(float points) { y -= points; }

    void title(String text) throws IOException { center(text, bold, 15); }

    void center(String text, PDFont font, float size) throws IOException {
        String printable = printable(font, text);
        float textWidth = font.getStringWidth(printable) / 1000 * size;
        write(printable, font, size, (PDRectangle.A4.getWidth() - textWidth) / 2);
    }

    void field(String label, String value) throws IOException { paragraph(label + ": " + (value == null ? "" : value), regular, 10); }

    void heading(String text) throws IOException { paragraph(text, bold, 11); }

    void paragraph(String text, PDFont font, float size) throws IOException {
        StringBuilder current = new StringBuilder();
        for (String word : printable(font, text).split(" ", -1)) {
            String candidate = current.isEmpty() ? word : current + " " + word;
            if (!current.isEmpty() && font.getStringWidth(candidate) / 1000 * size > width()) {
                write(current.toString(), font, size, MARGIN);
                current = new StringBuilder("    " + word);
            } else {
                current = new StringBuilder(candidate);
            }
        }
        write(current.toString(), font, size, MARGIN);
    }

    private void write(String text, PDFont font, float size, float x) throws IOException {
        if (y - size * 1.4f < MARGIN) newPage();
        y -= size * 1.4f;
        out.beginText();
        out.setFont(font, size);
        out.newLineAtOffset(x, y);
        out.showText(text);
        out.endText();
    }

    /** The text with characters the font cannot draw replaced by '?', so an odd file name cannot stop the record. */
    private static String printable(PDFont font, String text) {
        StringBuilder sb = new StringBuilder();
        text.codePoints().forEach(cp -> {
            String ch = new String(Character.toChars(cp));
            try {
                font.encode(ch);
                sb.append(ch);
            } catch (IOException | IllegalArgumentException ex) {
                sb.append('?');
            }
        });
        return sb.toString();
    }

    /** Finishes the document and signs it with the archive seal (a detached CMS signature over the whole file). */
    byte[] signed(SealKey key, String reason, Instant at) throws IOException {
        out.close();
        var unsigned = new ByteArrayOutputStream();
        doc.save(unsigned);
        try (var signedDoc = Loader.loadPDF(unsigned.toByteArray())) {
            var signature = new PDSignature();
            signature.setFilter(PDSignature.FILTER_ADOBE_PPKLITE);
            signature.setSubFilter(PDSignature.SUBFILTER_ADBE_PKCS7_DETACHED);
            signature.setName("Dau niem phong Kho luu tru ho so");
            signature.setReason(reason);
            var calendar = Calendar.getInstance();
            calendar.setTimeInMillis(at.toEpochMilli());
            signature.setSignDate(calendar);
            signedDoc.addSignature(signature, key::sign);
            var result = new ByteArrayOutputStream();
            signedDoc.saveIncremental(result);
            return result.toByteArray();
        }
    }

    @Override
    public void close() throws IOException { doc.close(); }
}
