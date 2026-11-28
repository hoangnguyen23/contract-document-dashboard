package vn.contractgovernance.api.signingportal;

import java.io.ByteArrayInputStream;
import java.security.GeneralSecurityException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import vn.contractgovernance.api.shared.ApiException;
import vn.contractgovernance.api.shared.CommandExecutor;
import vn.contractgovernance.api.shared.JsonSupport;
import vn.contractgovernance.api.smartca.SmartCaClient;
import vn.contractgovernance.api.smartca.SmartCaPdfEnvelope;
import vn.contractgovernance.api.smartca.SmartCaSandboxTrust;

@Service
public final class PortalDigitalSigning {
    private record Starting(PortalDigitalStore.Work work, byte[] source, SmartCaClient.SignerBinding binding) {}

    private final SigningPortalService portal;
    private final PortalDigitalStore store;
    private final SmartCaSandboxTrust trust;
    private final SmartCaClient client;
    private final JsonSupport json;
    private final Clock clock;
    private final TransactionTemplate tx;

    PortalDigitalSigning(SigningPortalService portal, PortalDigitalStore store, SmartCaSandboxTrust trust, SmartCaClient client,
            JsonSupport json, Clock clock, PlatformTransactionManager manager) {
        this.portal = portal;
        this.store = store;
        this.trust = trust;
        this.client = client;
        this.json = json;
        this.clock = clock;
        this.tx = new TransactionTemplate(manager);
    }

    JsonNode status(String session) {
        return tx.execute(ignored -> view(portal.digitalSource(session)));
    }

    JsonNode command(String session, String csrf, String inputKey, JsonNode body) {
        portal.requireDigitalCsrf(session, csrf);
        if (!body.isObject() || !body.path("action").isString()) throw ApiException.validation("/action", "Chọn thao tác ký số hợp lệ.");
        switch (body.path("action").asString()) {
            case "START" -> {
                if (body.size() != 3 || !body.path("confirmed").isBoolean() || !body.path("confirmed").asBoolean()
                        || !body.path("artifactHash").isString()) {
                    throw ApiException.validation("/body", "Cần xác nhận gửi đúng bản hợp đồng sang SmartCA sandbox.");
                }
                start(session, CommandExecutor.requireKey(inputKey), body.path("artifactHash").asString());
            }
            case "REFRESH" -> {
                if (body.size() != 1) throw ApiException.validation("/body", "Yêu cầu đối soát chỉ nhận trường action.");
                refresh(session);
            }
            default -> throw ApiException.validation("/action", "Thao tác ký số chưa được hỗ trợ.");
        }
        return status(session);
    }

    private void start(String session, UUID key, String hash) {
        if (!client.isConfigured()) throw ApiException.of("SERVICE_UNAVAILABLE", "SmartCA sandbox chưa được cấu hình.");
        var starting = tx.execute(ignored -> {
            var source = portal.digitalSource(session);
            if (!source.hash().equals(hash)) throw ApiException.of("STATE_CONFLICT", "PDF được xác nhận không khớp lời mời.");
            var previous = store.get(source.invite());
            if (previous.isPresent()) {
                if (!previous.get().key().equals(key)) throw ApiException.of("STATE_CONFLICT", "Lời mời đã có giao dịch ký số.");
                return null;
            }
            var signer = trust.enrollment(source.invite(), source.contract(), source.hash());
            if (signer == null) throw ApiException.of("AUTHORITY_INVALID", "Chưa có chứng thư SmartCA sandbox gắn với lời mời này.");
            var pdf = portal.digitalPdf(session, source.invite(), source.hash());
            return new Starting(store.reserve(source.invite(), key, hash, clock.instant()), pdf, signer);
        });
        if (starting == null) return;
        var work = starting.work();

        final SmartCaClient.CertificateInfo certificate;
        final SmartCaPdfEnvelope.Prepared pdf;
        try {
            certificate = client.lookupCertificate(starting.binding(), UUID.randomUUID());
            trust.verifyEnrolledCertificate(certificate, clock.instant());
            pdf = SmartCaPdfEnvelope.prepare(starting.source(), work.hash(), certificate.leaf(), work.transaction(), work.document());
            var leaf = certificate.leaf().getEncoded();
            var issuer = certificate.issuerCandidates().isEmpty() ? null : certificate.issuerCandidates().getFirst().getEncoded();
            var staged = tx.execute(ignored -> {
                portal.digitalPdf(session, work.invite(), work.hash());
                return store.stage(work, pdf, starting.binding().publicKeySha256(), leaf, issuer, clock.instant());
            });
            if (!Boolean.TRUE.equals(staged)) return;
        } catch (SmartCaClient.GatewayFailure | IllegalArgumentException | GeneralSecurityException failure) {
            store.conclude(work, "REJECTED", clock.instant(), false);
            return;
        }

        try {
            var sent = client.start(starting.binding(), certificate, pdf);
            store.waiting(work, sent.providerTransactionId(), clock.instant());
        } catch (SmartCaClient.GatewayFailure failure) {
            boolean rejected = failure.failure() == SmartCaClient.Failure.REJECTED;
            store.conclude(work, rejected ? "REJECTED" : "UNKNOWN", clock.instant(), !rejected);
        }
    }

