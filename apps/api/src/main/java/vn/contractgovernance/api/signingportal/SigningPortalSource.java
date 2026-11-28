package vn.contractgovernance.api.signingportal;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Locale;
import java.util.UUID;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import vn.contractgovernance.api.contract.ContractLifecycle;
import vn.contractgovernance.api.contract.OriginalAgreementService;
import vn.contractgovernance.api.customer.CustomerAccess;
import vn.contractgovernance.api.files.FileService;
import vn.contractgovernance.api.identity.UserDirectory;
import vn.contractgovernance.api.shared.Actor;
import vn.contractgovernance.api.shared.ApiException;
import vn.contractgovernance.api.shared.CalendarService;
import vn.contractgovernance.api.shared.EntityStore;
import vn.contractgovernance.api.shared.JsonSupport;
import vn.contractgovernance.api.signing.SigningEvidence;

@Component
final class SigningPortalSource {
    record Binding(UUID revisionId, UUID artifactId, String artifactHash, String sourceHash,
                   String recipientHash, String recipientName, Instant signingDeadline) {}

    private final EntityStore entities;
    private final ContractLifecycle lifecycle;
    private final OriginalAgreementService originals;
    private final SigningEvidence evidence;
    private final CustomerAccess customers;
    private final UserDirectory users;
    private final FileService files;
    private final JsonSupport json;
    private final CalendarService calendar;
    private final SigningPortalCredentials credentials;

    SigningPortalSource(EntityStore entities, ContractLifecycle lifecycle, OriginalAgreementService originals,
            SigningEvidence evidence, CustomerAccess customers, UserDirectory users, FileService files, JsonSupport json,
            CalendarService calendar, SigningPortalCredentials credentials) {
        this.entities = entities;
        this.lifecycle = lifecycle;
        this.originals = originals;
        this.evidence = evidence;
        this.customers = customers;
        this.users = users;
        this.files = files;
        this.json = json;
        this.calendar = calendar;
        this.credentials = credentials;
    }

    EntityStore.Entity lock(UUID contractId) { return lifecycle.lock(contractId); }

    void requireStaff(UUID contractId, Actor actor) {
        var current = users.actor(actor.id());
        current.requireRole("MAKER", "CHECKER");
        lifecycle.require(contractId, current);
    }

    void requireMaker(EntityStore.Entity contract, UUID makerId) {
        var current = users.actor(makerId);
        current.requireBranch(contract.branchId());
        customers.authorizeAssignedMaker(id(contract.body(), "relationshipId"), current);
    }

    String frozenRecipient(UUID contractId) {
        return originals.source(contractId).body().path("revision").path("representation").path("personName").asString();
    }

