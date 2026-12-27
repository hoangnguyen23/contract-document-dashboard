package vn.documentarchive.dossier;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.HexFormat;
import java.util.List;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.cert.jcajce.JcaCertStore;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.cms.CMSProcessableByteArray;
import org.bouncycastle.cms.CMSSignedDataGenerator;
import org.bouncycastle.cms.jcajce.JcaSignerInfoGeneratorBuilder;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;
import org.bouncycastle.operator.jcajce.JcaDigestCalculatorProviderBuilder;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.documentarchive.document.FileMirror;

/**
 * The archive's own seal: an RSA key and a self-signed certificate, made on first use and kept in
 * {@code <storage root>/seal/seal.p12}. The keystore password is derived from the storage key, so a copy of the
 * storage folder alone cannot sign. A bank would replace this with a certificate from its own CA or an HSM.
 */
@Component
public class SealKey {
    private static final Logger log = LoggerFactory.getLogger(SealKey.class);
    static final String SUBJECT = "CN=Dau niem phong Kho luu tru ho so, O=Kho luu tru ho so khach hang, C=VN";

    private final Path file;
    private final char[] password;
    private PrivateKey key;
    private X509Certificate certificate;
    /** Null unless files are also copied to the database (see {@link FileMirror}). */
    private FileMirror mirror;

    public SealKey(@Value("${archive.storage-root}") String root, @Value("${archive.storage-key:}") String storageKey) {
        this.file = Path.of(root).toAbsolutePath().normalize().resolve("seal").resolve("seal.p12");
        String secret = storageKey == null || storageKey.isBlank() ? "no-storage-key" : storageKey.strip();
        this.password = HexFormat.of().formatHex(sha256(("dossier-seal:" + secret).getBytes(StandardCharsets.UTF_8))).toCharArray();
    }

    @Autowired(required = false)
    void useMirror(FileMirror mirror) {
        this.mirror = mirror;
    }

    public synchronized X509Certificate certificate() {
        load();
        return certificate;
    }

    public String certificateSha256() {
        try {
            return HexFormat.of().formatHex(sha256(certificate().getEncoded()));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    /** Detached CMS signature over the given bytes, as a PDF signature needs. */
    public byte[] sign(InputStream content) throws IOException {
        load();
        try {
            var generator = new CMSSignedDataGenerator();
            generator.addSignerInfoGenerator(new JcaSignerInfoGeneratorBuilder(new JcaDigestCalculatorProviderBuilder().build())
                    .build(new JcaContentSignerBuilder("SHA256withRSA").build(key), certificate));
            generator.addCertificates(new JcaCertStore(List.of(certificate)));
            return generator.generate(new CMSProcessableByteArray(content.readAllBytes()), false).getEncoded();
        } catch (GeneralSecurityException | org.bouncycastle.operator.OperatorCreationException | org.bouncycastle.cms.CMSException ex) {
            throw new IOException("Cannot sign with the archive seal", ex);
        }
    }

    private synchronized void load() {
        if (key != null) return;
        try {
            KeyStore store = KeyStore.getInstance("PKCS12");
            if (mirror != null) mirror.restore(file);
            if (Files.exists(file)) {
                try (InputStream in = Files.newInputStream(file)) {
                    store.load(in, password);
                }
                key = (PrivateKey) store.getKey("seal", password);
                certificate = (X509Certificate) store.getCertificate("seal");
                return;
            }
            var generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(3072, new SecureRandom());
            var pair = generator.generateKeyPair();
            Instant now = Instant.now();
            X500Name name = new X500Name(SUBJECT);
            var holder = new JcaX509v3CertificateBuilder(name, new BigInteger(64, new SecureRandom()), Date.from(now.minus(1, ChronoUnit.DAYS)),
                    Date.from(now.plus(3650, ChronoUnit.DAYS)), name, pair.getPublic())
                    .build(new JcaContentSignerBuilder("SHA256withRSA").build(pair.getPrivate()));
            X509Certificate cert = new JcaX509CertificateConverter().getCertificate(holder);
            store.load(null, null);
            store.setKeyEntry("seal", pair.getPrivate(), password, new java.security.cert.Certificate[] {cert});
            Files.createDirectories(file.getParent());
            Path temp = Files.createTempFile(file.getParent(), "seal-", ".tmp");
            try (OutputStream out = Files.newOutputStream(temp)) {
                store.store(out, password);
            }
            Files.move(temp, file, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
            if (mirror != null) mirror.save(file.getFileName().toString(), Files.readAllBytes(file));
            key = pair.getPrivate();
            certificate = cert;
            log.info("Created the archive seal key in {}", file);
        } catch (IOException ex) {
            throw new UncheckedIOException("Cannot read or create the archive seal key", ex);
        } catch (GeneralSecurityException | org.bouncycastle.operator.OperatorCreationException ex) {
            throw new IllegalStateException("Cannot read or create the archive seal key", ex);
        }
    }

    static byte[] sha256(byte[] bytes) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(bytes);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
