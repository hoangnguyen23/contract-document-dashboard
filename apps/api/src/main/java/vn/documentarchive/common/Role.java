package vn.documentarchive.common;

public enum Role {
    /** Creates customers, dossiers and documents in their own branch. */
    STAFF,
    /** Staff rights plus confirming and archiving dossiers and reading the branch audit log. */
    SUPERVISOR,
    /** Manages users, branches and document types and sees every branch. */
    ADMIN
}
