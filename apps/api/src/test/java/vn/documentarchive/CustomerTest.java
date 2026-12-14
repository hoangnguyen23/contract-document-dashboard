package vn.documentarchive;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class CustomerTest extends ApiTest {

    @Test
    void taxCodeMustBeValidAndUnique() {
        var staff = as("t.staff");
        staff.post("/api/v1/customers", Map.of("name", "Sai MST", "taxCode", "12345")).expect(400);
        String taxCode = randomTaxCode();
        staff.post("/api/v1/customers", Map.of("name", "Công ty Một", "taxCode", taxCode)).expect(200);
        // Unique across the whole system, so the other branch cannot register the same company again.
        assertThat(as("t.staff.b").post("/api/v1/customers", Map.of("name", "Trùng", "taxCode", taxCode)).expect(409).code())
                .isEqualTo("DUPLICATE");
        staff.post("/api/v1/customers", Map.of("name", "Đơn vị phụ thuộc", "taxCode", taxCode + "-001")).expect(200);
    }

    @Test
    void staffCustomersBelongToTheirBranchAndAreHiddenFromOthers() {
        var staff = as("t.staff");
        var created = staff.post("/api/v1/customers", Map.of("name", "Công ty Chi nhánh A", "taxCode", randomTaxCode(),
                "branchId", branchB.toString())).expect(200).json();
        assertThat(created.path("branchCode").asString()).isEqualTo("TA");
        String id = created.path("id").asString();
        as("t.staff.b").get("/api/v1/customers/" + id).expect(404);
        as("t.admin").get("/api/v1/customers/" + id).expect(200);
    }

    @Test
    void onlyAdminsMoveCustomersAndTheirDossiersFollow() {
        var staff = as("t.staff");
        String customer = staff.post("/api/v1/customers", Map.of("name", "Công ty Chuyển", "taxCode", randomTaxCode()))
                .expect(200).text("id");
        String dossier = staff.post("/api/v1/dossiers", Map.of("customerId", customer, "title", "Hồ sơ chuyển", "note", ""))
                .expect(200).text("id");
        var body = Map.of("name", "Công ty Chuyển", "taxCode", staff.get("/api/v1/customers/" + customer).text("taxCode"),
                "branchId", branchB.toString());
        assertThat(staff.put("/api/v1/customers/" + customer, body).expect(200).json().path("branchCode").asString()).isEqualTo("TA");
        assertThat(as("t.admin").put("/api/v1/customers/" + customer, body).expect(200).json().path("branchCode").asString()).isEqualTo("TB");
        as("t.staff.b").get("/api/v1/dossiers/" + dossier).expect(200);
        staff.get("/api/v1/dossiers/" + dossier).expect(404);
    }
}
