package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** Relationship graph, customer timeline, dossier replay, flow, expiry calendar, store-room map, morning list, audit chain view. */
class InsightTest extends ApiTest {
    /** A director's name of letters only, new for each run, so earlier runs' papers do not join the same person. */
    private static final String KHOA = "Khoa" + letters();
    private static final String REGISTRATION = "GIAY CHUNG NHAN DANG KY DOANH NGHIEP Nguoi dai dien theo phap luat Ho va ten: TRAN MINH " + KHOA.toUpperCase() + " Chuc vu Giam doc";
    private static final String NEW_REGISTRATION = "GIAY CHUNG NHAN DANG KY DOANH NGHIEP Nguoi dai dien theo phap luat Ho va ten: LE THU HANG Chuc vu Giam doc";

    private static String letters() {
        var out = new StringBuilder();
        long n = System.nanoTime();
        for (int i = 0; i < 5; i++) { out.append((char) ('a' + n % 26)); n /= 26; }
        return out.toString();
    }

    private String customerOf(ApiClient client, String dossier) {
        return client.get("/api/v1/dossiers/" + dossier).expect(200).text("customerId");
    }

    @Test
    void theGraphJoinsCustomersThroughThePeopleOnTheirPapersAndMarksContradictions() {
        var staff = as("t.staff");
        String first = newDossier(staff, "Công ty Sơ Đồ Một");
        String second = newDossier(staff, "Công ty Sơ Đồ Hai");
        // The same director represents both companies.
        uploadPdf(staff, first, REGISTRATION, Map.of("typeCode", "DKKD", "issuedOn", LocalDate.now().minusYears(2).toString())).expect(200);
        uploadPdf(staff, second, REGISTRATION, Map.of("typeCode", "DKKD")).expect(200);
        // A power of attorney signed by someone who is not the representative: the cross-check flags it.
        uploadPdf(staff, first, "Giay uy quyen BEN UY QUYEN Ong/Ba: Nguyen Van Binh - Chuc vu: Giam doc BEN DUOC UY QUYEN Ong/Ba: Pham Thi Lan - Chuc vu: Ke toan truong", Map.of("typeCode", "UY_QUYEN")).expect(200);

        String customer = customerOf(staff, first);
        var graph = staff.get("/api/v1/graph?customerId=" + customer).expect(200).json();
        var ids = new ArrayList<String>();
        for (var n : graph.path("nodes")) ids.add(n.path("id").asString());
        assertThat(ids).contains("customer:" + customer, "customer:" + customerOf(staff, second), "person:tran minh " + KHOA.toLowerCase(), "person:pham thi lan");
        JsonNode khoa = node(graph, "person:tran minh " + KHOA.toLowerCase());
        assertThat(khoa.path("label").asString()).isEqualTo("Tran Minh " + KHOA);
        assertThat(khoa.path("sub").asString()).startsWith("Liên quan ").doesNotEndWith(" 1 khách hàng");
        assertThat(graph.path("summary").path("sharedPersons").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(edgeKinds(graph, "person:tran minh " + KHOA.toLowerCase())).contains("REPRESENTS");
        assertThat(edgeKinds(graph, "person:pham thi lan")).contains("ACTS_FOR", "GRANTEE");
        boolean conflict = false;
        for (var e : graph.path("edges")) conflict |= e.path("conflict").asBoolean();
        assertThat(conflict).as("the grantor is not the representative").isTrue();
        assertThat(graph.path("summary").path("conflicts").asInt()).isPositive();

        // Another branch does not see this customer.
        as("t.staff.b").get("/api/v1/graph?customerId=" + customer).expect(404);
        for (var n : as("t.staff.b").get("/api/v1/graph").expect(200).json().path("nodes")) assertThat(n.path("id").asString()).isNotEqualTo("customer:" + customer);
    }

    @Test
    void theTimelineShowsAChangeOfRepresentativeAndTheReplayRebuildsTheDossier() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Dòng Thời Gian");
        uploadPdf(staff, dossier, REGISTRATION, Map.of("typeCode", "DKKD", "issuedOn", LocalDate.now().minusYears(3).toString())).expect(200);
        String later = uploadPdf(staff, dossier, NEW_REGISTRATION, Map.of("typeCode", "DKKD", "issuedOn", LocalDate.now().minusMonths(2).toString()))
                .expect(200).json().path("document").path("id").asString();
        uploadPdf(staff, dossier, "GIAY UY QUYEN", Map.of("typeCode", "UY_QUYEN", "expiresOn", LocalDate.now().plusDays(10).toString())).expect(200);
        supervisor.post("/api/v1/documents/" + later + "/review", Map.of("status", "REJECTED", "note", "Bản mờ")).expect(200);
        staff.upload("/api/v1/documents/" + later + "/versions", "ban-ro.pdf", "application/pdf", pdf(NEW_REGISTRATION + " BAN RO"), Map.of()).expect(200);

        var timeline = staff.get("/api/v1/customers/" + customerOf(staff, dossier) + "/timeline").expect(200).json();
        var kinds = new ArrayList<String>();
        for (var e : timeline.path("events")) kinds.add(e.path("kind").asString());
        assertThat(kinds).contains("CUSTOMER_CREATED", "DOSSIER_CREATED", "DOCUMENT_UPLOADED", "DOCUMENT_ISSUED", "DOCUMENT_EXPIRES",
                "REPRESENTATIVE", "REPRESENTATIVE_CHANGED", "DOCUMENT_REJECTED");
        for (var e : timeline.path("events")) {
            if (e.path("kind").asString().equals("REPRESENTATIVE_CHANGED")) assertThat(e.path("detail").asString()).isEqualTo("Le Thu Hang");
            if (e.path("kind").asString().equals("DOCUMENT_EXPIRES")) assertThat(e.path("tone").asString()).isEqualTo("amber");
        }
        as("t.staff.b").get("/api/v1/customers/" + customerOf(staff, dossier) + "/timeline").expect(404);

        var replay = staff.get("/api/v1/dossiers/" + dossier + "/replay").expect(200).json();
        assertThat(replay.path("documents")).hasSize(3);
        var events = new ArrayList<String>();
        for (var e : replay.path("events")) events.add(e.path("kind").asString() + ":" + e.path("to").asString(""));
        assertThat(events).contains("DOSSIER_CREATED:IN_PROGRESS", "DOC_ADDED:", "REVIEW:REJECTED", "VERSION_ADDED:");
        for (var d : replay.path("documents"))
            if (d.path("id").asString().equals(later)) assertThat(d.path("versions")).hasSize(2);
        for (var e : replay.path("events"))
            if (e.path("kind").asString().equals("VERSION_ADDED")) assertThat(e.path("versionNo").asInt()).isEqualTo(2);
        as("t.staff.b").get("/api/v1/dossiers/" + dossier + "/replay").expect(404);
    }

