import java.io.File;
import java.math.BigInteger;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.cert.jcajce.JcaCertStore;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.cms.CMSProcessableByteArray;
import org.bouncycastle.cms.CMSSignedDataGenerator;
import org.bouncycastle.cms.jcajce.JcaSignerInfoGeneratorBuilder;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;
import org.bouncycastle.operator.jcajce.JcaDigestCalculatorProviderBuilder;

/**
 * Signs demo PDFs the way signing tools do (detached CMS, incremental save), with a throwaway certificate issued by a
 * made-up demo CA. Demo data only: the key is generated per run and never stored.
 * Usage: java -cp <pdfbox + bouncy castle jars> SignPdf.java in.pdf out.pdf "CN=..., O=..., C=VN" reason location
 * The last three are percent-encoded UTF-8, so they arrive intact whatever encoding the system uses for arguments.
 */
public class SignPdf {
    public static void main(String[] args) throws Exception {
        String signer = URLDecoder.decode(args[2], StandardCharsets.UTF_8);
        String reason = URLDecoder.decode(args[3], StandardCharsets.UTF_8);
        String location = URLDecoder.decode(args[4], StandardCharsets.UTF_8);
        var keys = KeyPairGenerator.getInstance("RSA");
        keys.initialize(2048);
        var pair = keys.generateKeyPair();
        Instant now = Instant.now();
        var cert = new JcaX509CertificateConverter().getCertificate(new JcaX509v3CertificateBuilder(
                new X500Name("CN=DEMO CA - Chung thu so thu nghiem, O=Du lieu demo, C=VN"), BigInteger.valueOf(now.toEpochMilli()),
                Date.from(now.minus(30, ChronoUnit.DAYS)), Date.from(now.plus(730, ChronoUnit.DAYS)), new X500Name(signer),
                pair.getPublic()).build(new JcaContentSignerBuilder("SHA256withRSA").build(pair.getPrivate())));
        try (var doc = Loader.loadPDF(new File(args[0])); var out = Files.newOutputStream(Path.of(args[1]))) {
            var signature = new PDSignature();
            signature.setFilter(PDSignature.FILTER_ADOBE_PPKLITE);
            signature.setSubFilter(PDSignature.SUBFILTER_ADBE_PKCS7_DETACHED);
            signature.setName(new X500Name(signer).getRDNs()[0].getFirst().getValue().toString());
            signature.setReason(reason);
            signature.setLocation(location);
            signature.setSignDate(Calendar.getInstance());
            doc.addSignature(signature, content -> {
                try {
                    var generator = new CMSSignedDataGenerator();
                    generator.addSignerInfoGenerator(new JcaSignerInfoGeneratorBuilder(new JcaDigestCalculatorProviderBuilder().build())
                            .build(new JcaContentSignerBuilder("SHA256withRSA").build(pair.getPrivate()), cert));
                    generator.addCertificates(new JcaCertStore(List.of(cert)));
                    return generator.generate(new CMSProcessableByteArray(content.readAllBytes()), false).getEncoded();
                } catch (Exception ex) {
                    throw new java.io.IOException(ex);
                }
            });
            doc.saveIncremental(out);
        }
    }
}
