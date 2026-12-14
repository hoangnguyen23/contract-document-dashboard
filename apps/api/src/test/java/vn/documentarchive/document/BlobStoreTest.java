package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class BlobStoreTest {
    private static final String KEY = Base64.getEncoder().encodeToString("0123456789abcdef0123456789abcdef".getBytes());
    @TempDir Path root;

    @Test
    void encryptsAndReadsBack() throws Exception {
        var store = new BlobStore(root.toString(), KEY);
        UUID id = UUID.randomUUID();
        store.write(id, "%PDF-1.4 bí mật".getBytes());
        assertThat(new String(Files.readAllBytes(store.path(id)))).startsWith("DAE1").doesNotContain("PDF");
        assertThat(new String(store.read(id))).isEqualTo("%PDF-1.4 bí mật");
    }

    @Test
    void aFileMovedToAnotherVersionOrReadWithAnotherKeyFails() throws Exception {
        var store = new BlobStore(root.toString(), KEY);
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        store.write(a, "noi dung".getBytes());
        Files.createDirectories(store.path(b).getParent());
        Files.copy(store.path(a), store.path(b));
        assertThatThrownBy(() -> store.read(b)).hasMessageContaining("cannot be decrypted");
        var other = new BlobStore(root.toString(), Base64.getEncoder().encodeToString(new byte[32]));
        assertThatThrownBy(() -> other.read(a)).hasMessageContaining("cannot be decrypted");
        assertThatThrownBy(() -> new BlobStore(root.toString(), "").read(a)).hasMessageContaining("CG_STORAGE_KEY is not set");
        assertThatThrownBy(() -> new BlobStore(root.toString(), "c2hvcnQ=")).hasMessageContaining("32 bytes");
    }

    @Test
    void filesStoredBeforeTheKeyAreReadAndThenEncrypted() throws Exception {
        UUID id = UUID.randomUUID();
        new BlobStore(root.toString(), "").write(id, "%PDF cu".getBytes());
        var store = new BlobStore(root.toString(), KEY);
        assertThat(new String(store.read(id))).isEqualTo("%PDF cu");
        store.encryptExisting();
        assertThat(new String(Files.readAllBytes(store.path(id)))).startsWith("DAE1");
        assertThat(new String(store.read(id))).isEqualTo("%PDF cu");
    }
}
