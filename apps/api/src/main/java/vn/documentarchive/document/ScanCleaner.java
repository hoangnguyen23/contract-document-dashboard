package vn.documentarchive.document;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.graphics.image.JPEGFactory;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import vn.documentarchive.common.ApiException;

/**
 * Tidies a scan before it is filed: drops blank pages (the back of single-sided sheets), turns pages the right way up
 * (Tesseract reads a page and its upside-down copy, the one it is surer of wins), trims the desk around a photographed
 * sheet, and finds where each paper of a whole stack starts, so one file of many papers becomes one document each.
 * Pages that already carry text (born-digital PDFs) keep it and are only checked for being blank.
 */
@Component
public class ScanCleaner {
    private static final Logger LOG = LoggerFactory.getLogger(ScanCleaner.class);
    public static final int MAX_PAGES = 30;
    private static final float DPI = 200;
    /** Share of dark pixels below which a page counts as blank (a few specks of dust are fine). */
    private static final double BLANK_INK = 0.0025;
    /** How much surer Tesseract must be of the turned page before the page is turned. */
    private static final double TURN_MARGIN = 12;
    private static final Pattern MOTTO = Pattern.compile("cong hoa xa hoi chu nghia viet nam");
    private static final Pattern FIRST_PAGE = Pattern.compile("(trang|page) 1 ?(/|tren|of) ?\\d");
    private static final Pattern LATER_PAGE = Pattern.compile("(trang|page) ([2-9]|\\d{2,}) ?(/|tren|of) ?\\d");
    /** Titles that open a paper of their own; a scanned frame or stray marks before the title are allowed. */
    private static final Pattern TITLE = Pattern.compile("(^|\\n)(?:[^a-z\\n]|\\b[a-z]\\b){0,20}(ban sao )?(hop dong|phu luc hop dong|giay uy quyen|giay chung nhan dang ky|bien ban|"
            + "nghi quyet|giay de nghi|don de nghi|bao cao tai chinh|dieu le|thu bao lanh|can cuoc|bang ke|phuong an (kinh doanh|su dung von)|quyet dinh)");

    public record PageInfo(int index, boolean kept, boolean blank, int rotation, boolean cropped, boolean textLayer, boolean startsDocument,
                           String reason, String textStart, double ink) {}
    public record Segment(int fromPage, int toPage, String text) {}
    public record Result(List<PageInfo> pages, List<Segment> segments, byte[] pdf, int originalPages, int keptPages, boolean ocr) {}

    private final OcrEngine ocr;

    public ScanCleaner(OcrEngine ocr) {
        this.ocr = ocr;
    }

    public Result clean(byte[] bytes, String contentType) {
        var pages = new ArrayList<PageInfo>();
        var texts = new ArrayList<String>();
        int original;
        try (var out = new PDDocument()) {
            if (contentType.equals("application/pdf")) {
                try (var pdf = Loader.loadPDF(bytes)) {
                    original = pdf.getNumberOfPages();
                    if (original > MAX_PAGES)
                        throw ApiException.badRequest("file", "Tệp có " + original + " trang; mỗi lần chỉ tách được tối đa " + MAX_PAGES + " trang.");
                    var renderer = new PDFRenderer(pdf);
                    var stripper = new PDFTextStripper();
                    for (int i = 0; i < original; i++) {
                        stripper.setStartPage(i + 1);
                        stripper.setEndPage(i + 1);
                        String layer = stripper.getText(pdf).replace('\0', ' ').strip();
                        BufferedImage image = renderer.renderImageWithDPI(i, DPI, ImageType.RGB);
                        if (layer.replaceAll("\\s+", "").length() >= 40) {
                            double ink = ink(image);
                            pages.add(new PageInfo(i + 1, true, false, 0, false, true, false, null, start(layer), ink));
                            texts.add(layer);
                            out.importPage(pdf.getPage(i));
                        } else {
                            process(i + 1, image, out, pages, texts);
                        }
                    }
                }
            } else {
                original = 1;
                BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
                if (image == null) throw ApiException.badRequest("file", "Không đọc được ảnh.");
                process(1, toRgb(image), out, pages, texts);
            }
            if (out.getNumberOfPages() == 0) throw ApiException.badRequest("file", "Mọi trang trong tệp đều trắng.");
            var marked = markStarts(pages, texts);
            var segments = segments(marked, texts);
            var buffer = new ByteArrayOutputStream();
            out.save(buffer);
            return new Result(marked, segments, buffer.toByteArray(), original, out.getNumberOfPages(), ocr.available());
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp. Tệp có thể bị hỏng hoặc được đặt mật khẩu.");
        }
    }

