package vn.documentarchive.document;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vn.documentarchive.ApiTest;

/** With CG_STORAGE_MIRROR=true files survive a wiped disk, stay encrypted in the database and can still be destroyed. */
class FileMirrorTest extends ApiTest {
    @TempDir Path root;

    @Test
    void filesComeBackAfterTheDiskIsWiped() throws Exception {
        var store = new BlobStore(root.toString(), STORAGE_KEY);
        store.useMirror(new FileMirror(jdbc));
        UUID id = UUID.randomUUID();
        store.write(id, "%PDF-1.4 bí mật".getBytes());
        byte[] copy = jdbc.sql("select content from stored_files where name = ?").param(id + ".bin").query(byte[].class).single();
        assertThat(copy).isEqualTo(Files.readAllBytes(store.path(id)));
        assertThat(new String(copy)).startsWith("DAE1").doesNotContain("PDF");

        Files.delete(store.path(id));
        assertThat(new String(store.read(id))).isEqualTo("%PDF-1.4 bí mật");

        Files.delete(store.path(id));
        assertThat(store.delete(id)).isTrue();
        assertThat(jdbc.sql("select count(*) from stored_files where name = ?").param(id + ".bin").query(Long.class).single()).isZero();
        assertThat(store.delete(id)).isFalse();
    }
}