    Binding binding(EntityStore.Entity contract, Instant now) {
        var body = contract.body();
        if (!body.path("state").asString().equals("PREPARED") || !body.hasNonNull("approvedArtifactId")
                || !body.hasNonNull("approvedArtifactHash") || ContractLifecycle.unresolvedRisk(body)
                || body.path("readiness").asString().equals("REVIEW_REQUIRED")) {
            throw ApiException.of("READINESS_BLOCKED", "Hợp đồng chưa ở trạng thái phù hợp để cung cấp PDF cho người ký.");
        }
        var start = calendar.startOfDay(LocalDate.parse(body.path("approvedTerms").path("startOn").asString()));
        if (!now.isBefore(start)) throw ApiException.of("LATE_SIGNING", "Đã đến mốc chặn ký của hợp đồng.");
        evidence.requireMaterial(contract);

        var agreement = originals.source(contract.id());
        var revision = agreement.body().path("revision");
        var revisionId = id(body, "approvedRevisionId");
        if (!agreement.hash().equals(json.hash(agreement.body())) || !revision.path("id").asString().equals(revisionId.toString())) {
            throw ApiException.of("STORAGE_INTEGRITY", "Nguồn hồ sơ ký đã duyệt không khớp.");
        }
        var representation = revision.path("representation");
        var frozen = revision.path("contact");
        var relationship = entities.require("Relationship", id(body, "relationshipId"));
        var current = relationship.body().path("confirmedContact");
        String representative = representation.path("personName").asString().strip();
        if (!frozen.isObject() || !json.nfc(frozen).equals(json.nfc(current))
                || !representation.hasNonNull("sourceFileId") || representative.isBlank()
                || !sameName(representative, frozen.path("personName").asString())
                || frozen.path("email").asString().isBlank() || frozen.path("phone").asString().isBlank()) {
            throw ApiException.of("AUTHORITY_INVALID", "Chưa xác nhận được đại diện đã duyệt với hai kênh liên hệ hiện hành.");
        }
        var validFrom = calendar.startOfDay(LocalDate.parse(representation.path("validFrom").asString()));
        var deadline = start;
        if (representation.hasNonNull("validTo")) deadline = earlier(deadline,
                calendar.startOfDay(LocalDate.parse(representation.path("validTo").asString())));
        if (representation.hasNonNull("knownRevocationAt")) deadline = earlier(deadline,
                Instant.parse(representation.path("knownRevocationAt").asString()));
        if (now.isBefore(validFrom) || !now.isBefore(deadline)) {
            throw ApiException.of("AUTHORITY_INVALID", "Bằng chứng thẩm quyền không bao phủ thời điểm ký.");
        }

        var artifactId = id(body, "approvedArtifactId");
        var artifactHash = body.path("approvedArtifactHash").asString();
        var authorityId = id(representation, "sourceFileId");
        evidence.manifest(contract, java.util.List.of(artifactId, authorityId), null);
        var count = entities.jdbc().queryForObject("""
                select count(*) from cg_agreement_artifact where contract_id=? and file_id=? and artifact_hash=? and source_hash=?
                """, Long.class, contract.id(), artifactId, artifactHash, agreement.hash());
        if (count == null || count != 1) throw ApiException.of("STORAGE_INTEGRITY", "Liên kết PDF đã duyệt không khớp.");
        var file = entities.require("File", artifactId).body();
        if (!file.path("sha256").asString().equals(artifactHash)
                || !file.path("mediaType").asString().equals("application/pdf")
                || !file.path("origin").asString().equals("GENERATED")
                || !file.path("targetId").asString().equals(contract.id().toString())) {
            throw ApiException.of("STORAGE_INTEGRITY", "Tệp không phải bản PDF do hệ thống kết xuất cho hợp đồng này.");
        }
        return new Binding(revisionId, artifactId, artifactHash, agreement.hash(),
                credentials.mac("recipient-binding", json.hash(frozen)), representative, deadline);
    }

    Binding current(EntityStore.Entity contract, SigningPortalStore.Invitation invitation, Instant now) {
        requireMaker(contract, invitation.issuedBy());
        var current = binding(contract, now);
        if (!current.revisionId().equals(invitation.revisionId()) || !current.artifactId().equals(invitation.artifactId())
                || !current.artifactHash().equals(invitation.artifactHash()) || !current.sourceHash().equals(invitation.sourceHash())
                || !credentials.matches(current.recipientHash(), invitation.recipientHash())) {
            throw ApiException.of("STATE_CONFLICT", "Nguồn hợp đồng hoặc người nhận đã đổi.");
        }
        return current;
    }

    byte[] bytes(Binding source) {
        var bytes = files.bytesForScan(source.artifactId(), source.artifactHash());
        if (bytes.length < 5 || bytes.length > 10 * 1024 * 1024) {
            throw ApiException.of("STORAGE_INTEGRITY", "PDF đã duyệt nằm ngoài kích thước được phép.");
        }
        return bytes;
    }

    JsonNode submissionFile(UUID contractId, UUID fileId) {
        var file = entities.require("File", fileId).body();
        if (!file.path("targetKind").asString().equals("CONTRACT")
                || !file.path("targetId").asString().equals(contractId.toString())
                || !file.path("purpose").asString().equals("SIGNING_COPY")) {
            throw ApiException.of("STORAGE_INTEGRITY", "Bằng chứng nộp không khớp hợp đồng.");
        }
        return file;
    }

    private static boolean sameName(String left, String right) {
        return normalizeName(left).equals(normalizeName(right));
    }

    private static String normalizeName(String name) {
        return java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFC)
                .strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    private static Instant earlier(Instant left, Instant right) { return left.isBefore(right) ? left : right; }
    private static UUID id(JsonNode value, String name) { return UUID.fromString(value.path(name).asString()); }
}
