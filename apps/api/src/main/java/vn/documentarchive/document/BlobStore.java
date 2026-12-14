package vn.documentarchive.document;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Stores file bytes outside the database, one file per document version. */
@Component
public class BlobStore {
    private final Path root;

    public BlobStore(@Value("${archive.storage-root}") String root) {
        this.root = Path.of(root).toAbsolutePath().normalize();
    }

    public void write(UUID versionId, byte[] bytes) {
        try {
            Path target = path(versionId);
            Files.createDirectories(target.getParent());
            Path temp = Files.createTempFile(target.getParent(), "upload-", ".tmp");
            Files.write(temp, bytes);
            Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot store file", ex);
        }
    }

    public byte[] read(UUID versionId) {
        try {
            return Files.readAllBytes(path(versionId));
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot read stored file", ex);
        }
    }

    private Path path(UUID versionId) {
        String id = versionId.toString();
        return root.resolve(id.substring(0, 2)).resolve(id + ".bin");
    }
}
