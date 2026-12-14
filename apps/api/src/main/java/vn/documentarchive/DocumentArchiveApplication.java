package vn.documentarchive;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class DocumentArchiveApplication {
    public static void main(String[] args) {
        SpringApplication.run(DocumentArchiveApplication.class, args);
    }
}
