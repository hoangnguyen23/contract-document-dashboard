package vn.contractgovernance.api.signingportal;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;
import vn.contractgovernance.api.shared.Actor;
import vn.contractgovernance.api.shared.ApiException;
import vn.contractgovernance.api.shared.ApiResult;
import vn.contractgovernance.api.shared.CommandExecutor;
import vn.contractgovernance.api.shared.ETags;
import vn.contractgovernance.api.shared.EntityStore;
import vn.contractgovernance.api.shared.JsonSupport;

@Service
public class SigningPortalService {
    private static final int MAX_PNG_BYTES = 512 * 1024;
    private static final int MAX_PNG_BASE64 = ((MAX_PNG_BYTES + 2) / 3) * 4;
    private static final Duration INVITATION_LIFETIME = Duration.ofHours(24);
    private static final Duration SESSION_LIFETIME = Duration.ofMinutes(20);
    private static final long RATE_WINDOW_SECONDS = 300;

    record Exchange(String session, String csrfToken, Instant expiresAt) {}
    record Artifact(byte[] bytes, String sha256) {}
    record DigitalSource(UUID invite, UUID contract, String hash) {}
    private record Access(EntityStore.Entity contract, SigningPortalStore.Invitation invitation,
                          SigningPortalStore.Session session) {}

    private final SigningPortalStore store;
    private final SigningPortalSource source;
    private final SigningPortalCredentials credentials;
    private final PortalEvidenceWriter writer;
    private final PortalDigitalStore digital;
    private final JsonSupport json;
    private final Clock clock;

