package vn.documentarchive.document;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.UUID;
import java.util.stream.Stream;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Stores file bytes outside the database, one file per document version.
 *
 * <p>With a storage key (CG_STORAGE_KEY, 32 random bytes in Base64) every file is encrypted with AES-256-GCM:
 * a 4-byte marker, a random 12-byte nonce, then the ciphertext and its tag. The version id is bound in as
 * associated data, so a file copied onto another version's name fails to open. Files written before the key
 * was set are still read as they are and are encrypted in the background at startup.
 */
@Component
public class BlobStore {
    private static final Logger log = LoggerFactory.getLogger(BlobStore.class);
    private static final byte[] MAGIC = "DAE1".getBytes(StandardCharsets.US_ASCII);
    private static final int NONCE = 12;
    private static final int TAG_BITS = 128;

    private final Path root;
    private final SecretKey key;
    private final SecureRandom random = new SecureRandom();
    /** Null unless files are also copied to the database (see {@link FileMirror}). */
    private FileMirror mirror;

    public BlobStore(@Value("${archive.storage-root}") String root, @Value("${archive.storage-key:}") String key) {
        this.root = Path.of(root).toAbsolutePath().normalize();
        this.key = key == null || key.isBlank() ? null : parseKey(key.strip());
        if (this.key == null) log.warn("CG_STORAGE_KEY is not set: archive files are stored without encryption.");
    }

    @Autowired(required = false)
    void useMirror(FileMirror mirror) {
        this.mirror = mirror;
    }

    static SecretKey parseKey(String base64) {
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(base64);
        } catch (IllegalArgumentException ex) {
            throw new IllegalStateException("CG_STORAGE_KEY must be Base64.", ex);
        }
        if (bytes.length != 32) throw new IllegalStateException("CG_STORAGE_KEY must hold exactly 32 bytes (AES-256).");
        return new SecretKeySpec(bytes, "AES");
    }

    public boolean encrypted() {
        return key != null;
    }

    public void write(UUID versionId, byte[] bytes) {
        try {
            Path target = path(versionId);
            Files.createDirectories(target.getParent());
            Path temp = Files.createTempFile(target.getParent(), "upload-", ".tmp");
            byte[] stored = key == null ? bytes : encrypt(versionId, bytes);
            Files.write(temp, stored);
            Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            if (mirror != null) mirror.save(target.getFileName().toString(), stored);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot store file", ex);
        }
    }

    public byte[] read(UUID versionId) {
        byte[] stored;
        try {
            Path file = path(versionId);
            if (mirror != null) mirror.restore(file);
            stored = Files.readAllBytes(file);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot read stored file", ex);
        }
        if (!isEncrypted(stored)) return stored;
        if (key == null) throw new IllegalStateException("File " + versionId + " is encrypted but CG_STORAGE_KEY is not set.");
        return decrypt(versionId, stored);
    }

    /** Destroys a stored file for good (disposal at the end of retention). Returns false if it was already gone. */
    public boolean delete(UUID versionId) {
        try {
            Path file = path(versionId);
            boolean mirrored = mirror != null && mirror.delete(file.getFileName().toString());
            return Files.deleteIfExists(file) || mirrored;
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot delete stored file", ex);
        }
    }

    /** Encrypts files stored before the key was configured, one at a time, without blocking startup. */
    @EventListener(ApplicationReadyEvent.class)
    public void startEncryptingExisting() {
        if (key != null && Files.isDirectory(root)) Thread.ofVirtual().name("encrypt-existing").start(this::encryptExisting);
    }

    void encryptExisting() {
        int done = 0;
        try (Stream<Path> files = Files.walk(root, 2)) {
            for (Path file : (Iterable<Path>) files.filter(p -> p.getFileName().toString().endsWith(".bin"))::iterator) {
                UUID versionId;
                try {
                    versionId = UUID.fromString(file.getFileName().toString().replace(".bin", ""));
                } catch (IllegalArgumentException ex) {
                    continue;
                }
                byte[] stored = Files.readAllBytes(file);
                if (isEncrypted(stored)) continue;
                write(versionId, stored);
                done++;
            }
        } catch (IOException | UncheckedIOException ex) {
            log.error("Encrypting existing archive files stopped", ex);
        }
        if (done > 0) log.info("Encrypted {} archive files stored before CG_STORAGE_KEY was set.", done);
    }

    private static boolean isEncrypted(byte[] stored) {
        return stored.length >= MAGIC.length + NONCE && Arrays.equals(stored, 0, MAGIC.length, MAGIC, 0, MAGIC.length);
    }

    private byte[] encrypt(UUID versionId, byte[] plain) {
        try {
            byte[] nonce = new byte[NONCE];
            random.nextBytes(nonce);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, nonce));
            cipher.updateAAD(versionId.toString().getBytes(StandardCharsets.US_ASCII));
            byte[] body = cipher.doFinal(plain);
            byte[] out = new byte[MAGIC.length + NONCE + body.length];
            System.arraycopy(MAGIC, 0, out, 0, MAGIC.length);
            System.arraycopy(nonce, 0, out, MAGIC.length, NONCE);
            System.arraycopy(body, 0, out, MAGIC.length + NONCE, body.length);
            return out;
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot encrypt file", ex);
        }
    }

    private byte[] decrypt(UUID versionId, byte[] stored) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, stored, MAGIC.length, NONCE));
            cipher.updateAAD(versionId.toString().getBytes(StandardCharsets.US_ASCII));
            return cipher.doFinal(stored, MAGIC.length + NONCE, stored.length - MAGIC.length - NONCE);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("File " + versionId + " cannot be decrypted: wrong key or damaged file.", ex);
        }
    }

    Path path(UUID versionId) {
        String id = versionId.toString();
        return root.resolve(id.substring(0, 2)).resolve(id + ".bin");
    }
}