    @Test
    void reportsFlowCalendarMapAndMorningList() {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Báo Cáo Dòng Chảy");
        String doc = uploadPdf(staff, dossier, "HOP DONG", Map.of("expiresOn", LocalDate.now().plusDays(12).toString())).expect(200)
                .json().path("document").path("id").asString();
        supervisor.post("/api/v1/documents/" + doc + "/review", Map.of("status", "REJECTED", "note", "Sai số")).expect(200);

        var flow = staff.get("/api/v1/reports/flow").expect(200).json();
        assertThat(flow.path("dossiers").asLong()).isPositive();
        long rejected = 0;
        for (var n : flow.path("nodes")) if (n.path("id").asString().equals("review:rejected")) rejected = n.path("value").asLong();
        assertThat(rejected).isPositive();
        for (var l : flow.path("links")) assertThat(l.path("value").asLong()).isPositive();

        var calendar = staff.get("/api/v1/reports/expiry-calendar").expect(200).json();
        boolean found = false;
        for (var day : calendar.path("days"))
            for (var d : day.path("documents")) found |= d.path("id").asString().equals(doc) && day.path("date").asString().equals(LocalDate.now().plusDays(12).toString());
        assertThat(found).isTrue();
        for (var day : as("t.staff.b").get("/api/v1/reports/expiry-calendar").expect(200).json().path("days"))
            for (var d : day.path("documents")) assertThat(d.path("id").asString()).isNotEqualTo(doc);

        String code = "M" + System.nanoTime() % 1_000_000;
        String location = supervisor.post("/api/v1/storage-locations", Map.of("code", code + "-A-01", "name", "Tủ A ngăn 1", "capacity", 4))
                .expect(200).text("id");
        staff.put("/api/v1/dossiers/" + dossier + "/location", Map.of("locationId", location)).expect(200);
        var map = staff.get("/api/v1/storage-map").expect(200).json();
        boolean filed = false;
        for (var l : map.path("locations"))
            if (l.path("id").asString().equals(location)) filed = l.path("dossiers").get(0).path("id").asString().equals(dossier);
        assertThat(filed).isTrue();

        var work = staff.get("/api/v1/my-work").expect(200).json();
        assertThat(work.path("greeting").asString()).startsWith("Chào");
        assertThat(section(work, "rejected").toString()).contains(doc);
        assertThat(section(work, "expiring").toString()).contains(doc);
        assertThat(section(work, "review").isMissingNode()).as("staff do not review").isTrue();
        assertThat(section(supervisor.get("/api/v1/my-work").expect(200).json(), "review").isMissingNode()).isFalse();
    }

    @Test
    void theChainViewGivesWhatEachHashIsComputedFrom() throws Exception {
        as("t.staff").get("/api/v1/audit-logs/chain").expect(403);
        var chain = as("t.admin").get("/api/v1/audit-logs/chain?limit=10").expect(200).json();
        var entries = chain.path("entries");
        assertThat(entries.size()).isBetween(2, 10);
        String sep = chain.path("separator").asString();
        for (int i = 0; i < entries.size(); i++) {
            var e = entries.get(i);
            assertThat(e.path("valid").asBoolean()).isTrue();
            String canonical = String.join(sep, List.of(e.path("chainNo").asString(), e.path("id").asString(), e.path("atUtc").asString(),
                    e.path("userId").asString(), e.path("username").asString(), e.path("branchId").asString(), e.path("action").asString(),
                    e.path("targetType").asString(), e.path("targetId").asString(), e.path("detail").asString(), e.path("ipAddress").asString(),
                    e.path("prevHash").asString()));
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8)));
            assertThat(hash).as("entry %s", e.path("chainNo").asLong()).isEqualTo(e.path("hash").asString());
            if (i + 1 < entries.size()) assertThat(e.path("prevHash").asString()).isEqualTo(entries.get(i + 1).path("hash").asString());
        }
    }

    private static JsonNode node(JsonNode graph, String id) {
        for (var n : graph.path("nodes")) if (n.path("id").asString().equals(id)) return n;
        throw new AssertionError("no node " + id);
    }

    private static List<String> edgeKinds(JsonNode graph, String node) {
        var kinds = new ArrayList<String>();
        for (var e : graph.path("edges")) if (e.path("source").asString().equals(node)) kinds.add(e.path("kind").asString());
        return kinds;
    }

    private static JsonNode section(JsonNode work, String key) {
        for (var s : work.path("sections")) if (s.path("key").asString().equals(key)) return s;
        return tools.jackson.databind.node.MissingNode.getInstance();
    }
}
