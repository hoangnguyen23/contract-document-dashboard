package vn.contractgovernance.api.signingportal;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.Set;
import java.util.UUID;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import vn.contractgovernance.api.files.FileService;
import vn.contractgovernance.api.files.PrivateBlobStore;
import vn.contractgovernance.api.shared.ApiException;
import vn.contractgovernance.api.shared.EntityStore;
import vn.contractgovernance.api.shared.JsonSupport;

@Service
public class PortalEvidenceWriter {
    private static final byte[] PNG_HEADER = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10};
    private static final Set<String> PNG_IMAGE_CHUNKS = Set.of("IHDR", "PLTE", "tRNS", "IDAT", "IEND");
    private static final Set<String> PNG_ANIMATION_CHUNKS = Set.of("acTL", "fcTL", "fdAT");
    private static final int MAX_PNG_BYTES = 512 * 1024;
    private static final int MAX_WIDTH = 1600;
    private static final int MAX_HEIGHT = 800;
    private final FileService files;

    public PortalEvidenceWriter(FileService files) { this.files = files; }

    @Transactional(propagation = Propagation.MANDATORY)
    public UUID writeHandwriting(EntityStore.Entity contract, UUID invitationId, UUID portalActorId, byte[] approvedPdf,
            byte[] png, Instant submittedAt) {
        var sourceHash = contract.body().path("approvedArtifactHash").asString();
        var sourceId = contract.body().path("approvedArtifactId").asString();
        if (!sourceHash.matches("[0-9a-f]{64}") || !sourceHash.equals(JsonSupport.sha256(approvedPdf)) ||
            approvedPdf.length < 5 || approvedPdf.length > PrivateBlobStore.MAX_BYTES) {
            throw ApiException.of("STORAGE_INTEGRITY", "PDF lưu bằng chứng không khớp bản đã duyệt.");
        }
        var ink = decodeInk(png);
        byte[] evidencePdf = appendEvidence(approvedPdf, ink, contract.id(), sourceId, sourceHash, invitationId, submittedAt);
        return files.writePortalSigningCopy(contract, invitationId, portalActorId, evidencePdf, submittedAt);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    UUID writeDigital(EntityStore.Entity contract, UUID invitationId, UUID portalActorId, byte[] signedPdf, Instant submittedAt) {
        return files.writePortalSigningCopy(contract, invitationId, portalActorId, signedPdf, submittedAt);
    }

    private static byte[] imageOnlyPng(byte[] input) {
        if (input.length < 45 || input.length > MAX_PNG_BYTES || !Arrays.equals(input, 0, 8, PNG_HEADER, 0, 8)) throw invalidImage();
        var bytes = ByteBuffer.wrap(input);
        bytes.position(8);
        var output = new ByteArrayOutputStream(input.length);
        output.writeBytes(PNG_HEADER);
        boolean hasImageData = false;
        while (bytes.remaining() >= 12) {
            int offset = bytes.position();
            int length = bytes.getInt();
            if (length < 0 || length > bytes.remaining() - 8) throw invalidImage();
            var name = new String(input, bytes.position(), 4, StandardCharsets.US_ASCII);
            if (!name.matches("[A-Za-z]{4}") || PNG_ANIMATION_CHUNKS.contains(name)) throw invalidImage();
            int dataStart = bytes.position() + 4;
            int checksumStart = dataStart + length;
            var checksum = new CRC32();
            checksum.update(input, offset + 4, length + 4);
            if (checksum.getValue() != Integer.toUnsignedLong(bytes.getInt(checksumStart))) throw invalidImage();
            bytes.position(checksumStart + 4);
            if (offset == 8) {
                if (!"IHDR".equals(name) || length != 13) throw invalidImage();
                int width = bytes.getInt(dataStart);
                int height = bytes.getInt(dataStart + 4);
                if (width < 120 || width > MAX_WIDTH || height < 60 || height > MAX_HEIGHT) throw invalidImage();
            } else if ("IHDR".equals(name)) throw invalidImage();
            if ("IDAT".equals(name) && length > 0) hasImageData = true;
            if (PNG_IMAGE_CHUNKS.contains(name)) output.write(input, offset, length + 12);
            else if (Character.isUpperCase(name.charAt(0))) throw invalidImage();
            if ("IEND".equals(name)) {
                if (length != 0 || bytes.hasRemaining() || !hasImageData) throw invalidImage();
                return output.toByteArray();
            }
        }
        throw invalidImage();
    }

    private static BufferedImage decodeInk(byte[] png) {
        var imageBytes = imageOnlyPng(png);
        var readers = ImageIO.getImageReadersByFormatName("PNG");
        if (!readers.hasNext()) throw ApiException.of("SERVICE_UNAVAILABLE", "Môi trường chưa có bộ đọc PNG.");
        final BufferedImage image;
        var reader = readers.next();
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(imageBytes))) {
            reader.setInput(input, true, true);
            image = reader.read(0);
        } catch (IOException exception) { throw invalidImage(); }
        finally { reader.dispose(); }
        var normalized = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        var graphics = normalized.createGraphics();
        try {
            graphics.setColor(java.awt.Color.WHITE);
            graphics.fillRect(0, 0, normalized.getWidth(), normalized.getHeight());
            graphics.drawImage(image, 0, 0, null);
        } finally { graphics.dispose(); }
        int minX = normalized.getWidth(), minY = normalized.getHeight(), maxX = 0, maxY = 0, dark = 0;
        for (int y = 0; y < normalized.getHeight(); y++) {
            for (int x = 0; x < normalized.getWidth(); x++) {
                int pixel = normalized.getRGB(x, y);
                int luminosity = 299 * ((pixel >> 16) & 255) + 587 * ((pixel >> 8) & 255) + 114 * (pixel & 255);
                if (luminosity > 180_000) continue;
                dark++;
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        }
        if (dark < 35 || maxX - minX < 14 || maxY - minY < 6 || dark > normalized.getWidth() * normalized.getHeight() * 0.65) {
            throw ApiException.validation("/signaturePng", "Cần nét ký nhìn thấy rõ trong khung.");
        }
        return normalized;
    }

    private static byte[] appendEvidence(byte[] source, BufferedImage ink, UUID contractId, String artifactId, String artifactHash,
            UUID invitationId, Instant submittedAt) {
        try (var document = Loader.loadPDF(source); var output = new BoundedPdfOutput()) {
            int approvedPages = document.getNumberOfPages();
            if (document.isEncrypted() || approvedPages < 1) throw ApiException.of("STORAGE_INTEGRITY", "PDF đã duyệt không phù hợp để thêm trang bằng chứng.");
            var evidence = new PDPage(PDRectangle.A4);
            document.addPage(evidence);
            var normal = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            var bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
            try (var stream = new PDPageContentStream(document, evidence)) {
                text(stream, bold, 18, 760, "Handwritten signature evidence");
                text(stream, normal, 11, 724, "Handwritten signature received via the contract signing portal.");
                text(stream, normal, 11, 705, "Identity and signing authority require independent review.");
                text(stream, normal, 10, 665, "Contract ID: " + contractId);
                text(stream, normal, 10, 646, "Approved PDF ID: " + artifactId);
                text(stream, normal, 10, 627, "Signing invitation ID: " + invitationId);
                text(stream, normal, 10, 608, "Received at: " + JsonSupport.timestamp(submittedAt));
                text(stream, bold, 10, 578, "Approved PDF SHA-256");
                text(stream, normal, 10, 560, artifactHash);
                stream.addRect(48, 324, 499, 195);
                stream.stroke();
                var image = LosslessFactory.createFromImage(document, ink);
                float scale = Math.min(470f / ink.getWidth(), 170f / ink.getHeight());
                float width = scale * ink.getWidth(), height = scale * ink.getHeight();
                stream.drawImage(image, 48 + (499 - width) / 2, 324 + (195 - height) / 2, width, height);
            }
            document.saveIncremental(output, Set.of(document.getPages().getCOSObject(), evidence.getCOSObject()));
            var result = output.toByteArray();
            if (result.length <= source.length || !Arrays.equals(result, 0, source.length, source, 0, source.length)) {
                throw ApiException.of("STORAGE_INTEGRITY", "Bản ghi nét ký không bảo toàn byte của nguồn đã duyệt.");
            }
            try (var check = Loader.loadPDF(result)) {
                if (check.getNumberOfPages() != approvedPages + 1 || !check.getPage(approvedPages).hasContents()
                    || !check.getPage(approvedPages).getResources().getXObjectNames().iterator().hasNext()) {
                    throw ApiException.of("STORAGE_INTEGRITY", "Thiếu trang bằng chứng đã kết xuất.");
                }
            }
            return result;
        } catch (IOException exception) { throw ApiException.of("SERVICE_UNAVAILABLE", "Không thể kết xuất bằng chứng ký thành PDF."); }
    }

    private static void text(PDPageContentStream stream, PDType1Font font, int size, int height, String value) throws IOException {
        stream.beginText();
        stream.setFont(font, size);
        stream.newLineAtOffset(48, height);
        stream.showText(value);
        stream.endText();
    }

    private static ApiException invalidImage() {
        return ApiException.validation("/signaturePng", "Ảnh nét ký phải là PNG tĩnh, tối đa 1600 × 800 và 512 KiB.");
    }

    private static final class BoundedPdfOutput extends ByteArrayOutputStream {
        @Override public synchronized void write(int value) { requireSpace(1); super.write(value); }
        @Override public synchronized void write(byte[] data, int offset, int length) { requireSpace(length); super.write(data, offset, length); }
        private void requireSpace(int length) {
            if (length > PrivateBlobStore.MAX_BYTES - count) throw ApiException.of("FILE_TOO_LARGE", "Bản PDF có nét ký vượt giới hạn 10 MiB.");
        }
    }
}
