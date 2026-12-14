package vn.documentarchive;

import java.util.TimeZone;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class DocumentArchiveApplication {
    public static void main(String[] args) {
        useUtc();
        SpringApplication.run(DocumentArchiveApplication.class, args);
    }

    /**
     * The JDBC driver sends the JVM time zone to PostgreSQL, and PostgreSQL 18 rejects legacy names such as
     * "Asia/Saigon" that Windows machines in Vietnam report. Timestamps are stored as instants anyway, and
     * Vietnamese local dates are computed explicitly where needed.
     */
    public static void useUtc() {
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    }
}
