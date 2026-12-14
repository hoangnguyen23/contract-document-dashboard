package vn.documentarchive.document;

import java.io.IOException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Component;
import vn.documentarchive.common.ApiException;

/** Checks the real file type from its first bytes and pulls searchable text out of PDFs. */
@Component
class FileInspector {
    static final int MAX_TEXT = 200_000;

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

    /** Combines the PDF text layer with OCR text the browser produced for scans and photos. */
    String searchableText(byte[] bytes, String contentType, String ocrText) {
        StringBuilder text = new StringBuilder();
        if (contentType.equals("application/pdf")) {
            try (var pdf = Loader.loadPDF(bytes)) {
                var stripper = new PDFTextStripper();
                stripper.setEndPage(50);
                text.append(stripper.getText(pdf).strip());
            } catch (IOException ex) {
                throw ApiException.badRequest("file", "Không đọc được tệp PDF. Tệp có thể bị hỏng hoặc được đặt mật khẩu.");
            }
        }
        if (ocrText != null && !ocrText.isBlank()) {
            if (!text.isEmpty()) text.append('\n');
            text.append(ocrText.strip());
        }
        if (text.isEmpty()) return null;
        String result = text.toString().replace('\0', ' ');
        return result.length() > MAX_TEXT ? result.substring(0, MAX_TEXT) : result;
    }
}