    /** A page that is only a picture: blank check, turn, trim, read. */
    private void process(int index, BufferedImage image, PDDocument out, List<PageInfo> pages, List<String> texts) throws IOException {
        double ink = ink(image);
        if (ink < BLANK_INK) {
            pages.add(new PageInfo(index, false, true, 0, false, false, false, "Trang trắng, đã bỏ", null, ink));
            return;
        }
        BufferedImage page = image;
        boolean cropped = false;
        var paper = paperBounds(image);
        if (paper != null) {
            page = image.getSubimage(paper[0], paper[1], paper[2], paper[3]);
            cropped = true;
        }
        int rotation = 0;
        String text = "";
        if (ocr.available()) {
            try {
                rotation = orientation(page);
                if (rotation != 0) page = rotate(page, rotation);
                text = ocr.readPage(gray(page), true).text();
            } catch (Exception | UnsatisfiedLinkError ex) {
                LOG.warn("OCR while cleaning a scan failed: {}", ex.toString());
            }
        }
        pages.add(new PageInfo(index, true, false, rotation, cropped, false, false, null, start(text), ink));
        texts.add(text);
        addImagePage(out, page);
    }

    /** Which way to turn the page (0, 90, 180 or 270 degrees clockwise) so its text reads best. */
    private int orientation(BufferedImage page) throws Exception {
        BufferedImage small = gray(scale(page, 1100));
        double upright = ocr.readPage(small, false).confidence();
        if (upright >= 75) return 0;
        double flipped = ocr.readPage(rotate(small, 180), false).confidence();
        int best = 0;
        double bestScore = upright;
        if (flipped > bestScore + TURN_MARGIN) { best = 180; bestScore = flipped; }
        if (bestScore < 55) {
            for (int angle : new int[] {90, 270}) {
                double score = ocr.readPage(rotate(small, angle), false).confidence();
                if (score > bestScore + TURN_MARGIN) { best = angle; bestScore = score; }
            }
        }
        return best;
    }

    /** Marks the pages that open a new paper: the national motto, a document title at the top, or "page 1 of n". */
    private static List<PageInfo> markStarts(List<PageInfo> pages, List<String> texts) {
        var result = new ArrayList<PageInfo>();
        int kept = 0;
        for (PageInfo p : pages) {
            if (!p.kept()) { result.add(p); continue; }
            String folded = DocumentController.fold(texts.get(kept));
            String top = folded.substring(0, Math.min(folded.length(), 600));
            String reason = null;
            if (kept == 0) reason = "Trang đầu tệp";
            else if (LATER_PAGE.matcher(top).find() || LATER_PAGE.matcher(tail(folded)).find()) reason = null;
            else if (MOTTO.matcher(top).find()) reason = "Có quốc hiệu ở đầu trang";
            else if (FIRST_PAGE.matcher(top).find() || FIRST_PAGE.matcher(tail(folded)).find()) reason = "Đánh số trang 1";
            else if (TITLE.matcher(top.substring(0, Math.min(top.length(), 250))).find()) reason = "Có tên văn bản ở đầu trang";
            result.add(new PageInfo(p.index(), true, false, p.rotation(), p.cropped(), p.textLayer(), reason != null, reason, p.textStart(), p.ink()));
            kept++;
        }
        return result;
    }

    /** Runs of kept pages (numbered 1.. in the cleaned file) from one start to the next. */
    private static List<Segment> segments(List<PageInfo> pages, List<String> texts) {
        var segments = new ArrayList<Segment>();
        int kept = 0, from = 1;
        var text = new StringBuilder();
        for (PageInfo p : pages) {
            if (!p.kept()) continue;
            kept++;
            if (p.startsDocument() && kept > 1) {
                segments.add(new Segment(from, kept - 1, cut(text.toString())));
                from = kept;
                text.setLength(0);
            }
            text.append(texts.get(kept - 1)).append("\n\n");
        }
        if (kept > 0) segments.add(new Segment(from, kept, cut(text.toString())));
        return segments;
    }

