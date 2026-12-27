package vn.documentarchive.document;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Keeps a copy of every stored file in the database, for hosts whose disk is wiped on restart (CG_STORAGE_MIRROR=true).
 * The disk stays the working copy; a file missing there is brought back from the database when it is next needed.
 */
@Component
@ConditionalOnProperty("archive.storage-mirror")
public class FileMirror {
    private final JdbcClient jdbc;

    FileMirror(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void save(String name, byte[] stored) {
        jdbc.sql("""
                insert into stored_files (name, content) values (?, ?)
                on conflict (name) do update set content = excluded.content, updated_at = now()""")
                .params(name, stored).update();
    }

    /** Puts the file back on disk if it is missing there; does nothing when the database has no copy either. */
    public void restore(Path file) throws IOException {
        if (Files.exists(file)) return;
        var stored = jdbc.sql("select content from stored_files where name = ?")
                .param(file.getFileName().toString()).query(byte[].class).optional();
        if (stored.isEmpty()) return;
        Files.createDirectories(file.getParent());
        Path temp = Files.createTempFile(file.getParent(), "restore-", ".tmp");
        Files.write(temp, stored.get());
        Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    public boolean delete(String name) {
        return jdbc.sql("delete from stored_files where name = ?").param(name).update() > 0;
    }
}
