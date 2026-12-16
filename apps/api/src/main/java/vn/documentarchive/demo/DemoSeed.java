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

/** With the "demo" profile, fills an empty database with two branches and the demo users. The sample customers, dossiers
 * and documents come from apps/web/scripts/demo-data/seed.mjs, through the API (see scripts/reset-demo-data.ps1). */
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
        UUID hanoi = branch("B01", "Chi nhánh Hà Nội", "25 Lý Thường Kiệt, phường Cửa Nam, Hà Nội");
        UUID saigon = branch("B02", "Chi nhánh TP. Hồ Chí Minh", "72 Lê Thánh Tôn, phường Sài Gòn, TP. Hồ Chí Minh");
        String hash = PasswordHash.encode(password);
        user("demo.staff", "Nguyễn Thu Hà", "STAFF", hanoi, hash);
        user("demo.supervisor", "Trần Minh Quân", "SUPERVISOR", hanoi, hash);
        user("demo.staff2", "Lê Hoàng Nam", "STAFF", saigon, hash);
        user("demo.supervisor2", "Phạm Ngọc Lan", "SUPERVISOR", saigon, hash);
        user("demo.admin", "Quản trị hệ thống", "ADMIN", null, hash);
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
}
