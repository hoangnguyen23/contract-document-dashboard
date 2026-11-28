package vn.contractgovernance.api.smartca;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertPathBuilder;
import java.security.cert.CertStore;
import java.security.cert.CertificateFactory;
import java.security.cert.CollectionCertStoreParameters;
import java.security.cert.PKIXBuilderParameters;
import java.security.cert.PKIXCertPathBuilderResult;
import java.security.cert.TrustAnchor;
import java.security.cert.X509CRL;
import java.security.cert.X509CertSelector;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.bouncycastle.cert.X509CertificateHolder;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.cms.CMSSignedData;
import org.bouncycastle.cms.jcajce.JcaSimpleSignerInfoVerifierBuilder;
import org.bouncycastle.tsp.TimeStampToken;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.contractgovernance.api.shared.JsonSupport;

/** Operator-provisioned UAT trust and signer mapping. Provider-supplied roots are never trust anchors. */
@Component
public final class SmartCaSandboxTrust {
    private static final int MAX_CONFIGURATION_BYTES = 1024 * 1024;
    private final JsonSupport json;
    private final Path enrollment;
    private final Set<TrustAnchor> roots;
    private final Path crls;

    public SmartCaSandboxTrust(SmartCaClient client, JsonSupport json,
            @Value("${cg.smartca.sandbox.enrollment-file:}") String enrollment,
            @Value("${cg.smartca.sandbox.trust-roots:}") String roots,
            @Value("${cg.smartca.sandbox.crls:}") String crls) {
        this.json = json;
        if (!client.isConfigured()) { this.enrollment = null; this.crls = null; this.roots = Set.of(); return; }
        if (enrollment.isBlank() || roots.isBlank() || crls.isBlank()) throw failure();
        this.enrollment = Path.of(enrollment);
        this.crls = Path.of(crls);
        try {
            this.roots = certificateFactory().generateCertificates(new ByteArrayInputStream(read(Path.of(roots))))
                    .stream().map(cert -> (X509Certificate) cert).map(cert -> {
                        if (cert.getBasicConstraints() < 0 || !cert.getIssuerX500Principal().equals(cert.getSubjectX500Principal())) throw failure();
                        return new TrustAnchor(cert, null);
                    }).collect(Collectors.toUnmodifiableSet());
            if (this.roots.isEmpty()) throw failure();
        } catch (GeneralSecurityException exception) { throw failure(); }
    }

    public SmartCaClient.SignerBinding enrollment(UUID invitationId, UUID contractId, String artifactHash) {
        if (enrollment == null) return null;
        var item = json.parse(new String(read(enrollment), java.nio.charset.StandardCharsets.UTF_8)).path(invitationId.toString());
        if (item.isMissingNode()) return null;
        if (!item.isObject() || !item.path("contractId").asString().equals(contractId.toString())
                || !item.path("artifactHash").asString().equals(artifactHash)) throw failure();
        return new SmartCaClient.SignerBinding(item.path("subscriberId").asString(), item.path("certificateSerial").asString(),
                item.path("publicKeySha256").asString());
    }

    public Instant verify(SmartCaClient.CertificateInfo signer, SmartCaClient.PollResult reply, Instant startedAt, Instant now) {
        try {
            var crlList = currentCrls();
            var timestamp = new TimeStampToken(new CMSSignedData(reply.unverifiedTimestamp()));
            var info = timestamp.getTimeStampInfo();
            var time = info.getGenTime().toInstant();
            if (time.isBefore(startedAt) || time.isAfter(now)) throw failure();
            var digest = switch (info.getMessageImprintAlgOID().getId()) {
                case "2.16.840.1.101.3.4.2.1" -> "SHA-256";
                case "2.16.840.1.101.3.4.2.2" -> "SHA-384";
                case "2.16.840.1.101.3.4.2.3" -> "SHA-512";
                default -> throw failure();
            };
            if (!MessageDigest.isEqual(info.getMessageImprintDigest(), MessageDigest.getInstance(digest).digest(reply.signature()))) throw failure();
            var holderList = timestamp.getCertificates().getMatches(null);
            if (holderList.isEmpty() || holderList.size() > 12) throw failure();
            var matches = timestamp.getCertificates().getMatches(timestamp.getSID());
            if (matches.size() != 1) throw failure();
            var converter = new JcaX509CertificateConverter();
            var tsa = converter.getCertificate((X509CertificateHolder) matches.iterator().next());
            var candidates = new ArrayList<X509Certificate>();
            for (var holder : holderList) candidates.add(converter.getCertificate(holder));
            timestamp.validate(new JcaSimpleSignerInfoVerifierBuilder().build(tsa));
            validateChain(tsa, candidates, crlList, time, now);
            validateChain(signer.leaf(), signer.issuerCandidates(), crlList, time, now);
            return time;
        } catch (Exception failure) { throw failure(); }
    }

