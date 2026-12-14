package vn.documentarchive.document;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.documentarchive.common.Actor;
import vn.documentarchive.common.ApiException;

/**
 * Each user's own named search filters. The query is the search page's URL query string; running it still goes
 * through the normal search, so a saved search never shows more than the user may see today.
 */
@RestController
@RequestMapping("/api/v1/saved-searches")
public class SavedSearchController {
    public record SavedSearch(UUID id, String name, String query, Instant createdAt) {}
    record SaveRequest(String name, String query) {}

    static final int MAX_PER_USER = 20;
    private final JdbcClient jdbc;

    SavedSearchController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping
    List<SavedSearch> list(Actor actor) {
        return jdbc.sql("select id, name, query, created_at from saved_searches where user_id = ? order by name")
                .param(actor.id())
                .query((rs, n) -> new SavedSearch(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()))
                .list();
    }

    /** Saves under a name; saving again under the same name replaces the filters. */
    @PostMapping
    SavedSearch save(Actor actor, @RequestBody SaveRequest body) {
        String name = body.name() == null ? "" : body.name().strip().replaceAll("\\s+", " ");
        String query = body.query() == null ? "" : body.query().strip().replaceFirst("^\\?", "");
        if (name.isEmpty() || name.length() > 80) throw ApiException.badRequest("name", "Tên bộ lọc từ 1 đến 80 ký tự.");
        if (query.isEmpty() || query.length() > 1000) throw ApiException.badRequest("query", "Bộ lọc không hợp lệ.");
        int count = jdbc.sql("select count(*) from saved_searches where user_id = ? and name <> ?").params(actor.id(), name)
                .query(Integer.class).single();
        if (count >= MAX_PER_USER) throw ApiException.badRequest("name", "Mỗi người lưu tối đa " + MAX_PER_USER + " bộ lọc. Hãy xóa bớt bộ lọc cũ.");
        return jdbc.sql("""
                insert into saved_searches (user_id, name, query) values (?, ?, ?)
                on conflict (user_id, name) do update set query = excluded.query, created_at = now()
                returning id, name, query, created_at""")
                .params(actor.id(), name, query)
                .query((rs, n) -> new SavedSearch(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()))
                .single();
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> delete(Actor actor, @PathVariable UUID id) {
        int removed = jdbc.sql("delete from saved_searches where id = ? and user_id = ?").params(id, actor.id()).update();
        if (removed == 0) throw ApiException.notFound("Không tìm thấy bộ lọc.");
        return ResponseEntity.noContent().build();
    }
}
