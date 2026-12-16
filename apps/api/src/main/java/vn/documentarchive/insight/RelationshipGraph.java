package vn.documentarchive.insight;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;
import vn.documentarchive.document.PartyExtractor;
import vn.documentarchive.dossier.Consistency;

/**
 * The web of a branch's customers: each customer, the people who represent it or act for it under a power of
 * attorney, its dossiers and their documents, and the legal papers shared between dossiers. A person found on
 * the papers of two companies is one node, so a director who runs several customers shows up at a glance.
 * Wherever the cross-check of a dossier (see Consistency) found a contradiction, the documents involved are
 * joined by a red edge. People come from details a person confirmed, otherwise from the rules reading the text.
 */
@RestController
@RequestMapping("/api/v1/graph")
class RelationshipGraph {
    enum Kind { CUSTOMER, PERSON, DOSSIER, DOCUMENT }

    record Node(String id, Kind kind, String label, String sub, UUID refId, UUID dossierId, String status, String typeCode,
                boolean conflict, List<String> findings, String branchCode, boolean focus) {}
    record Edge(String source, String target, String kind, String label, boolean conflict) {}
    record Summary(int customers, int persons, int sharedPersons, int dossiers, int documents, int conflicts) {}
    record Graph(List<Node> nodes, List<Edge> edges, Summary summary, Instant builtAt, boolean documentsOmitted) {}

    private record Customer(UUID id, String name, String taxCode, String branchCode) {}
    private record Dossier(UUID id, String code, String title, String status, String kind, UUID customerId, String typeName, Instant updatedAt) {}
    private record Doc(UUID id, UUID dossierId, UUID customerId, String typeCode, String typeName, String title, LocalDate issuedOn,
                       LocalDate expiresOn, String review, Map<String, String> details, String text) {}

    private static final int MAX_DOCUMENT_NODES = 250;
    private static final int MAX_CHECKED_DOSSIERS = 80;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final JdbcClient jdbc;
    private final Consistency consistency;
    /** Cross-check results by dossier, reused until the dossier changes. */
    private final Map<UUID, Map.Entry<Instant, Consistency.Report>> checked = new ConcurrentHashMap<>();

    RelationshipGraph(JdbcClient jdbc, Consistency consistency) {
        this.jdbc = jdbc;
        this.consistency = consistency;
    }

