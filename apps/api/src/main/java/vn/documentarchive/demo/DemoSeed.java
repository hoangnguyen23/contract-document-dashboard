package vn.documentarchive.demo;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.documentarchive.auth.PasswordHash;

/** With the "demo" profile, fills an empty database with two branches, sample users and customers. */
@Component
@Profile("demo")
class DemoSeed implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(DemoSeed.class);
    private final JdbcClient jdbc;
    private final String password;

    DemoSeed(JdbcClient jdbc, @Value("${archive.demo-password:}") String password) {
        this.jdbc = jdbc;
        this.password = password;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (jdbc.sql("select count(*) from users").query(Long.class).single() > 0) return;
        if (password == null || password.length() < 8)
            throw new IllegalStateException("Set CG_DEMO_PASSWORD (at least 8 characters) to seed demo users.");
        UUID hanoi = branch("B01", "Chi nhánh Hà Nội", "25 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội");
        UUID saigon = branch("B02", "Chi nhánh TP. Hồ Chí Minh", "72 Lê Thánh Tôn, Quận 1, TP. Hồ Chí Minh");
        String hash = PasswordHash.encode(password);
        UUID staff = user("demo.staff", "Nguyễn Thu Hà", "STAFF", hanoi, hash);
        user("demo.supervisor", "Trần Minh Quân", "SUPERVISOR", hanoi, hash);
        UUID staff2 = user("demo.staff2", "Lê Hoàng Nam", "STAFF", saigon, hash);
        user("demo.supervisor2", "Phạm Ngọc Lan", "SUPERVISOR", saigon, hash);
        user("demo.admin", "Quản trị hệ thống", "ADMIN", null, hash);
        UUID minhAnh = customer(hanoi, "Công ty TNHH Thương mại Minh Anh", "0101234567", "Số 12 Trần Hưng Đạo, Hà Nội",
                "Nguyễn Văn An", "0912345678", "ketoan@minhanh.example", staff);
        customer(hanoi, "Công ty Cổ phần Xây dựng Hồng Hà", "0107654321", "88 Nguyễn Trãi, Thanh Xuân, Hà Nội",
                "Đỗ Thị Hồng", "0987654321", "hongha@xaydung.example", staff);
        UUID phuongNam = customer(saigon, "Công ty TNHH Logistics Phương Nam", "0312345678", "45 Nguyễn Huệ, Quận 1, TP. HCM",
                "Võ Minh Tuấn", "0901234567", "tuan.vo@phuongnam.example", staff2);
        dossier(minhAnh, hanoi, "HS-B01-DEMO-00001", "Hồ sơ mở dịch vụ thu hộ 2026", staff);
        dossier(phuongNam, saigon, "HS-B02-DEMO-00001", "Hồ sơ pháp lý doanh nghiệp", staff2);
        LOG.info("Demo data created: users demo.staff, demo.supervisor, demo.staff2, demo.supervisor2, demo.admin");
    }

    private UUID branch(String code, String name, String address) {
        return jdbc.sql("insert into branches (code, name, address) values (?, ?, ?) returning id")
                .params(code, name, address).query(UUID.class).single();
    }

    private UUID user(String username, String name, String role, UUID branch, String hash) {
        return jdbc.sql("insert into users (username, display_name, role, branch_id, password_hash) values (?, ?, ?, ?, ?) returning id")
                .params(username, name, role, branch, hash).query(UUID.class).single();
    }

    private UUID customer(UUID branch, String name, String taxCode, String address, String contact, String phone,
                          String email, UUID createdBy) {
        return jdbc.sql("""
                insert into customers (branch_id, name, tax_code, address, contact_name, contact_phone, contact_email, created_by)
                values (?, ?, ?, ?, ?, ?, ?, ?) returning id""")
                .params(branch, name, taxCode, address, contact, phone, email, createdBy).query(UUID.class).single();
    }

    private void dossier(UUID customer, UUID branch, String code, String title, UUID createdBy) {
        jdbc.sql("insert into dossiers (code, customer_id, branch_id, title, created_by) values (?, ?, ?, ?, ?)")
                .params(code, customer, branch, title, createdBy).update();
    }
}
