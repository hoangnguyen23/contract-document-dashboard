package vn.documentarchive.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * A fresh installation has no users. With CG_ADMIN_PASSWORD set, the first start creates the administrator
 * "admin" so someone can sign in and add branches and users. Nothing happens once any user exists.
 */
@Component
@Order(100)
class FirstAdmin implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(FirstAdmin.class);
    private final JdbcClient jdbc;
    private final String password;

    FirstAdmin(JdbcClient jdbc, @Value("${archive.admin-password:}") String password) {
        this.jdbc = jdbc;
        this.password = password;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (password == null || password.isBlank()) return;
        if (jdbc.sql("select count(*) from users").query(Long.class).single() > 0) return;
        SessionService.validatePassword(password, "CG_ADMIN_PASSWORD");
        jdbc.sql("insert into users (username, display_name, role, password_hash) values ('admin', 'Quản trị hệ thống', 'ADMIN', ?)")
                .param(PasswordHash.encode(password)).update();
        LOG.info("Created the first administrator \"admin\". Sign in, change the password and turn on two-step sign-in.");
    }
}
