package vn.contractgovernance.api.reporting;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import jakarta.annotation.PreDestroy;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import vn.contractgovernance.api.shared.CalendarService;

@Component
@ConditionalOnProperty(name = "cg.staff-reminders.enabled", havingValue = "true")
final class StaffReminderMailer {
    private static final Logger LOG = LoggerFactory.getLogger(StaffReminderMailer.class);
    private static final String DNS = "(?i)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";

    private final Clock clock;
    private final StaffReminderQueue queue;
    private final JavaMailSenderImpl mail;
    private final String address;
    private final String domain;
    private final String dashboard;
    private final int hour;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(Thread.ofVirtual().factory());
    private final AtomicBoolean running = new AtomicBoolean();

    StaffReminderMailer(Clock clock, StaffReminderQueue queue,
            @Value("${cg.staff-reminders.smtp-host}") String host, @Value("${cg.staff-reminders.smtp-port}") int port,
            @Value("${cg.staff-reminders.smtp-user}") String user, @Value("${cg.staff-reminders.smtp-password}") String password,
            @Value("${cg.staff-reminders.from}") String from, @Value("${cg.staff-reminders.recipient-domain}") String domain,
            @Value("${cg.staff-reminders.dashboard-origin}") String origin, @Value("${cg.staff-reminders.hour}") int hour) {
        if (!host.matches(DNS) || port < 1 || port > 65535 || user.isBlank() || password.isBlank() || !domain.matches(DNS)
                || hour < 0 || hour > 23) throw new IllegalArgumentException("Invalid staff reminder SMTP configuration");
        this.clock = clock;
        this.queue = queue;
        this.address = strictEmail(from);
        this.domain = domain.toLowerCase(Locale.ROOT);
        this.dashboard = dashboardUrl(origin);
        this.hour = hour;
        this.mail = new JavaMailSenderImpl();
        mail.setHost(host);
        mail.setPort(port);
        mail.setUsername(user);
        mail.setPassword(password);
        mail.setDefaultEncoding(StandardCharsets.UTF_8.name());
        var properties = mail.getJavaMailProperties();
        properties.setProperty("mail.smtp.auth", "true");
        properties.setProperty("mail.smtp.starttls.enable", "true");
        properties.setProperty("mail.smtp.starttls.required", "true");
        properties.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        properties.setProperty("mail.smtp.connectiontimeout", "4000");
        properties.setProperty("mail.smtp.timeout", "5000");
        properties.setProperty("mail.smtp.writetimeout", "5000");
    }

    @Scheduled(fixedDelay = 60_000)
    void schedule() {
        if (!running.compareAndSet(false, true)) return;
        worker.submit(() -> {
            try { process(); }
            catch (RuntimeException failure) { LOG.warn("Staff reminder cycle stopped: {}", failure.getClass().getSimpleName()); }
            finally { running.set(false); }
        });
    }

    private void process() {
        var checkedAt = clock.instant().atZone(CalendarService.ZONE);
        var date = checkedAt.toLocalDate();
        queue.expire(date, checkedAt.toInstant());
        if (checkedAt.getHour() < hour) return;
        queue.enqueue(date, checkedAt.toInstant(), domain);
        for (int processed = 0; processed < 10 && !Thread.currentThread().isInterrupted(); processed++) {
            var now = clock.instant();
            if (!now.atZone(CalendarService.ZONE).toLocalDate().equals(date)) return;
            var delivery = queue.claim(date, now);
            if (delivery.isEmpty()) return;
            deliver(delivery.get(), date);
        }
    }

    private void deliver(StaffReminderQueue.Delivery delivery, LocalDate date) {
        var current = clock.instant();
        var email = current.atZone(CalendarService.ZONE).toLocalDate().equals(date)
                ? queue.currentEmail(delivery, date, current, domain) : java.util.Optional.<String>empty();
        if (email.isEmpty()) { queue.finish(delivery, "SKIPPED", current); return; }

        final jakarta.mail.internet.MimeMessage message;
        try {
            var recipient = strictEmail(email.get());
            if (!recipient.substring(recipient.lastIndexOf('@') + 1).equalsIgnoreCase(domain)) {
                queue.finish(delivery, "SKIPPED", current);
                return;
            }
            message = mail.createMimeMessage();
            var body = new MimeMessageHelper(message, StandardCharsets.UTF_8.name());
            body.setFrom(address);
            body.setTo(recipient);
            body.setSubject("Việc cần theo dõi trong Contract Governance");
            body.setText("Bạn có công việc cần rà soát trong Contract Governance.\n\n"
                    + "Đăng nhập bằng tài khoản nội bộ để xem theo quyền hiện tại:\n" + dashboard + "\n");
            message.setHeader("Message-ID", "<cg-staff-reminder-" + delivery.id() + "@" + address.substring(address.lastIndexOf('@') + 1) + ">");
            message.setHeader("Auto-Submitted", "auto-generated");
        } catch (IllegalArgumentException | MessagingException invalid) {
            queue.finish(delivery, "SKIPPED", clock.instant());
            return;
        }
        try {
            mail.send(message);
        } catch (RuntimeException failure) {
            queue.finish(delivery, "UNKNOWN", clock.instant());
            LOG.warn("Staff reminder {} has an unconfirmed SMTP result", delivery.id());
            return;
        }
        queue.finish(delivery, "ACCEPTED", clock.instant());
    }

    private static String strictEmail(String value) {
        try {
            var parsed = new InternetAddress(value, true);
            parsed.validate();
            if (!value.equals(parsed.getAddress()) || parsed.getPersonal() != null || parsed.isGroup()
                    || !value.substring(value.lastIndexOf('@') + 1).matches(DNS)) throw new IllegalArgumentException("Invalid email");
            return parsed.getAddress();
        } catch (MessagingException failure) { throw new IllegalArgumentException("Invalid email"); }
    }

    private static String dashboardUrl(String origin) {
        var uri = URI.create(origin);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null
                || !uri.getRawPath().isEmpty() || uri.getRawQuery() != null || uri.getRawFragment() != null) {
            throw new IllegalArgumentException("Staff reminder dashboard requires an HTTPS origin");
        }
        return uri.resolve("/dashboard").toASCIIString();
    }

    @PreDestroy
    void shutdown() { worker.shutdownNow(); }
}
