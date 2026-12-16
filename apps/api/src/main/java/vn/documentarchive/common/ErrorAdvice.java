package vn.documentarchive.common;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Turns every failure into the RFC 9457 shape the web client already understands. */
@RestControllerAdvice
public class ErrorAdvice {
    private static final Logger LOG = LoggerFactory.getLogger(ErrorAdvice.class);

    public static ResponseEntity<Map<String, Object>> problem(ApiException ex, HttpServletRequest request) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("type", "urn:document-archive:problem:" + ex.code().toLowerCase());
        body.put("title", ex.code());
        body.put("status", ex.status().value());
        body.put("detail", ex.getMessage());
        body.put("instance", request.getRequestURI());
        body.put("code", ex.code());
        body.put("traceId", UUID.randomUUID().toString());
        body.put("violations", ex.field() == null ? List.of()
                : List.of(Map.of("path", "/" + ex.field(), "code", "INVALID", "message", ex.getMessage())));
        return ResponseEntity.status(ex.status()).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(body);
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Map<String, Object>> api(ApiException ex, HttpServletRequest request) {
        return problem(ex, request);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Map<String, Object>> badJson(HttpServletRequest request) {
        return problem(ApiException.badRequest(null, "Dữ liệu gửi lên không đọc được."), request);
    }

    @ExceptionHandler({MissingServletRequestParameterException.class, MissingServletRequestPartException.class,
            MethodArgumentTypeMismatchException.class})
    ResponseEntity<Map<String, Object>> badParameter(Exception ex, HttpServletRequest request) {
        return problem(ApiException.badRequest(null, "Thiếu hoặc sai tham số: " + ex.getMessage()), request);
    }

    /** A query parameter of a filter (bound into a record) that has the wrong shape, e.g. ?customerId=abc. */
    @ExceptionHandler(BindException.class)
    ResponseEntity<Map<String, Object>> badFilter(BindException ex, HttpServletRequest request) {
        var error = ex.getFieldError();
        String field = error == null ? null : error.getField();
        return problem(ApiException.badRequest(field, field == null ? "Tham số không hợp lệ."
                : "Giá trị của tham số " + field + " không hợp lệ."), request);
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    ResponseEntity<Map<String, Object>> badContentType(HttpServletRequest request) {
        return problem(new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA_TYPE",
                "Kiểu dữ liệu gửi lên không đúng.", null), request);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<Map<String, Object>> badMethod(HttpServletRequest request) {
        return problem(new ApiException(HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED",
                "Thao tác này không được hỗ trợ.", null), request);
    }

    /** A reference to something that does not exist (a foreign key), e.g. a branch id that was never created. */
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<Map<String, Object>> integrity(DataIntegrityViolationException ex, HttpServletRequest request) {
        if (ex instanceof DuplicateKeyException) return duplicate(request);
        LOG.info("Rejected write {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMostSpecificCause().getMessage());
        return problem(ApiException.badRequest(null, "Dữ liệu tham chiếu không tồn tại hoặc không hợp lệ."), request);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ResponseEntity<Map<String, Object>> tooLarge(HttpServletRequest request) {
        return problem(new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE",
                "Tệp vượt giới hạn 10 MiB.", "file"), request);
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<Map<String, Object>> duplicate(HttpServletRequest request) {
        return problem(ApiException.conflict("DUPLICATE", "Giá trị này đã tồn tại trong hệ thống."), request);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    ResponseEntity<Map<String, Object>> missing(HttpServletRequest request) {
        return problem(ApiException.notFound("Không tìm thấy tài nguyên."), request);
    }

    public static ApiException databaseUnavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE",
                "Máy chủ tạm thời không kết nối được cơ sở dữ liệu. Hãy thử lại sau ít phút.", null);
    }

    /** The database is down or unreachable (including a connection that could not be obtained in time). */
    @ExceptionHandler(DataAccessResourceFailureException.class)
    ResponseEntity<Map<String, Object>> databaseDown(DataAccessResourceFailureException ex, HttpServletRequest request) {
        LOG.warn("Database unavailable for {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMostSpecificCause().toString());
        return problem(databaseUnavailable(), request);
    }

    /** A browser tab that closed its live event stream: nothing to answer, nobody to answer to. */
    @ExceptionHandler(org.springframework.web.context.request.async.AsyncRequestNotUsableException.class)
    void clientGone() {
        // Ignored on purpose.
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Map<String, Object>> unexpected(Exception ex, HttpServletRequest request) {
        LOG.error("Request {} {} failed", request.getMethod(), request.getRequestURI(), ex);
        return problem(new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "SERVER_ERROR",
                "Không thể hoàn tất thao tác lúc này.", null), request);
    }
}
