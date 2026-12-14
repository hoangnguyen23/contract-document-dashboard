package vn.documentarchive.common;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import org.dhatim.fastexcel.Workbook;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/** Builds one-sheet Excel files for exports: a bold, frozen header row and dates in Vietnamese time. */
public final class Spreadsheet {
    public static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");
    public static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    public record Column(String title, double width) {}

    private Spreadsheet() {}

    public static byte[] build(String sheetName, List<Column> columns, List<List<Object>> rows) {
        var out = new ByteArrayOutputStream();
        try (var workbook = new Workbook(out, "Kho luu tru ho so", "1.0")) {
            var sheet = workbook.newWorksheet(sheetName);
            for (int c = 0; c < columns.size(); c++) {
                sheet.value(0, c, columns.get(c).title());
                sheet.width(c, columns.get(c).width());
            }
            sheet.range(0, 0, 0, columns.size() - 1).style().bold().fillColor("E0E7FF").set();
            sheet.freezePane(0, 1);
            for (int r = 0; r < rows.size(); r++) {
                List<Object> row = rows.get(r);
                for (int c = 0; c < row.size(); c++) write(sheet, r + 1, c, row.get(c));
            }
            if (!rows.isEmpty()) sheet.setAutoFilter(0, 0, rows.size(), columns.size() - 1);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
        return out.toByteArray();
    }

    private static void write(org.dhatim.fastexcel.Worksheet sheet, int r, int c, Object value) {
        switch (value) {
            case null -> { }
            case Instant at -> {
                sheet.value(r, c, at.atZone(VIETNAM).toLocalDateTime());
                sheet.style(r, c).format("dd/mm/yyyy hh:mm").set();
            }
            case LocalDate date -> {
                sheet.value(r, c, date);
                sheet.style(r, c).format("dd/mm/yyyy").set();
            }
            case Number number -> sheet.value(r, c, number);
            case Boolean bool -> sheet.value(r, c, bool ? "Có" : "Không");
            default -> sheet.value(r, c, value.toString());
        }
    }

    public static ResponseEntity<byte[]> response(String fileName, byte[] body) {
        return download(fileName, XLSX, body);
    }

    public static ResponseEntity<byte[]> download(String fileName, MediaType type, byte[] body) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(fileName, StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .contentType(type)
                .body(body);
    }

    /** "2026-12-14" in Vietnamese time, for export file names. */
    public static String today() {
        return LocalDate.now(VIETNAM).toString();
    }
}
