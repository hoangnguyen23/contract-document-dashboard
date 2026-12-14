# Kho lưu trữ hồ sơ

Hệ thống lưu trữ và tra cứu hồ sơ khách hàng doanh nghiệp cho ngân hàng. Nhân viên tạo khách hàng, lập hồ sơ, tải lên và phân loại tài liệu. Kiểm soát viên xác nhận hồ sơ đã đủ và chuyển vào lưu trữ. Mọi người tra cứu nhanh theo khách hàng, loại tài liệu, ngày tháng, thẻ hoặc nội dung chữ trong tài liệu. Mọi thao tác xem, tải, sửa, xóa đều được ghi nhật ký.

Nghiệp vụ chi tiết: [docs/nghiep-vu.md](docs/nghiep-vu.md).

## Công nghệ

- **Backend** `apps/api`: Java 25, Spring Boot 4.1 (Web MVC, JDBC, Flyway), PostgreSQL 18, PDFBox để đọc chữ trong PDF, ClamAV để quét virus.
- **Frontend** `apps/web`: React 19, Vite 8, TypeScript, Tailwind CSS, TanStack Query, tesseract.js để nhận dạng chữ tiếng Việt trên ảnh và bản scan ngay trong trình duyệt.
- **Hạ tầng** `compose.yml`: PostgreSQL và ClamAV chạy bằng Docker.

## Chạy demo trên Windows

Cần Docker Desktop đang chạy, JDK 25 và Node.js 24.

```powershell
.\scripts\start-demo.ps1 -JavaHome 'C:\Program Files\Java\jdk-25'
```

Script tự tạo mật khẩu trong `.env` (không đưa lên Git), bật PostgreSQL và ClamAV, build và chạy API ở `http://127.0.0.1:8081`, rồi chạy giao diện ở `http://127.0.0.1:5173`. Đăng nhập bằng một trong các tài khoản demo, mật khẩu là giá trị `CG_DEMO_PASSWORD` trong `.env`:

| Tài khoản | Vai trò | Chi nhánh |
|---|---|---|
| `demo.staff` | Nhân viên | B01 Hà Nội |
| `demo.supervisor` | Kiểm soát viên | B01 Hà Nội |
| `demo.staff2` | Nhân viên | B02 TP. HCM |
| `demo.supervisor2` | Kiểm soát viên | B02 TP. HCM |
| `demo.admin` | Quản trị | Toàn hệ thống |

Thêm `-NoScanner` nếu không muốn chờ ClamAV tải chữ ký virus lần đầu, `-SkipBuild` để dùng lại bản build cũ. `Ctrl+C` dừng giao diện. Dừng API và container (dữ liệu được giữ):

```powershell
.\scripts\stop-demo.ps1 -StopServices
```

## Kiểm thử

Khi API đang chạy với dữ liệu demo, chạy kiểm thử end-to-end qua API (tạo khách hàng, hồ sơ, tải tài liệu, tra cứu, phân quyền, nhật ký):

```powershell
$env:CG_DEMO_PASSWORD = '<mật khẩu demo>'; node apps/web/scripts/smoke-test.mjs
```
