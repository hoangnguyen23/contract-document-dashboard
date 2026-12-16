package vn.documentarchive.document;

import java.io.IOException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.interactive.digitalsignature.PDSignature;
import org.bouncycastle.asn1.ASN1InputStream;
import org.bouncycastle.asn1.cms.Attribute;
import org.bouncycastle.asn1.cms.ContentInfo;
import org.bouncycastle.asn1.cms.CMSAttributes;
import org.bouncycastle.asn1.cms.Time;
import org.bouncycastle.asn1.x500.RDN;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.asn1.x500.style.BCStyle;
import org.bouncycastle.asn1.x500.style.IETFUtils;
import org.bouncycastle.cert.X509CertificateHolder;
import org.bouncycastle.cms.CMSProcessableByteArray;
import org.bouncycastle.cms.CMSSignedData;
import org.bouncycastle.cms.SignerInformation;
import org.bouncycastle.cms.jcajce.JcaSimpleSignerInfoVerifierBuilder;

/**
 * Reads the digital signatures in a PDF and checks each one: that the signed bytes are unchanged (the CMS signature
 * verifies with the signer's certificate), whether the file was extended after signing, and whether the certificate
 * was within its validity period when signed. Whether the issuing CA is trusted is not checked: the archive keeps no
 * list of accredited CAs, so the issuer is shown for people to judge.
 */
public final class SignatureInspector {
    public enum Status { VALID, MODIFIED_AFTER, INVALID, UNREADABLE }

    public record Signature(Status status, String signerName, String organization, String issuer, String serialNumber,
                            Instant signedAt, Instant certificateFrom, Instant certificateTo, Boolean certificateValidAtSigning,
                            boolean coversWholeFile, String reason, String location, String subFilter) {}

    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(SignatureInspector.class);

    private SignatureInspector() {}

    public static List<Signature> inspect(byte[] file) throws IOException {
        var out = new ArrayList<Signature>();
        try (var pdf = Loader.loadPDF(file)) {
            for (PDSignature sig : pdf.getSignatureDictionaries()) out.add(check(sig, file));
        }
        return out;
    }

    private static Signature check(PDSignature sig, byte[] file) {
        int[] range = sig.getByteRange();
        boolean whole = range != null && range.length == 4 && range[0] == 0 && (long) range[2] + range[3] == file.length;
        String subFilter = sig.getSubFilter();
        Instant dictionaryDate = sig.getSignDate() == null ? null : sig.getSignDate().toInstant();
        try {
            byte[] signed = sig.getSignedContent(file);
            // The value is padded with zeros up to the space reserved for it; read just the first ASN.1 object.
            ContentInfo contents;
            try (var in = new ASN1InputStream(sig.getContents())) {
                contents = ContentInfo.getInstance(in.readObject());
            }
            CMSSignedData cms;
            boolean contentMatches = true;
            if ("adbe.pkcs7.sha1".equals(subFilter)) {
                // The signature wraps the SHA-1 of the signed bytes instead of signing them directly.
                cms = new CMSSignedData(contents);
                var inner = (byte[]) cms.getSignedContent().getContent();
                contentMatches = Arrays.equals(inner, MessageDigest.getInstance("SHA-1").digest(signed));
            } else {
                cms = new CMSSignedData(new CMSProcessableByteArray(signed), contents);
            }
            SignerInformation signer = cms.getSignerInfos().getSigners().iterator().next();
            @SuppressWarnings("unchecked")
            var matches = cms.getCertificates().getMatches(signer.getSID());
            if (matches.isEmpty()) return unreadable(sig, whole, dictionaryDate);
            var cert = (X509CertificateHolder) matches.iterator().next();
            boolean intact = contentMatches && verifies(signer, cert);
            Instant signedAt = signingTime(signer);
            if (signedAt == null) signedAt = dictionaryDate;
            Boolean validAtSigning = signedAt == null ? null : cert.isValidOn(java.util.Date.from(signedAt));
            Status status = !intact ? Status.INVALID : whole ? Status.VALID : Status.MODIFIED_AFTER;
            return new Signature(status, name(cert.getSubject(), BCStyle.CN, sig.getName()), name(cert.getSubject(), BCStyle.O, null),
                    name(cert.getIssuer(), BCStyle.CN, cert.getIssuer().toString()), cert.getSerialNumber().toString(16).toUpperCase(),
                    signedAt, cert.getNotBefore().toInstant(), cert.getNotAfter().toInstant(), validAtSigning, whole,
                    sig.getReason(), sig.getLocation(), subFilter);
        } catch (Exception ex) {
            LOG.info("Could not check a PDF signature: {}", ex.toString());
            return unreadable(sig, whole, dictionaryDate);
        }
    }

    /** A digest mismatch is reported as an exception rather than false; both mean the signed bytes changed. */
    private static boolean verifies(SignerInformation signer, X509CertificateHolder cert) throws Exception {
        try {
            return signer.verify(new JcaSimpleSignerInfoVerifierBuilder().build(cert));
        } catch (org.bouncycastle.cms.CMSSignerDigestMismatchException ex) {
            return false;
        }
    }

    private static Signature unreadable(PDSignature sig, boolean whole, Instant date) {
        return new Signature(Status.UNREADABLE, sig.getName(), null, null, null, date, null, null, null, whole,
                sig.getReason(), sig.getLocation(), sig.getSubFilter());
    }

    private static Instant signingTime(SignerInformation signer) {
        var attributes = signer.getSignedAttributes();
        if (attributes == null) return null;
        Attribute attribute = attributes.get(CMSAttributes.signingTime);
        if (attribute == null || attribute.getAttrValues().size() == 0) return null;
        return Time.getInstance(attribute.getAttrValues().getObjectAt(0)).getDate().toInstant();
    }

    private static String name(X500Name name, org.bouncycastle.asn1.ASN1ObjectIdentifier part, String fallback) {
        RDN[] rdns = name.getRDNs(part);
        return rdns.length == 0 ? fallback : IETFUtils.valueToString(rdns[0].getFirst().getValue());
    }

}
