package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Map;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.cert.jcajce.JcaCertStore;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.cms.CMSProcessableByteArray;
import org.bouncycastle.cms.CMSSignedDataGenerator;
import org.bouncycastle.cms.jcajce.JcaSignerInfoGeneratorBuilder;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;
import org.bouncycastle.operator.jcajce.JcaDigestCalculatorProviderBuilder;
import org.junit.jupiter.api.Test;

class SignatureTest extends ApiTest {

    @Test
    void showsWhoSignedAndWhetherTheFileChangedSince() throws Exception {
        byte[] signed = signedPdf();
        var staff = as("t.staff");
        String dossier = newDossier(staff, "Công ty Chữ ký số");

        var valid = signatures(staff, dossier, signed);
        assertThat(valid).hasSize(1);
        var sig = valid.get(0);
        assertThat(sig.path("status").asString()).isEqualTo("VALID");
        assertThat(sig.path("signerName").asString()).isEqualTo("NGUYEN VAN KY");
        assertThat(sig.path("organization").asString()).isEqualTo("Cong ty Kiem Thu");
        assertThat(sig.path("issuer").asString()).isEqualTo("Test CA");
        assertThat(sig.path("certificateValidAtSigning").asBoolean()).isTrue();
        assertThat(sig.path("reason").asString()).isEqualTo("Phê duyệt hợp đồng");

        // Bytes added after signing (an incremental update) keep the signature but are flagged.
        byte[] extended = Arrays.copyOf(signed, signed.length + 12);
        System.arraycopy("\n% them sau\n".getBytes(), 0, extended, signed.length, 12);
        assertThat(signatures(staff, dossier, extended).get(0).path("status").asString()).isEqualTo("MODIFIED_AFTER");

        // A change inside the signed bytes breaks the signature.
        byte[] tampered = signed.clone();
        tampered[10] ^= 0x01;
        assertThat(signatures(staff, dossier, tampered).get(0).path("status").asString()).isEqualTo("INVALID");

        // Unsigned PDFs have no signatures.
        assertThat(signatures(staff, dossier, pdf("khong ky"))).isEmpty();
    }

    private List<tools.jackson.databind.JsonNode> signatures(ApiClient client, String dossier, byte[] file) {
        String id = client.upload("/api/v1/dossiers/" + dossier + "/documents", "ky-so.pdf", "application/pdf", file,
                Map.of("typeCode", "HOP_DONG", "title", "Hợp đồng ký số")).expect(200).json().path("document").path("id").asString();
        var list = new java.util.ArrayList<tools.jackson.databind.JsonNode>();
        client.get("/api/v1/documents/" + id + "/versions/1/signatures").expect(200).json().forEach(list::add);
        return list;
    }

    /** A PDF signed the way signing tools do: detached CMS over the byte ranges around the signature value. */
    private static byte[] signedPdf() throws Exception {
        var keys = KeyPairGenerator.getInstance("RSA");
        keys.initialize(2048);
        var pair = keys.generateKeyPair();
        Instant now = Instant.now();
        var cert = new org.bouncycastle.cert.jcajce.JcaX509CertificateConverter().getCertificate(new JcaX509v3CertificateBuilder(
                new X500Name("CN=Test CA, O=Kiem Thu"), BigInteger.valueOf(4711), Date.from(now.minus(1, ChronoUnit.DAYS)),
                Date.from(now.plus(365, ChronoUnit.DAYS)), new X500Name("CN=NGUYEN VAN KY, O=Cong ty Kiem Thu, C=VN"), pair.getPublic())
                .build(new JcaContentSignerBuilder("SHA256withRSA").build(pair.getPrivate())));

        try (var doc = Loader.loadPDF(pdf("Hop dong da ky so"))) {
            var signature = new PDSignature();
            signature.setFilter(PDSignature.FILTER_ADOBE_PPKLITE);
            signature.setSubFilter(PDSignature.SUBFILTER_ADBE_PKCS7_DETACHED);
            signature.setName("NGUYEN VAN KY");
            signature.setReason("Phê duyệt hợp đồng");
            signature.setLocation("Hà Nội");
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
            var out = new ByteArrayOutputStream();
            doc.saveIncremental(out);
            return out.toByteArray();
        }
    }
}
