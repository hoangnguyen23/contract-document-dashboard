package vn.contractgovernance.api.smartca;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.Signature;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.UUID;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.SignatureOptions;
import org.bouncycastle.asn1.ASN1Encoding;
import org.bouncycastle.asn1.ASN1Primitive;
import org.bouncycastle.asn1.ASN1Set;
import org.bouncycastle.asn1.DERNull;
import org.bouncycastle.asn1.DEROctetString;
import org.bouncycastle.asn1.DERSet;
import org.bouncycastle.asn1.cms.Attribute;
import org.bouncycastle.asn1.cms.CMSAttributes;
import org.bouncycastle.asn1.cms.CMSObjectIdentifiers;
import org.bouncycastle.asn1.cms.ContentInfo;
import org.bouncycastle.asn1.cms.IssuerAndSerialNumber;
import org.bouncycastle.asn1.cms.SignedData;
import org.bouncycastle.asn1.cms.SignerIdentifier;
import org.bouncycastle.asn1.cms.SignerInfo;
import org.bouncycastle.asn1.ess.ESSCertIDv2;
import org.bouncycastle.asn1.ess.SigningCertificateV2;
import org.bouncycastle.asn1.nist.NISTObjectIdentifiers;
import org.bouncycastle.asn1.pkcs.PKCSObjectIdentifiers;
import org.bouncycastle.asn1.x509.AlgorithmIdentifier;
import org.bouncycastle.cms.CMSProcessableByteArray;
import org.bouncycastle.cms.CMSSignedData;
import org.bouncycastle.cms.CMSException;
import org.bouncycastle.cms.jcajce.JcaSimpleSignerInfoVerifierBuilder;
import org.bouncycastle.operator.OperatorCreationException;
import vn.contractgovernance.api.files.PrivateBlobStore;
import vn.contractgovernance.api.shared.JsonSupport;

/** Offline preparation and assembly of a detached RSA/SHA-256 PDF signature candidate. */
public final class SmartCaPdfEnvelope {
    private static final int CONTENTS_BYTES = 96 * 1024;
    private static final HexFormat HEX = HexFormat.of();

    private SmartCaPdfEnvelope() {}

    public record Prepared(byte[] pdf, int sourceLength, String sourceSha256, String certificateSha256,
                           SmartCaClient.PreparedDigest providerRequest) {
        public Prepared { pdf = pdf.clone(); }
        @Override public byte[] pdf() { return pdf.clone(); }
    }

    public static Prepared prepare(byte[] source, String sourceSha256, X509Certificate signer,
                                   UUID transactionId, UUID documentId) {
        if (source.length < 5 || source.length > PrivateBlobStore.MAX_BYTES - CONTENTS_BYTES * 2 - 4096
                || !JsonSupport.sha256(source).equals(sourceSha256)) {
            throw new IllegalArgumentException("Invalid approved PDF digest or size");
        }
        try (var document = Loader.loadPDF(source); var options = new SignatureOptions();
             var output = new ByteArrayOutputStream(source.length + CONTENTS_BYTES * 2)) {
            if (document.isEncrypted() || document.getNumberOfPages() == 0 || !document.getSignatureDictionaries().isEmpty()) {
                throw new IllegalArgumentException("The original PDF cannot receive this signature profile");
            }
            var signature = new PDSignature();
            signature.setFilter(PDSignature.FILTER_ADOBE_PPKLITE);
            signature.setSubFilter(PDSignature.SUBFILTER_ETSI_CADES_DETACHED);
            options.setPreferredSignatureSize(CONTENTS_BYTES);
            document.addSignature(signature, options);
            var external = document.saveIncrementalForExternalSigning(output);
            final String pdfDigest;
            try (var covered = external.getContent()) { pdfDigest = JsonSupport.sha256(covered.readAllBytes()); }
            external.setSignature(new byte[0]);
            var prepared = output.toByteArray();
            requireSource(prepared, source.length, sourceSha256);
            var ranges = readRange(prepared, source.length);
            requireEmptyContents(prepared, ranges);
            if (!pdfDigest.equals(JsonSupport.sha256(signedBytes(prepared, ranges)))) throw invalidEnvelope();
            var certificateHash = JsonSupport.sha256(signer.getEncoded());
            var attributes = signedAttributes(pdfDigest, certificateHash).getEncoded(ASN1Encoding.DER);
            return new Prepared(prepared, source.length, sourceSha256, certificateHash,
                    new SmartCaClient.PreparedDigest(transactionId, documentId, JsonSupport.sha256(attributes)));
        } catch (IOException | GeneralSecurityException failure) {
            throw invalidEnvelope();
        }
    }