    @GetMapping
    Graph graph(Actor actor, @RequestParam(required = false) UUID customerId, @RequestParam(required = false) UUID branchId) {
        UUID branch = actor.scopeBranch(branchId);
        if (customerId != null) {
            UUID customerBranch = jdbc.sql("select branch_id from customers where id = ?").param(customerId).query(UUID.class)
                    .optional().orElseThrow(() -> ApiException.notFound("Không tìm thấy khách hàng."));
            actor.requireBranch(customerBranch);
            if (branch == null) branch = customerBranch;
        }
        String scope = branch == null ? "" : " and c.branch_id = '" + branch + "'";
        var customers = jdbc.sql("select c.id, c.name, c.tax_code, b.code from customers c join branches b on b.id = c.branch_id where true" + scope
                        + " order by c.name")
                .query((rs, n) -> new Customer(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4))).list();
        var dossiers = jdbc.sql("""
                        select d.id, d.code, d.title, d.status, d.kind, d.customer_id, dt.name, d.updated_at
                        from dossiers d join customers c on c.id = d.customer_id left join dossier_types dt on dt.code = d.type_code
                        where true""" + scope + " order by d.created_at")
                .query((rs, n) -> new Dossier(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getObject(6, UUID.class), rs.getString(7), rs.getTimestamp(8).toInstant())).list();
        var docs = jdbc.sql("""
                        select doc.id, doc.dossier_id, d.customer_id, doc.type_code, t.name, doc.title, doc.issued_on, doc.expires_on,
                          doc.review_status, doc.details::text, left(v.content_text, 30000)
                        from documents doc join dossiers d on d.id = doc.dossier_id join customers c on c.id = d.customer_id
                          join document_types t on t.code = doc.type_code
                          join document_versions v on v.document_id = doc.id and v.version_no = doc.current_version
                        where doc.deleted_at is null""" + scope + " order by doc.issued_on nulls last, doc.created_at")
                .query((rs, n) -> new Doc(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getString(4), rs.getString(5), rs.getString(6), rs.getObject(7, LocalDate.class), rs.getObject(8, LocalDate.class),
                        rs.getString(9), details(rs.getString(10)), rs.getString(11))).list();
        var links = jdbc.sql("""
                        select l.dossier_id, l.document_id from dossier_document_links l join dossiers d on d.id = l.dossier_id
                          join customers c on c.id = d.customer_id join documents doc on doc.id = l.document_id
                        where doc.deleted_at is null""" + scope)
                .query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).list();

        var nodes = new LinkedHashMap<String, Node>();
        var edges = new ArrayList<Edge>();
        var edgeKeys = new HashSet<String>();
        Map<UUID, Customer> customerById = new HashMap<>();
        customers.forEach(c -> customerById.put(c.id(), c));

        // People: who represents each customer (by the latest registration), who used to, and who acts under a power of attorney.
        Map<String, String> personLabel = new LinkedHashMap<>();
        Map<String, Set<UUID>> personCustomers = new HashMap<>();
        record PersonEdge(String person, String other, String kind, String label) {}
        var personEdges = new ArrayList<PersonEdge>();
        var docPersons = new ArrayList<PersonEdge>();
        Map<UUID, List<Doc>> byCustomer = new HashMap<>();
        docs.forEach(d -> byCustomer.computeIfAbsent(d.customerId(), k -> new ArrayList<>()).add(d));
        for (var entry : byCustomer.entrySet()) {
            String customer = "customer:" + entry.getKey();
            var registrations = entry.getValue().stream().filter(d -> d.typeCode().equals("DKKD"))
                    .sorted(Comparator.comparing((Doc d) -> d.issuedOn() == null ? LocalDate.MIN : d.issuedOn())).toList();
            String current = null;
            for (Doc reg : registrations) {
                String name = person(reg, "representative", PartyExtractor.legalRepresentative(reg.text()), personLabel);
                if (name == null) continue;
                docPersons.add(new PersonEdge(name, "document:" + reg.id(), "RECORDS", "ghi nhận"));
                current = name;
            }
            for (Doc reg : registrations) {
                String name = person(reg, "representative", PartyExtractor.legalRepresentative(reg.text()), personLabel);
                if (name == null) continue;
                personCustomers.computeIfAbsent(name, k -> new HashSet<>()).add(entry.getKey());
                personEdges.add(name.equals(current)
                        ? new PersonEdge(name, customer, "REPRESENTS", "Đại diện pháp luật")
                        : new PersonEdge(name, customer, "FORMER_REPRESENTATIVE", "Từng là đại diện"));
            }
            for (Doc poa : entry.getValue()) {
                if (!poa.typeCode().equals("UY_QUYEN")) continue;
                String grantor = person(poa, "grantor", PartyExtractor.grantor(poa.text()), personLabel);
                String grantee = person(poa, "grantee", PartyExtractor.grantee(poa.text()), personLabel);
                if (grantor != null) docPersons.add(new PersonEdge(grantor, "document:" + poa.id(), "SIGNS", "ký ủy quyền"));
                if (grantee != null) {
                    docPersons.add(new PersonEdge(grantee, "document:" + poa.id(), "GRANTEE", "được ủy quyền"));
                    personCustomers.computeIfAbsent(grantee, k -> new HashSet<>()).add(entry.getKey());
                    personEdges.add(new PersonEdge(grantee, customer, "ACTS_FOR", "Được ủy quyền giao dịch"));
                }
            }
            // Contracts and ID papers that name one of the customer's people.
            Set<String> people = new LinkedHashSet<>();
            personEdges.stream().filter(e -> e.other().equals(customer)).forEach(e -> people.add(e.person()));
            for (Doc d : entry.getValue()) {
                if (d.text() == null || !List.of("HOP_DONG", "PHU_LUC", "GIAY_TO_NDD", "BAO_LANH", "BIEN_BAN").contains(d.typeCode())) continue;
                for (String p : people) {
                    if (PartyExtractor.mentions(d.text(), p.substring("person:".length())))
                        docPersons.add(new PersonEdge(p, "document:" + d.id(), d.typeCode().equals("GIAY_TO_NDD") ? "IDENTIFIES" : "MENTIONS",
                                d.typeCode().equals("GIAY_TO_NDD") ? "giấy tờ tùy thân" : "có tên trong văn bản"));
                }
            }
        }

        // Contradictions found by the cross-check of each dossier, cached until the dossier changes.
        Map<UUID, List<String>> docFindings = new HashMap<>();
        Map<UUID, List<String>> dossierFindings = new HashMap<>();
        var conflictPairs = new ArrayList<Object[]>();
        int checkedCount = 0;
        for (Dossier d : dossiers) {
            if (d.status().equals("DISPOSED") || checkedCount++ >= MAX_CHECKED_DOSSIERS) continue;
            Consistency.Report report = report(d);
            for (var f : report.findings()) {
                if (f.severity() == Consistency.Severity.INFO) continue;
                dossierFindings.computeIfAbsent(d.id(), k -> new ArrayList<>()).add(f.title());
                for (UUID doc : f.documentIds()) docFindings.computeIfAbsent(doc, k -> new ArrayList<>()).add(f.title());
                var ids = f.documentIds();
                for (int i = 1; i < ids.size(); i++) conflictPairs.add(new Object[] {ids.get(i - 1), ids.get(i), f.title()});
                if (ids.size() == 1) conflictPairs.add(new Object[] {ids.get(0), d.id(), f.title()});
            }
        }

        // Which customers to draw: everything in scope, or the focused customer and those sharing a person with it.
        Set<UUID> shown = new LinkedHashSet<>();
        if (customerId == null) customers.forEach(c -> shown.add(c.id()));
        else {
            shown.add(customerId);
            personCustomers.values().stream().filter(set -> set.contains(customerId)).forEach(shown::addAll);
        }
        boolean omitDocuments = customerId == null && docs.size() > MAX_DOCUMENT_NODES;

        for (UUID id : shown) {
            Customer c = customerById.get(id);
            if (c == null) continue;
            nodes.put("customer:" + id, new Node("customer:" + id, Kind.CUSTOMER, c.name(), "MST " + c.taxCode(), id, null, null, null,
                    false, List.of(), c.branchCode(), id.equals(customerId)));
        }
        Set<UUID> shownDossiers = new HashSet<>();
        for (Dossier d : dossiers) {
            if (!shown.contains(d.customerId())) continue;
            // Around a focused customer, only the focused customer's dossiers; others show as context.
            if (customerId != null && !d.customerId().equals(customerId)) continue;
            List<String> found = dossierFindings.getOrDefault(d.id(), List.of());
            shownDossiers.add(d.id());
            nodes.put("dossier:" + d.id(), new Node("dossier:" + d.id(), Kind.DOSSIER, d.code(), d.kind().equals("LEGAL") ? "Hồ sơ pháp lý dùng chung"
                    : d.title(), d.id(), d.id(), d.status(), d.kind(), !found.isEmpty(), found, null, false));
            edge(edges, edgeKeys, "customer:" + d.customerId(), "dossier:" + d.id(), "OWNS", d.kind().equals("LEGAL") ? "pháp lý" : d.typeName(), false);
        }
        Set<UUID> shownDocs = new HashSet<>();
        Set<UUID> sharedDocs = new HashSet<>();
        links.forEach(l -> sharedDocs.add(l[1]));
        for (Doc d : docs) {
            if (!shownDossiers.contains(d.dossierId())) continue;
            List<String> found = docFindings.getOrDefault(d.id(), List.of());
            if (omitDocuments && found.isEmpty() && !sharedDocs.contains(d.id())) continue;
            shownDocs.add(d.id());
            String sub = d.typeName() + (d.expiresOn() != null ? " · hết hạn " + d.expiresOn() : "");
            nodes.put("document:" + d.id(), new Node("document:" + d.id(), Kind.DOCUMENT, d.title(), sub, d.id(), d.dossierId(), d.review(),
                    d.typeCode(), !found.isEmpty(), found, null, false));
            edge(edges, edgeKeys, "dossier:" + d.dossierId(), "document:" + d.id(), "CONTAINS", null, false);
        }
        for (UUID[] l : links) {
            if (shownDossiers.contains(l[0]) && shownDocs.contains(l[1]))
                edge(edges, edgeKeys, "dossier:" + l[0], "document:" + l[1], "LINKS", "dùng chung", false);
        }
        Set<String> shownPersons = new LinkedHashSet<>();
        for (PersonEdge e : personEdges) {
            if (!nodes.containsKey(e.other())) continue;
            shownPersons.add(e.person());
            edge(edges, edgeKeys, e.person(), e.other(), e.kind(), e.label(), false);
        }
        for (PersonEdge e : docPersons) {
            if (!nodes.containsKey(e.other())) continue;
            shownPersons.add(e.person());
            edge(edges, edgeKeys, e.person(), e.other(), e.kind(), e.label(), false);
        }
        int shared = 0;
        for (String p : shownPersons) {
            int companies = personCustomers.getOrDefault(p, Set.of()).size();
            if (companies > 1) shared++;
            nodes.put(p, new Node(p, Kind.PERSON, personLabel.get(p), companies > 1 ? "Liên quan " + companies + " khách hàng" : null, null, null,
                    null, null, false, List.of(), null, false));
        }
        int conflicts = 0;
        for (Object[] pair : conflictPairs) {
            String a = "document:" + pair[0];
            String b = nodes.containsKey("document:" + pair[1]) ? "document:" + pair[1] : "dossier:" + pair[1];
            if (!nodes.containsKey(a) || !nodes.containsKey(b)) continue;
            if (edge(edges, edgeKeys, a, b, "CONFLICT", (String) pair[2], true)) conflicts++;
        }
        var summary = new Summary((int) nodes.values().stream().filter(n -> n.kind() == Kind.CUSTOMER).count(), shownPersons.size(), shared,
                shownDossiers.size(), shownDocs.size(), conflicts);
        return new Graph(List.copyOf(nodes.values()), edges, summary, Instant.now(), omitDocuments);
    }

    private Consistency.Report report(Dossier d) {
        var cached = checked.get(d.id());
        if (cached != null && cached.getKey().equals(d.updatedAt())) return cached.getValue();
        var report = consistency.check(d.id());
        checked.put(d.id(), Map.entry(d.updatedAt(), report));
        return report;
    }

    /** The node id of the person a document names in a detail (confirmed by a person) or, failing that, in its text. */
    private static String person(Doc doc, String detail, String fromText, Map<String, String> labels) {
        String confirmed = doc.details().get(detail);
        String name = confirmed != null && !confirmed.isBlank() ? confirmed : fromText;
        String folded = PartyExtractor.foldName(name);
        if (folded == null || folded.length() < 5) return null;
        String id = "person:" + folded;
        // A name with its diacritics (as a person typed or confirmed it) beats one rebuilt from folded text.
        if (confirmed != null && !confirmed.isBlank()) labels.put(id, confirmed.strip());
        else labels.putIfAbsent(id, titleCase(folded));
        return id;
    }

    private static boolean edge(List<Edge> edges, Set<String> keys, String source, String target, String kind, String label, boolean conflict) {
        String key = source + "|" + target + "|" + kind + "|" + (conflict ? label : "");
        if (!keys.add(key)) return false;
        edges.add(new Edge(source, target, kind, label, conflict));
        return true;
    }

    private static String titleCase(String folded) {
        var out = new StringBuilder();
        for (String word : folded.split(" ")) {
            if (word.isEmpty()) continue;
            if (!out.isEmpty()) out.append(' ');
            out.append(Character.toUpperCase(word.charAt(0))).append(word.substring(1));
        }
        return out.toString();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, String> details(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            Map<String, Object> raw = JSON.readValue(json, Map.class);
            var out = new HashMap<String, String>();
            raw.forEach((k, v) -> { if (v != null) out.put(k, v.toString()); });
            return out;
        } catch (RuntimeException ex) {
            return Map.of();
        }
    }
}
