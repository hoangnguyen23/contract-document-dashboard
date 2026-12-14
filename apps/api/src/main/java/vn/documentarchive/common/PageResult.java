package vn.documentarchive.common;

import java.util.List;

public record PageResult<T>(List<T> items, long total, int page, int size) {
    public static int size(Integer requested) {
        if (requested == null) return 20;
        return Math.max(1, Math.min(requested, 100));
    }

    public static int page(Integer requested) {
        return requested == null ? 0 : Math.max(0, requested);
    }
}
