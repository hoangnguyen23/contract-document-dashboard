package vn.documentarchive.document;

import java.io.IOException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Component;
import vn.documentarchive.common.ApiException;

/** Checks the real file type from its first bytes and pulls searchable text out of PDFs. */
@Component
public class FileInspector {
    public static final int MAX_TEXT = 200_000;
    /** A PDF with less text than this per page is treated as a scan and sent to OCR. */
    private static final int MIN_CHARS_PER_PAGE = 40;

    record Inspection(String text, boolean needsOcr) {}

    String contentType(byte[] bytes) {
        if (bytes.length >= 5 && bytes[0] == '%' && bytes[1] == 'P' && bytes[2] == 'D' && bytes[3] == 'F' && bytes[4] == '-')
            return "application/pdf";
        if (bytes.length >= 3 && (bytes[0] & 0xff) == 0xff && (bytes[1] & 0xff) == 0xd8 && (bytes[2] & 0xff) == 0xff)
            return "image/jpeg";
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
        if (bytes.length >= 8) {
            boolean match = true;
            for (int i = 0; i < 8; i++) match &= bytes[i] == png[i];
            if (match) return "image/png";
        }
        throw ApiException.badRequest("file", "Chỉ chấp nhận tệp PDF, JPEG hoặc PNG.");
    }

    /** The PDF text layer, and whether the file still needs OCR (images, and PDFs that are mostly scans). */
    Inspection inspect(byte[] bytes, String contentType) {
        if (!contentType.equals("application/pdf")) return new Inspection(null, true);
        try (var pdf = Loader.loadPDF(bytes)) {
            var stripper = new PDFTextStripper();
            stripper.setEndPage(50);
            String text = stripper.getText(pdf).replace('\0', ' ').strip();
            int pages = Math.min(Math.max(pdf.getNumberOfPages(), 1), 50);
            boolean scanned = text.replaceAll("\\s+", "").length() < MIN_CHARS_PER_PAGE * pages;
            if (text.length() > MAX_TEXT) text = text.substring(0, MAX_TEXT);
            return new Inspection(text.isEmpty() ? null : text, scanned);
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp PDF. Tệp có thể bị hỏng hoặc được đặt mật khẩu.");
        }
    }
}
