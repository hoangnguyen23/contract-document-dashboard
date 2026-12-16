package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** Live updates between colleagues, who is looking at a dossier, and notes drawn on a document page. */
class LiveTest extends ApiTest {
    /** Reads server-sent events on a background thread. */
    static final class Events implements AutoCloseable {
        record Event(String name, JsonNode data) {}
        private final BlockingQueue<Event> queue = new LinkedBlockingQueue<>();
        private final InputStream in;

        Events(InputStream in) {
            this.in = in;
            Thread reader = new Thread(() -> {
                try (var lines = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                    String name = null;
                    StringBuilder data = new StringBuilder();
                    for (String line; (line = lines.readLine()) != null; ) {
                        if (line.startsWith("event:")) name = line.substring(6).strip();
                        else if (line.startsWith("data:")) data.append(line.substring(5));
                        else if (line.isEmpty() && name != null) {
                            queue.add(new Event(name, ApiClient.JSON.readTree(data.toString())));
                            name = null;
                            data.setLength(0);
                        }
                    }
                } catch (Exception ignored) {
                    // Closed by the test.
                }
            });
            reader.setDaemon(true);
            reader.start();
        }

        Event next(Predicate<Event> wanted, long seconds) throws InterruptedException {
            long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds);
            while (System.nanoTime() < end) {
                Event e = queue.poll(200, TimeUnit.MILLISECONDS);
                if (e != null && wanted.test(e)) return e;
            }
            return null;
        }