    SigningPortalService(SigningPortalStore store, SigningPortalSource source, SigningPortalCredentials credentials,
            PortalEvidenceWriter writer, PortalDigitalStore digital, JsonSupport json, Clock clock) {
        this.store = store;
        this.source = source;
        this.credentials = credentials;
        this.writer = writer;
        this.digital = digital;
        this.json = json;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public JsonNode list(UUID contractId, Actor actor) {
        source.requireStaff(contractId, actor);
        var result = json.object();
        var items = json.array();
        var now = clock.instant();
        var recipient = source.frozenRecipient(contractId);
        for (var invite : store.list(contractId)) items.add(summary(invite, recipient, now));
        result.set("items", items);
        return result;
    }

    @Transactional
    public ApiResult create(UUID contractId, JsonNode request, String tag, String idempotencyKey, Actor actor) {
        source.requireStaff(contractId, actor);
        if (!request.isObject() || request.size() != 2 || !isTrue(request.path("attestedRepresentative"))
                || !isTrue(request.path("attestedIndependentChannels"))) {
            throw ApiException.validation("/body", "Cần xác nhận danh tính đại diện và hai kênh giao độc lập.");
        }
        var key = CommandExecutor.requireKey(idempotencyKey);
        ETags.require(tag);
        String fingerprint = fingerprint(contractId + "\n" + tag, request);
        store.arbitrateCreate(actor.id(), key);
        var contract = source.lock(contractId);
        source.requireMaker(contract, actor.id());
        var now = clock.instant();
        var previous = store.byCreate(actor.id(), key);
        if (previous.isPresent()) {
            var invite = previous.get();
            if (!invite.contractId().equals(contractId) || !invite.createFingerprint().equals(fingerprint)) {
                throw ApiException.of("IDEMPOTENCY_CONFLICT", "Khóa yêu cầu đã dùng cho nội dung khác.");
            }
            return new ApiResult(200, summary(invite, source.frozenRecipient(contractId), now),
                    ETags.format(invite.version()), null, true);
        }
        ETags.check(tag, contract.version());
        var binding = source.binding(contract, now);
        if (store.hasLiveInvitation(contractId, now)) {
            throw ApiException.of("STATE_CONFLICT", "Hợp đồng đang có lời mời còn sử dụng được.");
        }
        var id = UUID.randomUUID();
        var token = credentials.token();
        var code = credentials.code();
        var expiry = earlier(now.plus(INVITATION_LIFETIME), binding.signingDeadline());
        var invite = store.create(contractId, binding, actor.id(), key, fingerprint, id, credentials.mac("invite", token),
                credentials.confirmationMac(id, code), now, expiry);
        store.record(invite, "ISSUED", actor.id(), now, null);
        var response = summary(invite, binding.recipientName(), now).put("token", token).put("code", code);
        return new ApiResult(201, response, ETags.format(invite.version()), null);
    }

    @Transactional
    public ApiResult revoke(UUID contractId, UUID inviteId, JsonNode request, String tag, String idempotencyKey, Actor actor) {
        source.requireStaff(contractId, actor);
        if (!request.isObject() || request.size() != 2 || !request.path("action").asString().equals("REVOKE")
                || !request.path("reason").isTextual()) {
            throw ApiException.validation("/body", "Cần chỉ định thao tác thu hồi và lý do.");
        }
        String reason = request.path("reason").asString().strip();
        if (reason.isBlank() || reason.codePointCount(0, reason.length()) > 1000) {
            throw ApiException.validation("/body/reason", "Lý do phải từ 1 đến 1000 ký tự.");
        }
        var key = CommandExecutor.requireKey(idempotencyKey);
        ETags.require(tag);
        var contract = source.lock(contractId);
        source.requireMaker(contract, actor.id());
        var invite = store.lock(inviteId);
        if (!invite.contractId().equals(contractId)) throw ApiException.of("NOT_FOUND", "Không tìm thấy lời mời.");
        var now = clock.instant();
        var recipient = source.frozenRecipient(contractId);
        var fingerprint = fingerprint(contractId + "\n" + inviteId + "\n" + tag, request);
        if (key.equals(invite.revokeKey())) {
            if (!fingerprint.equals(invite.revokeFingerprint())) {
                throw ApiException.of("IDEMPOTENCY_CONFLICT", "Khóa yêu cầu đã dùng cho nội dung khác.");
            }
            return new ApiResult(200, summary(invite, recipient, now), ETags.format(invite.version()), null, true);
        }
        ETags.check(tag, invite.version());
        if (!java.util.Set.of("ISSUED", "REDEEMED").contains(invite.status(now))) {
            throw ApiException.of("STATE_CONFLICT", "Chỉ thu hồi lời mời đang mở.");
        }
        return ApiResult.ok(summary(store.revoke(invite, key, fingerprint, reason, actor.id(), now), recipient, now));
    }

    /** Returning an empty result commits any failed-attempt increments before the controller responds. */
    @Transactional
    public Exchange exchange(JsonNode request, String clientAddress) {
        var now = clock.instant();
        var bucket = Instant.ofEpochSecond(Math.floorDiv(now.getEpochSecond(), RATE_WINDOW_SECONDS) * RATE_WINDOW_SECONDS);
        if (!store.acceptExchange(credentials.mac("exchange-rate", clientAddress), bucket)) {
            throw ApiException.of("RATE_LIMITED", "Đã vượt số lần thử cho phép. Hãy thử lại sau.");
        }
        if (!request.isObject() || request.size() != 2 || !request.path("token").isTextual() || !request.path("code").isTextual()) return null;
        String token = request.path("token").asString();
        String code = request.path("code").asString();
        if (!credentials.validToken(token) || !code.matches("[0-9]{8}")) return null;
        var preview = store.byToken(credentials.mac("invite", token));
        if (preview.isEmpty()) return null;
        var contract = source.lock(preview.get().contractId());
        var invite = store.lock(preview.get().id());
        now = clock.instant();
        if (!invite.status(now).equals("ISSUED")) return null;
        if (!credentials.matches(invite.confirmationMac(), credentials.confirmationMac(invite.id(), code))) {
            store.failedAttempt(invite, now);
            return null;
        }
        try { source.current(contract, invite, now); }
        catch (ApiException failure) { return null; }
        now = clock.instant();
        if (!now.isBefore(invite.expiresAt())) return null;
        var session = credentials.token();
        var expiry = earlier(invite.expiresAt(), now.plus(SESSION_LIFETIME));
        store.redeem(invite, credentials.mac("session", session), now, expiry);
        return new Exchange(session, credentials.csrf(session), expiry);
    }

    @Transactional
    public JsonNode request(String session) {
        var access = access(session);
        var binding = eligible(access);
        return json.object().put("inviteId", access.invitation().id().toString())
                .put("contractId", access.contract().id().toString()).put("recipientName", binding.recipientName())
                .put("artifactId", binding.artifactId().toString()).put("artifactHash", binding.artifactHash())
                .put("expiresAt", JsonSupport.timestamp(access.session().expiresAt())).put("csrfToken", credentials.csrf(session));
    }

    @Transactional
    public Artifact artifact(String session) {
        var access = access(session);
        var binding = eligible(access);
        var bytes = source.bytes(binding);
        var now = clock.instant();
        requireLive(access, now);
        store.record(access.invitation(), "ARTIFACT_READ", access.invitation().portalActorId(), now, binding.artifactId());
        return new Artifact(bytes, binding.artifactHash());
    }

    @Transactional
    public JsonNode status(String session) {
        var access = access(session);
        if (access.invitation().submittedAt() == null) eligible(access);
        return status(access.invitation(), clock.instant());
    }

    @Transactional
    public ApiResult handwriting(String session, String csrf, String idempotencyKey, JsonNode request) {
        if (!credentials.validToken(session)) throw unauthenticated();
        if (!credentials.matches(credentials.csrf(session), csrf)) throw ApiException.of("CSRF_INVALID", "CSRF token không hợp lệ.");
        var key = CommandExecutor.requireKey(idempotencyKey);
        var access = access(session);
        var invite = access.invitation();
        if (!request.isObject() || request.size() != 3 || !isTrue(request.path("confirmed"))
                || !request.path("pngBase64").isTextual() || !request.path("artifactHash").isTextual()) {
            throw ApiException.validation("/body", "Cần xác nhận đúng PDF và nét ký trước khi nộp.");
        }
        var artifactHash = request.path("artifactHash").asString();
        if (!artifactHash.equals(invite.artifactHash())) {
            throw ApiException.of("STATE_CONFLICT", "Mã vân tay PDF không khớp với lời mời.");
        }
        var png = readPng(request.path("pngBase64").asString());
        var fingerprint = JsonSupport.sha256((artifactHash + ":" + JsonSupport.sha256(png)).getBytes(StandardCharsets.US_ASCII));
        if (invite.submittedAt() != null) {
            if (key.equals(invite.submissionKey()) && fingerprint.equals(invite.submissionHash())) {
                return new ApiResult(200, status(invite, clock.instant()), null, null, true);
            }
            throw ApiException.of(key.equals(invite.submissionKey()) ? "IDEMPOTENCY_CONFLICT" : "STATE_CONFLICT",
                    "Lời mời đã dùng để nộp bằng chứng.");
        }
        var binding = eligible(access);
        var approvedPdf = source.bytes(binding);
        if (digital.blocksHandwriting(invite.id())) {
            throw ApiException.of("STATE_CONFLICT", "Lời mời đang có giao dịch ký số cần đối soát.");
        }
        var now = clock.instant();
        requireLive(access, now);
        var fileId = writer.writeHandwriting(access.contract(), invite.id(), invite.portalActorId(), approvedPdf, png, now);
        var submitted = store.submit(invite, key, fingerprint, fileId, now);
        return new ApiResult(201, status(submitted, now), null, null);
    }

    DigitalSource digitalSource(String session) {
        var access = access(session);
        if (access.invitation().submittedAt() == null) eligible(access);
        return new DigitalSource(access.invitation().id(), access.contract().id(), access.invitation().artifactHash());
    }

    void requireDigitalCsrf(String session, String csrf) {
        if (!credentials.validToken(session)) throw unauthenticated();
        if (!credentials.matches(credentials.csrf(session), csrf)) throw ApiException.of("CSRF_INVALID", "CSRF token không hợp lệ.");
    }

    byte[] digitalPdf(String session, UUID inviteId, String hash) {
        var access = access(session);
        var binding = eligible(access);
        if (!access.invitation().id().equals(inviteId) || !binding.artifactHash().equals(hash)) {
            throw ApiException.of("STATE_CONFLICT", "Nguồn giao dịch ký số đã thay đổi.");
        }
        return source.bytes(binding);
    }

    void storeDigitalSubmission(String session, PortalDigitalStore.Work work, byte[] pdf, Instant signedAt) {
        var access = access(session);
        var binding = eligible(access);
        if (!access.invitation().id().equals(work.invite()) || !binding.artifactHash().equals(work.hash())
                || signedAt.isBefore(work.created()) || !signedAt.isBefore(binding.signingDeadline())) {
            throw ApiException.of("STATE_CONFLICT", "Kết quả ký số không khớp nguồn hoặc thời hạn ký.");
        }
        var now = clock.instant();
        requireLive(access, now);
        var invite = access.invitation();
        var file = writer.writeDigital(access.contract(), invite.id(), invite.portalActorId(), pdf, now);
        store.submit(invite, work.key(), JsonSupport.sha256(pdf), file, now);
        digital.submitted(work, signedAt, now);
    }

    @Scheduled(fixedDelay = 300_000)
    @Transactional
    public void purgeAccessState() {
        if (credentials.enabled()) {
            var now = clock.instant();
            store.purgeAccessState(now);
            digital.expire(now);
        }
    }

    private Access access(String session) {
        if (!credentials.validToken(session)) throw unauthenticated();
        var hash = credentials.mac("session", session);
        var initial = store.session(hash).orElseThrow(SigningPortalService::unauthenticated);
        if (!clock.instant().isBefore(initial.expiresAt())) throw unauthenticated();
        var preview = store.invitation(initial.invitationId());
        var contract = source.lock(preview.contractId());
        var invite = store.lock(preview.id());
        var confirmed = store.session(hash).orElseThrow(SigningPortalService::unauthenticated);
        if (!confirmed.invitationId().equals(invite.id())) throw unauthenticated();
        var access = new Access(contract, invite, confirmed);
        requireLive(access, clock.instant());
        source.requireMaker(contract, invite.issuedBy());
        return access;
    }

    private SigningPortalSource.Binding eligible(Access access) {
        if (access.invitation().submittedAt() != null) {
            throw ApiException.of("STATE_CONFLICT", "Đã nộp bằng chứng. Hãy tra cứu tiến độ xử lý.");
        }
        return source.current(access.contract(), access.invitation(), clock.instant());
    }

    private static void requireLive(Access access, Instant now) {
        var invite = access.invitation();
        if (invite.revokedAt() != null || invite.redeemedAt() == null || !now.isBefore(invite.expiresAt())
                || !now.isBefore(access.session().expiresAt())) throw unauthenticated();
    }

    private ObjectNode status(SigningPortalStore.Invitation invite, Instant now) {
        var response = json.object().put("inviteId", invite.id().toString()).put("status", invite.status(now));
        if (invite.evidenceFileId() != null) {
            var file = source.submissionFile(invite.contractId(), invite.evidenceFileId());
            response.put("evidenceFileId", invite.evidenceFileId().toString()).put("scanState", file.path("state").asString());
        }
        return response;
    }

    private ObjectNode summary(SigningPortalStore.Invitation invite, String recipient, Instant now) {
        var item = json.object().put("id", invite.id().toString()).put("version", invite.version())
                .put("status", invite.status(now)).put("recipientName", recipient)
                .put("createdAt", JsonSupport.timestamp(invite.createdAt())).put("expiresAt", JsonSupport.timestamp(invite.expiresAt()));
        putTime(item, "submittedAt", invite.submittedAt());
        putTime(item, "signedAt", invite.submittedAt() == null ? null : digital.signedAt(invite.id()).orElse(invite.submittedAt()));
        putTime(item, "revokedAt", invite.revokedAt());
        if (invite.evidenceFileId() == null) item.putNull("evidenceFileId");
        else item.put("evidenceFileId", invite.evidenceFileId().toString());
        return item;
    }

    private String fingerprint(String sourceKey, JsonNode value) {
        return JsonSupport.sha256((sourceKey + "\n" + json.hash(value)).getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] readPng(String encoded) {
        if (encoded.length() > MAX_PNG_BASE64) throw ApiException.of("FILE_TOO_LARGE", "Ảnh nét ký tối đa 512 KiB.");
        try {
            var decoded = Base64.getDecoder().decode(encoded);
            if (decoded.length > MAX_PNG_BYTES) throw ApiException.of("FILE_TOO_LARGE", "Ảnh nét ký tối đa 512 KiB.");
            if (decoded.length <= 8 || !java.util.Arrays.equals(decoded, 0, 8, new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10}, 0, 8)) {
                throw ApiException.validation("/body/pngBase64", "Cần nộp ảnh nét ký PNG.");
            }
            return decoded;
        } catch (IllegalArgumentException failure) {
            throw ApiException.validation("/body/pngBase64", "Ảnh nét ký phải mã hóa Base64.");
        }
    }

    private static void putTime(ObjectNode object, String key, Instant instant) {
        if (instant == null) object.putNull(key);
        else object.put(key, JsonSupport.timestamp(instant));
    }

    private static boolean isTrue(JsonNode node) { return node.isBoolean() && node.asBoolean(); }
    private static ApiException unauthenticated() { return ApiException.of("UNAUTHENTICATED", "Phiên ký không hợp lệ hoặc đã hết hạn."); }
    private static Instant earlier(Instant left, Instant right) { return left.isBefore(right) ? left : right; }
}
