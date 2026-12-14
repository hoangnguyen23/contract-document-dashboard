package vn.documentarchive.common;

import java.util.UUID;

/** The signed-in user making the current request. */
public record Actor(UUID id, String username, String displayName, Role role, UUID branchId, String ipAddress) {
    public boolean isAdmin() { return role == Role.ADMIN; }

    public boolean isSupervisorOrAdmin() { return role == Role.SUPERVISOR || role == Role.ADMIN; }

    /** Staff and supervisors only work inside their own branch. */
    public boolean canAccessBranch(UUID branch) { return isAdmin() || branchId.equals(branch); }

    public void requireBranch(UUID branch) {
        if (!canAccessBranch(branch)) throw ApiException.notFound("Không tìm thấy dữ liệu trong phạm vi chi nhánh của bạn.");
    }

    public void requireAdmin() {
        if (!isAdmin()) throw ApiException.forbidden("Chỉ quản trị viên được thực hiện thao tác này.");
    }

    public void requireSupervisor() {
        if (!isSupervisorOrAdmin()) throw ApiException.forbidden("Chỉ kiểm soát viên hoặc quản trị viên được thực hiện thao tác này.");
    }

    /** Branch filter for list queries: null means every branch. */
    public UUID scopeBranch(UUID requested) {
        if (isAdmin()) return requested;
        return branchId;
    }
}