    /** Builds a PDF of pages from..to (1-based, inclusive) of a cleaned file. */
    public static byte[] extract(byte[] pdf, int from, int to) {
        try (var source = Loader.loadPDF(pdf); var out = new PDDocument()) {
            if (from < 1 || to < from || to > source.getNumberOfPages())
                throw ApiException.badRequest("segments", "Khoảng trang " + from + "–" + to + " không có trong tệp.");
            for (int i = from - 1; i < to; i++) out.importPage(source.getPage(i));
            var buffer = new ByteArrayOutputStream();
            out.save(buffer);
            return buffer.toByteArray();
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp PDF.");
        }
    }

    public static int pageCount(byte[] pdf) {
        try (var source = Loader.loadPDF(pdf)) {
            return source.getNumberOfPages();
        } catch (IOException ex) {
            throw ApiException.badRequest("file", "Không đọc được tệp PDF.");
        }
    }

    /**
     * A 64-bit fingerprint of the first page (difference hash of a 9×8 grey thumbnail of the paper area), so the same
     * sheet scanned twice gives nearly the same bits. Null when the file cannot be drawn.
     */
    public static Long pageHash(byte[] bytes, String contentType) {
        try {
            BufferedImage image;
            if (contentType.equals("application/pdf")) {
                try (var pdf = Loader.loadPDF(bytes)) {
                    if (pdf.getNumberOfPages() == 0) return null;
                    image = new PDFRenderer(pdf).renderImageWithDPI(0, 50, ImageType.RGB);
                }
            } else {
                image = ImageIO.read(new ByteArrayInputStream(bytes));
                if (image == null) return null;
                image = toRgb(image);
            }
            var paper = paperBounds(image);
            if (paper != null) image = image.getSubimage(paper[0], paper[1], paper[2], paper[3]);
            var tiny = new BufferedImage(9, 8, BufferedImage.TYPE_BYTE_GRAY);
            Graphics2D g = tiny.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.drawImage(image, 0, 0, 9, 8, null);
            g.dispose();
            long hash = 0;
            var raster = tiny.getRaster();
            for (int y = 0; y < 8; y++)
                for (int x = 0; x < 8; x++)
                    hash = (hash << 1) | (raster.getSample(x, y, 0) > raster.getSample(x + 1, y, 0) ? 1 : 0);
            return hash;
        } catch (IOException | RuntimeException ex) {
            return null;
        }
    }

    /** Share of clearly dark pixels inside the page, ignoring a 4% border where scanner edges and shadows sit. */
    static double ink(BufferedImage image) {
        int w = image.getWidth(), h = image.getHeight();
        int mx = w * 4 / 100, my = h * 4 / 100, dark = 0, total = 0;
        for (int y = my; y < h - my; y += 2) {
            for (int x = mx; x < w - mx; x += 2) {
                int rgb = image.getRGB(x, y);
                int lum = ((rgb >> 16 & 0xff) * 299 + (rgb >> 8 & 0xff) * 587 + (rgb & 0xff) * 114) / 1000;
                if (lum < 140) dark++;
                total++;
            }
        }
        return total == 0 ? 0 : (double) dark / total;
    }

    /**
     * The sheet of paper in a photo: the largest bright band of rows and of columns. Null when the paper already fills
     * the picture (a flat-bed scan) or nothing paper-like is found.
     */
    static int[] paperBounds(BufferedImage image) {
        int w = image.getWidth(), h = image.getHeight();
        int step = Math.max(1, Math.min(w, h) / 600);
        // Columns first, over the whole height: text barely darkens a column. Then rows, only across the paper's
        // columns, so a dense line of text is still mostly paper.
        double[] cols = share(image, step, 0, w, 0, h, true);
        int[] xs = band(cols, step);
        if (xs == null) return null;
        double[] rows = share(image, step, xs[0], Math.min(w, xs[1] + step), 0, h, false);
        int[] ys = band(rows, step);
        if (ys == null) return null;
        int bw = Math.min(w - xs[0], xs[1] - xs[0] + step), bh = Math.min(h - ys[0], ys[1] - ys[0] + step);
        // Only worth trimming when at least 6% of the picture is desk, and what remains is a real page.
        if ((double) bw * bh > 0.94 * w * h || bw < w * 0.3 || bh < h * 0.2) return null;
        return new int[] {xs[0], ys[0], bw, bh};
    }