    static void checkPrepared(Prepared prepared, X509Certificate signer) {
        var pdf = prepared.pdf();
        try {
            var certificateHash = JsonSupport.sha256(signer.getEncoded());
            if (!certificateHash.equals(prepared.certificateSha256())) throw invalidEnvelope();
            requireSource(pdf, prepared.sourceLength(), prepared.sourceSha256());
            var ranges = readRange(pdf, prepared.sourceLength());
            requireEmptyContents(pdf, ranges);
            var attributes = signedAttributes(JsonSupport.sha256(signedBytes(pdf, ranges)), certificateHash);
            if (!JsonSupport.sha256(attributes.getEncoded(ASN1Encoding.DER)).equals(prepared.providerRequest().sha256())) {
                throw invalidEnvelope();
            }
        } catch (IOException | GeneralSecurityException failure) { throw invalidEnvelope(); }
    }

    /** The result proves byte integrity only. The caller must authorize CA trust, revocation, time and signing authority. */
    public static byte[] assembleIntegrityCandidate(Prepared approved, SmartCaClient.Transaction transaction,
            SmartCaClient.CertificateInfo certificates, SmartCaClient.PollResult response) {
        if (response.progress() != SmartCaClient.Progress.SIGNATURE_BYTES_VERIFIED || response.signature() == null
                || !approved.providerRequest().equals(transaction.prepared())) throw invalidEnvelope();
        var pdf = approved.pdf();
        var signer = certificates.leaf();
        var raw = response.signature();
        try {
            if (!approved.certificateSha256().equals(JsonSupport.sha256(signer.getEncoded()))
                    || !transaction.publicKeySha256().equals(JsonSupport.sha256(signer.getPublicKey().getEncoded()))) throw invalidEnvelope();
            requireSource(pdf, approved.sourceLength(), approved.sourceSha256());
            var ranges = readRange(pdf, approved.sourceLength());
            requireEmptyContents(pdf, ranges);
            var bytes = signedBytes(pdf, ranges);
            var attributes = signedAttributes(JsonSupport.sha256(bytes), approved.certificateSha256());
            var attributeBytes = attributes.getEncoded(ASN1Encoding.DER);
            var verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(signer);
            verifier.update(attributeBytes);
            if (!JsonSupport.sha256(attributeBytes).equals(approved.providerRequest().sha256()) || !verifier.verify(raw)) {
                throw invalidEnvelope();
            }
            var cms = cms(certificates, attributes, raw, response.unverifiedTimestamp());
            if (cms.length > CONTENTS_BYTES) throw invalidEnvelope();
            var detached = new CMSSignedData(new CMSProcessableByteArray(bytes), cms);
            var signers = detached.getSignerInfos().getSigners();
            if (signers.size() != 1 || !signers.iterator().next().verify(new JcaSimpleSignerInfoVerifierBuilder().build(signer))) {
                throw invalidEnvelope();
            }
            var hex = HEX.formatHex(cms).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
            System.arraycopy(hex, 0, pdf, ranges[1] + 1, hex.length);
            if (!Arrays.equals(ranges, readRange(pdf, approved.sourceLength()))) throw invalidEnvelope();
            requireSource(pdf, approved.sourceLength(), approved.sourceSha256());
            return pdf;
        } catch (IOException | GeneralSecurityException | CMSException | OperatorCreationException failure) {
            throw invalidEnvelope();
        }
    }