        @Override
        public void close() throws Exception {
            in.close();
        }
    }

    @Test
    void aSentBackDocumentReachesTheStaffAtOnceAndOnlyTheirBranch() throws Exception {
        var staff = as("t.staff");
        var supervisor = as("t.supervisor");
        var otherBranch = as("t.staff.b");
        String dossier = newDossier(staff, "Công ty Cập Nhật Tức Thời");
        String doc = uploadPdf(staff, dossier, "HOP DONG TIN DUNG LIVE", Map.of()).expect(200).json().path("document").path("id").asString();

        try (var mine = new Events(staff.stream("/api/v1/live")); var theirs = new Events(otherBranch.stream("/api/v1/live"))) {
            var hello = mine.next(e -> e.name().equals("hello"), 5);
            assertThat(hello).isNotNull();
            String connection = hello.data().path("connectionId").asString();
            assertThat(theirs.next(e -> e.name().equals("hello"), 5)).isNotNull();

            // The staff opens the dossier; the supervisor sees who is on it.
            var presence = staff.post("/api/v1/live/presence", Map.of("connectionId", connection, "dossierId", dossier)).expect(200).json();
            assertThat(presence.path("viewers").get(0).path("username").asString()).isEqualTo("t.staff");
            var seen = supervisor.get("/api/v1/live/presence?dossierId=" + dossier).expect(200).json();
            assertThat(seen.path("viewers").toString()).contains("t.staff");
            // Another branch cannot ask who looks at this dossier.
            otherBranch.get("/api/v1/live/presence?dossierId=" + dossier).expect(404);

            supervisor.post("/api/v1/documents/" + doc + "/review", Map.of("status", "REJECTED", "note", "Thiếu trang 3")).expect(200);
            var change = mine.next(e -> e.name().equals("change") && e.data().path("action").asString().equals("DOCUMENT_REVIEWED"), 5);
            assertThat(change).as("the staff hears about the review").isNotNull();
            assertThat(change.data().path("documentId").asString()).isEqualTo(doc);
            assertThat(change.data().path("dossierId").asString()).isEqualTo(dossier);
            assertThat(change.data().path("detail").asString()).contains("Trả lại");

            // Branch B hears about its own changes, not branch A's.
            String own = newDossier(otherBranch, "Công ty Chi Nhánh B Tức Thời");
            var first = theirs.next(e -> e.name().equals("change"), 5);
            assertThat(first).isNotNull();
            assertThat(first.data().path("action").asString()).isEqualTo("CUSTOMER_CREATED");
            var next = theirs.next(e -> e.name().equals("change"), 5);
            assertThat(next.data().path("targetId").asString()).isEqualTo(own);
        }
    }

    @Test
    void anAdminChangingACustomerOfOneBranchIsNotAnnouncedToTheOthers() throws Exception {
        var admin = as("t.admin");
        try (var hearA = new Events(as("t.staff").stream("/api/v1/live"));
             var hearB = new Events(as("t.staff.b").stream("/api/v1/live"))) {
            assertThat(hearA.next(e -> e.name().equals("hello"), 5)).isNotNull();
            assertThat(hearB.next(e -> e.name().equals("hello"), 5)).isNotNull();
            String customer = admin.post("/api/v1/customers", Map.of("name", "Công ty Riêng Chi Nhánh B", "taxCode", randomTaxCode(),
                    "branchId", branchB.toString())).expect(200).text("id");
            var own = hearB.next(e -> e.name().equals("change") && e.data().path("targetId").asString().equals(customer), 5);
            assertThat(own).as("branch B hears about its customer").isNotNull();
            assertThat(own.data().path("branchId").asString()).isEqualTo(branchB.toString());
            assertThat(hearA.next(e -> e.name().equals("change") && e.data().path("targetId").asString().equals(customer), 2))
                    .as("branch A does not").isNull();
        }
    }

    @Test
    void notesOnAPageAreSharedResolvedAndRemovedByTheRightPeople() throws Exception {
        var staff = as("t.staff");
        var colleague = as("t.supervisor");
        String dossier = newDossier(staff, "Công ty Ghi Chú Trên Trang");
        String doc = uploadPdf(staff, dossier, "HOP DONG GHI CHU", Map.of()).expect(200).json().path("document").path("id").asString();
        String notes = "/api/v1/documents/" + doc + "/annotations";

        assertThat(staff.post(notes, Map.of("page", 1, "x", 0.1, "y", 0.2, "w", 0.3, "h", 0.05, "body", "")).expect(400).json()
                .path("violations").get(0).path("path").asString()).isEqualTo("/body");
        staff.post(notes, Map.of("page", 1, "x", 1.4, "y", 0.2, "w", 0.3, "h", 0.05, "body", "Ngoài trang")).expect(400);
        as("t.staff.b").post(notes, Map.of("page", 1, "x", 0.1, "y", 0.2, "w", 0.3, "h", 0.05, "body", "Chi nhánh khác")).expect(404);

        try (var watching = new Events(colleague.stream("/api/v1/live"))) {
            assertThat(watching.next(e -> e.name().equals("hello"), 5)).isNotNull();
            var note = staff.post(notes, Map.of("page", 1, "x", 0.1, "y", 0.2, "w", 0.95, "h", 0.05, "color", "rose",
                    "body", "Số tiền ở đây khác hợp đồng gốc")).expect(200).json();
            // The area is kept inside the page.
            assertThat(note.path("w").asDouble()).isEqualTo(0.9);
            assertThat(note.path("versionNo").asInt()).isEqualTo(1);
            assertThat(note.path("mine").asBoolean()).isTrue();
            var pushed = watching.next(e -> e.name().equals("change") && e.data().path("action").asString().equals("ANNOTATION_ADDED"), 5);
            assertThat(pushed).isNotNull();
            assertThat(pushed.data().path("documentId").asString()).isEqualTo(doc);

            String id = note.path("id").asString();
            var listed = colleague.get(notes + "?versionNo=1").expect(200).json();
            assertThat(listed).hasSize(1);
            assertThat(listed.get(0).path("mine").asBoolean()).isFalse();
            assertThat(listed.get(0).path("createdByName").asString()).isEqualTo("Người dùng t.staff");

            // Waiting notes show on the others' morning list.
            assertThat(colleague.get("/api/v1/my-work").expect(200).json().toString()).contains("Số tiền ở đây khác hợp đồng gốc");

            var other = as("t.staff");
            jdbc.sql("insert into users (username, display_name, role, branch_id, password_hash) select 't.staff2', 'Người dùng t.staff2', 'STAFF', ?, password_hash from users where username = 't.staff' on conflict do nothing")
                    .param(branchA).update();
            as("t.staff2").delete("/api/v1/annotations/" + id).expect(403);
            assertThat(colleague.post("/api/v1/annotations/" + id + "/resolve", Map.of("resolved", true)).expect(200).json()
                    .path("resolvedByName").asString()).isEqualTo("Người dùng t.supervisor");
            assertThat(other.get(notes).expect(200).json().get(0).path("resolvedAt").isNull()).isFalse();
            colleague.delete("/api/v1/annotations/" + id).expect(200);
            assertThat(staff.get(notes).expect(200).json()).isEmpty();
        }
        boolean logged = false;
        for (var e : as("t.admin").get("/api/v1/audit-logs?targetId=" + doc).expect(200).json().path("items"))
            logged |= e.path("action").asString().equals("ANNOTATION_DELETED");
        assertThat(logged).isTrue();
    }
}
