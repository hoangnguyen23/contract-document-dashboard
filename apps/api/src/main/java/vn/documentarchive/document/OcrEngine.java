package vn.documentarchive.document;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.imageio.ImageIO;
import net.sourceforge.tess4j.Tesseract;
import net.sourceforge.tess4j.TesseractException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Reads Vietnamese text from scans and photos with Tesseract. It needs the "vie" language file in
 * {@code archive.ocr.tessdata}; without it OCR is switched off and uploads are simply not read.
 */
@Component
public class OcrEngine {
    private static final Logger LOG = LoggerFactory.getLogger(OcrEngine.class);
    /** Scanned PDFs are read up to this many pages; later pages rarely matter for finding a document. */
    static final int MAX_PAGES = 10;
    private static final int MAX_SIDE = 4000;

    private final boolean available;
    private final Path tessdata;
    private Tesseract tesseract;

    public OcrEngine(@Value("${archive.ocr.enabled:true}") boolean enabled, @Value("${archive.ocr.tessdata}") String tessdata) {
        this.tessdata = Path.of(tessdata).toAbsolutePath().normalize();
        boolean model = Files.isRegularFile(this.tessdata.resolve("vie.traineddata"));
        this.available = enabled && model;
        if (enabled && !model)
            LOG.warn("OCR is off: {} has no vie.traineddata. Run scripts/start-demo.ps1 or see apps/api/README.md.", this.tessdata);
    }

    public boolean available() {
        return available;
    }

    /** Tesseract instances are not thread safe; the single OCR worker is the only caller. */
    String read(byte[] bytes, String contentType) throws IOException, TesseractException {
        return read(bytes, contentType, MAX_PAGES);
    }

    synchronized String read(byte[] bytes, String contentType, int maxPages) throws IOException, TesseractException {
        init();
        StringBuilder text = new StringBuilder();
        if (contentType.equals("application/pdf")) {
            try (var pdf = Loader.loadPDF(bytes)) {
                var renderer = new PDFRenderer(pdf);
                int pages = Math.min(pdf.getNumberOfPages(), maxPages);
                for (int i = 0; i < pages; i++) {
                    text.append(tesseract.doOCR(renderer.renderImageWithDPI(i, 300, ImageType.GRAY)).strip()).append("\n\n");
                }
            }
        } else {
            BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
            if (image == null) throw new IOException("Unreadable image");
            text.append(tesseract.doOCR(shrink(image)).strip());
        }
        return text.toString().strip();
    }

    /** Text read from one page image, and how sure Tesseract was of its words on average (0–100). */
    public record PageReading(String text, double confidence, int words) {}

    /** Reads one page image: the words with their confidence (to tell which way up the page is), or the full text. */
    synchronized PageReading readPage(BufferedImage image, boolean fullText) throws TesseractException {
        init();
        // Full text first: reading the words afterwards leaves Tesseract set up for word boxes only.
        String text = fullText ? tesseract.doOCR(image).strip() : null;
        var words = tesseract.getWords(image, 3);
        double sum = 0;
        int counted = 0;
        for (var w : words) {
            String t = w.getText() == null ? "" : w.getText().strip();
            if (t.length() < 2) continue;
            // Long words count more: upside-down text yields short fragments read with false confidence.
            sum += w.getConfidence() * Math.min(t.length(), 8);
            counted += Math.min(t.length(), 8);
        }
        double confidence = counted == 0 ? 0 : sum / counted;
        return new PageReading(text, confidence, words.size());
    }

    private void init() {
        if (tesseract != null) return;
        tesseract = new Tesseract();
        tesseract.setDatapath(tessdata.toString());
        tesseract.setLanguage("vie");
        tesseract.setOcrEngineMode(1);
        tesseract.setVariable("user_defined_dpi", "300");
    }

    /** Very large photos are scaled down; Tesseract gains nothing above ~4000 px and memory use grows fast. */
    private static BufferedImage shrink(BufferedImage image) {
        int side = Math.max(image.getWidth(), image.getHeight());
        if (side <= MAX_SIDE) return image;
        double scale = (double) MAX_SIDE / side;
        int w = (int) (image.getWidth() * scale), h = (int) (image.getHeight() * scale);
        var out = new BufferedImage(w, h, BufferedImage.TYPE_BYTE_GRAY);
        var g = out.createGraphics();
        g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION, java.awt.RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(image, 0, 0, w, h, null);
        g.dispose();
        return out;
    }
}