    private void refresh(String session) {
        if (!client.isConfigured()) return;
        var work = tx.execute(ignored -> {
            var source = portal.digitalSource(session);
            var found = store.get(source.invite()).orElse(null);
            if (found == null || found.provider() == null || !store.claimPoll(found, clock.instant())) return null;
            return found;
        });
        if (work == null) return;

        final SmartCaClient.CertificateInfo certificate;
        final SmartCaClient.Transaction transaction;
        final SmartCaClient.PollResult result;
        try {
            certificate = certificates(work);
            var digest = new SmartCaClient.PreparedDigest(work.transaction(), work.document(), work.digest());
            transaction = new SmartCaClient.Transaction(work.provider(), digest, work.pin());
            result = client.poll(transaction, certificate);
        } catch (SmartCaClient.GatewayFailure failure) {
            boolean blocked = failure.failure() == SmartCaClient.Failure.INVALID_SIGNATURE;
            store.conclude(work, blocked ? "BLOCKED" : "UNKNOWN", clock.instant(), !blocked);
            return;
        } catch (IllegalArgumentException | GeneralSecurityException invalid) {
            store.conclude(work, "BLOCKED", clock.instant(), false);
            return;
        }

        if (result.progress() != SmartCaClient.Progress.SIGNATURE_BYTES_VERIFIED) {
            store.conclude(work, result.progress() == SmartCaClient.Progress.WAITING ? "WAITING" : "UNKNOWN", clock.instant(), true);
            return;
        }
        try {
            var signedAt = trust.verify(certificate, result, work.created(), clock.instant());
            var prepared = new SmartCaPdfEnvelope.Prepared(work.prepared(), work.sourceSize(), work.hash(),
                    JsonSupport.sha256(certificate.leaf().getEncoded()), transaction.prepared());
            var pdf = SmartCaPdfEnvelope.assembleIntegrityCandidate(prepared, transaction, certificate, result);
            tx.executeWithoutResult(ignored -> portal.storeDigitalSubmission(session, work, pdf, signedAt));
        } catch (IllegalArgumentException | GeneralSecurityException invalid) {
            store.conclude(work, "BLOCKED", clock.instant(), false);
        }
    }

    private JsonNode view(SigningPortalService.DigitalSource source) {
        var work = store.view(source.invite()).orElse(null);
        var result = json.object();
        if (work == null) {
            var enabled = client.isConfigured() && trust.enrollment(source.invite(), source.contract(), source.hash()) != null;
            return result.put("status", enabled ? "NOT_STARTED" : "UNAVAILABLE").putNull("documentId");
        }
        return result.put("status", work.state()).put("documentId", work.documentId().toString());
    }

    private static SmartCaClient.CertificateInfo certificates(PortalDigitalStore.Work work) throws GeneralSecurityException {
        var factory = CertificateFactory.getInstance("X.509");
        var leaf = (X509Certificate) factory.generateCertificate(new ByteArrayInputStream(work.signer()));
        var issuer = work.issuer() == null ? List.<X509Certificate>of()
                : List.of((X509Certificate) factory.generateCertificate(new ByteArrayInputStream(work.issuer())));
        return new SmartCaClient.CertificateInfo(leaf, issuer);
    }
}
