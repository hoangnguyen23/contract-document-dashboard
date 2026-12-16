package vn.documentarchive.document;

import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;

/**
 * A small picture of the first page of a document's current version, for the grid view. Made on first request and
 * kept, encrypted like the files themselves, next to them in the storage folder. Thumbnails are too small to read
 * the text, so showing them is not logged as viewing the document.
 */
@RestController
@RequestMapping("/api/v1/documents")
public class ThumbnailController {
    private static final Logger LOG = LoggerFactory.getLogger(ThumbnailController.class);
    static final int WIDTH = 200;

    private final JdbcClient jdbc;
    private final BlobStore blobs;
    private final vn.documentarchive.common.AccessGrants access;

    ThumbnailController(JdbcClient jdbc, BlobStore blobs, vn.documentarchive.common.AccessGrants access) {
        this.jdbc = jdbc;
        this.blobs = blobs;
        this.access = access;
    }

    @GetMapping("/{id}/thumbnail")
    ResponseEntity<byte[]> thumbnail(Actor actor, @PathVariable UUID id) {
        var version = jdbc.sql("""
                select v.id, v.content_type, v.scan_status, d.branch_id, d.id
                from documents doc join dossiers d on d.id = doc.dossier_id
                  join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                where doc.id = ? and doc.deleted_at is null""")
                .param(id)
                .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class),
                        rs.getObject(5, UUID.class)})
                .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy tài liệu."));
        access.requireReadDocument(actor, (UUID) version[3], (UUID) version[4], id);
        String scan = (String) version[2];
        if (!scan.equals("CLEAN") && !scan.equals("SKIPPED"))
            throw ApiException.conflict("NO_THUMBNAIL", "Tệp chưa quét xong hoặc nhiễm mã độc nên chưa có ảnh thu nhỏ.");
        UUID versionId = (UUID) version[0];
        UUID thumbId = thumbnailId(versionId);
        byte[] image;
        if (Files.exists(blobs.path(thumbId))) {
            image = blobs.read(thumbId);
        } else {
            image = render(blobs.read(versionId), (String) version[1]);
            if (image == null) throw ApiException.conflict("NO_THUMBNAIL", "Không tạo được ảnh thu nhỏ cho tệp này.");
            blobs.write(thumbId, image);
        }
        // A new version gets a new thumbnail id, so the browser may keep this one; the ETag still lets it revalidate.
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).eTag(thumbId.toString())
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .body(image);
    }

    /** Stable id for the stored thumbnail of a version, so it is found again and replaced with a new version. */
    public static UUID thumbnailId(UUID versionId) {
        return UUID.nameUUIDFromBytes(("thumbnail:" + versionId).getBytes(StandardCharsets.UTF_8));
    }

    static byte[] render(byte[] file, String contentType) {
        try {
            BufferedImage page;
            if (contentType.equals("application/pdf")) {
                try (var pdf = Loader.loadPDF(file)) {
                    if (pdf.getNumberOfPages() == 0) return null;
                    float widthPt = pdf.getPage(0).getMediaBox().getWidth();
                    // Render straight at about twice the final width, then scale down smoothly.
                    float scale = Math.max(0.1f, Math.min(2f, WIDTH * 2f / Math.max(1f, widthPt)));
                    page = new PDFRenderer(pdf).renderImage(0, scale, ImageType.RGB);
                }
            } else {
                page = ImageIO.read(new ByteArrayInputStream(file));
                if (page == null) return null;
            }
            int height = Math.max(1, Math.round(page.getHeight() * (WIDTH / (float) page.getWidth())));
            var small = new BufferedImage(WIDTH, Math.min(height, WIDTH * 2), BufferedImage.TYPE_INT_RGB);
            var g = small.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(page, 0, 0, WIDTH, height, null);
            g.dispose();
            var out = new ByteArrayOutputStream();
            ImageIO.write(small, "jpg", out);
            return out.toByteArray();
        } catch (IOException | RuntimeException ex) {
            LOG.info("Could not render a thumbnail: {}", ex.toString());
            return null;
        }
    }
}