    public void verifyEnrolledCertificate(SmartCaClient.CertificateInfo signer, Instant now) {
        try { validateChain(signer.leaf(), signer.issuerCandidates(), currentCrls(), now, now); }
        catch (GeneralSecurityException failure) { throw failure(); }
    }

    private List<X509CRL> currentCrls() throws GeneralSecurityException {
        return certificateFactory().generateCRLs(new ByteArrayInputStream(read(crls)))
                .stream().map(X509CRL.class::cast).toList();
    }

    private void validateChain(X509Certificate leaf, List<X509Certificate> candidates, List<X509CRL> crls,
                               Instant signedAt, Instant now) throws GeneralSecurityException {
        var selector = new X509CertSelector();
        selector.setCertificate(leaf);
        var params = new PKIXBuilderParameters(roots, selector);
        params.setDate(Date.from(signedAt));
        params.setRevocationEnabled(false);
        var certs = new ArrayList<>(candidates);
        certs.add(leaf);
        params.addCertStore(CertStore.getInstance("Collection", new CollectionCertStoreParameters(certs)));
        var result = (PKIXCertPathBuilderResult) CertPathBuilder.getInstance("PKIX").build(params);
        var path = result.getCertPath().getCertificates();
        if (path.isEmpty()) throw failure();
        for (int i = 0; i < path.size(); i++) {
            var cert = (X509Certificate) path.get(i);
            var issuer = i + 1 == path.size() ? result.getTrustAnchor().getTrustedCert() : (X509Certificate) path.get(i + 1);
            var current = crls.stream().filter(crl -> crl.getIssuerX500Principal().equals(issuer.getSubjectX500Principal())
                    && crl.getNextUpdate() != null && !crl.getThisUpdate().toInstant().isAfter(now)
                    && crl.getNextUpdate().toInstant().isAfter(now)).filter(crl -> authentic(crl, issuer))
                    .max(java.util.Comparator.comparing(X509CRL::getThisUpdate)).orElseThrow(SmartCaSandboxTrust::failure);
            if (current.isRevoked(cert)) throw failure();
        }
    }

    private static boolean authentic(X509CRL crl, X509Certificate issuer) {
        // Only complete issuer CRLs qualify. Delta and issuing-distribution-point CRLs have different scope.
        if (crl.getExtensionValue("2.5.29.27") != null || crl.getExtensionValue("2.5.29.28") != null) return false;
        try { crl.verify(issuer.getPublicKey()); return true; }
        catch (GeneralSecurityException exception) { return false; }
    }

    private static CertificateFactory certificateFactory() throws GeneralSecurityException { return CertificateFactory.getInstance("X.509"); }

    private static byte[] read(Path file) {
        try (var input = Files.newInputStream(file)) {
            var bytes = input.readNBytes(MAX_CONFIGURATION_BYTES + 1);
            if (bytes.length == 0 || bytes.length > MAX_CONFIGURATION_BYTES) throw failure();
            return bytes;
        } catch (IOException exception) { throw failure(); }
    }

    static IllegalArgumentException failure() { return new IllegalArgumentException("SmartCA sandbox trust could not be established"); }
}