    /** Share of light (paper-like) pixels in each sampled column (or row) of the given area. */
    private static double[] share(BufferedImage image, int step, int x0, int x1, int y0, int y1, boolean columns) {
        double[] out = new double[columns ? image.getWidth() : image.getHeight()];
        int[] samples = new int[out.length];
        for (int y = y0; y < y1; y += step) {
            for (int x = x0; x < x1; x += step) {
                int rgb = image.getRGB(x, y);
                int lum = ((rgb >> 16 & 0xff) * 299 + (rgb >> 8 & 0xff) * 587 + (rgb & 0xff) * 114) / 1000;
                int i = columns ? x : y;
                // Paper is light; a desk, a table cloth or a hand is not.
                if (lum >= 165) out[i]++;
                samples[i]++;
            }
        }
        for (int i = 0; i < out.length; i++) out[i] = samples[i] == 0 ? 0 : out[i] / samples[i];
        return out;
    }

    /**
     * The longest run of sampled lines that are mostly paper. "Mostly" is relative to the lightest line, so a small
     * paper (an ID copy, a receipt) on a large desk still stands out from the desk around it.
     */
    private static int[] band(double[] share, int step) {
        double lightest = 0;
        for (int i = 0; i < share.length; i += step) lightest = Math.max(lightest, share[i]);
        double threshold = Math.max(0.12, Math.min(0.5, lightest * 0.5));
        int bestStart = -1, bestEnd = -1, start = -1, last = -1;
        for (int i = 0; i < share.length; i += step) {
            boolean paper = share[i] >= threshold;
            if (paper && start < 0) start = i;
            if (paper) last = i;
            if (!paper && start >= 0) {
                if (last - start > bestEnd - bestStart) { bestStart = start; bestEnd = last; }
                start = -1;
            }
        }
        if (start >= 0 && last - start > bestEnd - bestStart) { bestStart = start; bestEnd = last; }
        return bestStart < 0 ? null : new int[] {bestStart, bestEnd};
    }

    private static void addImagePage(PDDocument out, BufferedImage image) throws IOException {
        // Pages are placed at the scan's own size (200 dpi), so a sheet stays A4 when printed.
        float width = image.getWidth() * 72f / DPI, height = image.getHeight() * 72f / DPI;
        var page = new PDPage(new PDRectangle(width, height));
        out.addPage(page);
        var picture = JPEGFactory.createFromImage(out, image, 0.82f);
        try (var stream = new PDPageContentStream(out, page)) {
            stream.drawImage(picture, 0, 0, width, height);
        }
    }

    static BufferedImage rotate(BufferedImage image, int degrees) {
        if (degrees % 360 == 0) return image;
        boolean quarter = degrees == 90 || degrees == 270;
        int w = image.getWidth(), h = image.getHeight();
        var out = new BufferedImage(quarter ? h : w, quarter ? w : h, image.getType() == 0 ? BufferedImage.TYPE_INT_RGB : image.getType());
        Graphics2D g = out.createGraphics();
        var t = new AffineTransform();
        t.translate(out.getWidth() / 2.0, out.getHeight() / 2.0);
        t.rotate(Math.toRadians(degrees));
        t.translate(-w / 2.0, -h / 2.0);
        g.drawImage(image, t, null);
        g.dispose();
        return out;
    }

    private static BufferedImage scale(BufferedImage image, int width) {
        if (image.getWidth() <= width) return image;
        int height = Math.max(1, image.getHeight() * width / image.getWidth());
        var out = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(image, 0, 0, width, height, null);
        g.dispose();
        return out;
    }

    private static BufferedImage gray(BufferedImage image) {
        var out = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_BYTE_GRAY);
        Graphics2D g = out.createGraphics();
        g.drawImage(image, 0, 0, null);
        g.dispose();
        return out;
    }

    private static BufferedImage toRgb(BufferedImage image) {
        if (image.getType() == BufferedImage.TYPE_INT_RGB) return image;
        var out = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        g.drawImage(image, 0, 0, java.awt.Color.WHITE, null);
        g.dispose();
        return out;
    }

    private static String start(String text) {
        if (text == null) return null;
        String flat = text.strip().replaceAll("\\s+", " ");
        return flat.length() > 160 ? flat.substring(0, 160) + "…" : flat;
    }

    private static String tail(String folded) {
        return folded.substring(Math.max(0, folded.length() - 200));
    }

    private static String cut(String text) {
        String t = text.strip();
        return t.length() > 50_000 ? t.substring(0, 50_000) : t;
    }
}
