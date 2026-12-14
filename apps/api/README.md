# Document Archive API

Spring Boot 4.1 · Java 25 · PostgreSQL · Flyway. Nghiệp vụ và danh sách API: [docs/nghiep-vu.md](../../docs/nghiep-vu.md).

```
vn.documentarchive
├── auth       đăng nhập, phiên trong DB, CSRF, đổi mật khẩu
├── admin      người dùng, chi nhánh, loại tài liệu
├── customer   khách hàng
├── dossier    hồ sơ và trạng thái
├── document   tài liệu, phiên bản, lưu tệp, quét ClamAV, đọc chữ PDF, tra cứu
├── report     tổng quan và nhật ký
├── demo       dữ liệu mẫu khi bật profile "demo"
└── common     lỗi, phân trang, phân quyền theo chi nhánh, ghi nhật ký
```

Cấu hình qua biến môi trường (xem `src/main/resources/application.yml`): `CG_DATABASE_URL`, `CG_DATABASE_USER`, `CG_DATABASE_PASSWORD`, `CG_STORAGE_ROOT`, `CG_SCANNER_ENABLED`, `CG_SCANNER_HOST`, `CG_SCANNER_PORT`, `CG_DEMO_PASSWORD`, `SPRING_PROFILES_ACTIVE=demo`.

```powershell
.\mvnw.cmd -B -DskipTests package
java -jar target\document-archive-api-0.2.0-SNAPSHOT.jar
```
