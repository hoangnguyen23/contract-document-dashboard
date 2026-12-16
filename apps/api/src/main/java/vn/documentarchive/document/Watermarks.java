package vn.documentarchive.document;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import vn.documentarchive.common.Actor;

/** Whether a kind of document is stamped with the viewer's name, and the stamp text for the current user. */
@Service
public class Watermarks {
    private final JdbcClient jdbc;
    private final boolean enabled;

    public Watermarks(JdbcClient jdbc, @Value("${archive.watermark.enabled:true}") boolean enabled) {
        this.jdbc = jdbc;
        this.enabled = enabled;
    }

    public boolean applies(String typeCode) {
        if (!enabled) return false;
        return jdbc.sql("select watermark from document_types where code = ?").param(typeCode).query(Boolean.class).optional().orElse(true);
    }

    public String line(Actor actor) {
        String branch = actor.branchId() == null ? null
                : jdbc.sql("select code from branches where id = ?").param(actor.branchId()).query(String.class).optional().orElse(null);
        return Watermarker.line(actor, branch);
    }
}