    private static ASN1Set signedAttributes(String pdfDigest, String certHash) {
        return new DERSet(new Attribute[] {
                new Attribute(CMSAttributes.contentType, new DERSet(CMSObjectIdentifiers.data)),
                new Attribute(CMSAttributes.messageDigest, new DERSet(new DEROctetString(HEX.parseHex(pdfDigest)))),
                new Attribute(PKCSObjectIdentifiers.id_aa_signingCertificateV2,
                        new DERSet(new SigningCertificateV2(new ESSCertIDv2(HEX.parseHex(certHash)))))
        });
    }

    private static byte[] cms(SmartCaClient.CertificateInfo certificates, ASN1Set attributes, byte[] signature, byte[] timestamp)
            throws GeneralSecurityException, IOException {
        var leaf = certificates.leaf();
        var certificate = org.bouncycastle.asn1.x509.Certificate.getInstance(ASN1Primitive.fromByteArray(leaf.getEncoded()));
        var digest = new AlgorithmIdentifier(NISTObjectIdentifiers.id_sha256);
        var info = new SignerInfo(new SignerIdentifier(new IssuerAndSerialNumber(certificate.getIssuer(), leaf.getSerialNumber())),
                digest, attributes, new AlgorithmIdentifier(PKCSObjectIdentifiers.rsaEncryption, DERNull.INSTANCE),
                new DEROctetString(signature), new DERSet(new Attribute(PKCSObjectIdentifiers.id_aa_signatureTimeStampToken,
                        new DERSet(ContentInfo.getInstance(ASN1Primitive.fromByteArray(timestamp))))));
        if (certificates.issuerCandidates().size() > 4) throw invalidEnvelope();
        var chain = new ArrayList<org.bouncycastle.asn1.ASN1Encodable>();
        chain.add(certificate);
        for (var issuer : certificates.issuerCandidates()) {
            chain.add(org.bouncycastle.asn1.x509.Certificate.getInstance(ASN1Primitive.fromByteArray(issuer.getEncoded())));
        }
        var signed = new SignedData(new DERSet(digest), new ContentInfo(CMSObjectIdentifiers.data, null),
                new DERSet(chain.toArray(org.bouncycastle.asn1.ASN1Encodable[]::new)), null, new DERSet(info));
        return new ContentInfo(CMSObjectIdentifiers.signedData, signed).getEncoded(ASN1Encoding.DER);
    }

    private static int[] readRange(byte[] pdf, int sourceLength) throws IOException {
        try (var document = Loader.loadPDF(pdf)) {
            var signatures = document.getSignatureDictionaries();
            if (signatures.size() != 1) throw invalidEnvelope();
            var ranges = signatures.getFirst().getByteRange();
            if (ranges == null || ranges.length != 4 || ranges[0] != 0 || ranges[1] < sourceLength
                    || ranges[2] <= ranges[1] || ranges[2] >= pdf.length || ranges[2] - ranges[1] != CONTENTS_BYTES * 2 + 2
                    || ranges[3] != pdf.length - ranges[2] || pdf[ranges[1]] != '<' || pdf[ranges[2] - 1] != '>') {
                throw invalidEnvelope();
            }
            return ranges;
        }
    }

    private static byte[] signedBytes(byte[] pdf, int[] range) {
        var signed = Arrays.copyOf(pdf, range[1] + range[3]);
        System.arraycopy(pdf, range[2], signed, range[1], range[3]);
        return signed;
    }

    private static void requireEmptyContents(byte[] pdf, int[] range) {
        for (int i = range[1] + 1; i < range[2] - 1; i++) if (pdf[i] != '0') throw invalidEnvelope();
    }

    private static void requireSource(byte[] pdf, int sourceLength, String sourceHash) {
        if (sourceLength < 5 || pdf.length <= sourceLength || pdf.length > PrivateBlobStore.MAX_BYTES
                || !JsonSupport.sha256(Arrays.copyOf(pdf, sourceLength)).equals(sourceHash)) throw invalidEnvelope();
    }

    private static IllegalArgumentException invalidEnvelope() { return new IllegalArgumentException("Invalid SmartCA PDF signing envelope"); }
}
