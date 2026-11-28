# Contract Document Dashboard

Hệ thống quản trị hồ sơ và hợp đồng thu hộ doanh nghiệp, gồm Backend Java và Frontend React. Nhánh `feature/digital-contract-workflows` bổ sung cổng ký tay, OCR tiếng Việt, đối chiếu PDF và nét ký, trợ lý tra cứu cục bộ và cảnh báo công việc.

## Chạy demo từ bản clone trên Windows

Chuẩn bị Git, PowerShell 7.2 trở lên (`pwsh`), Node.js 24, Docker Desktop đã bật engine với Docker Compose từ 2.24.4 và **Oracle JDK 25.0.4.1** theo yêu cầu của launcher. Tham số `-JavaHome` nhận đường dẫn thư mục chứa `bin/java.exe`. Có thể bỏ tham số nếu máy đã dùng đúng bản JDK qua `JAVA_HOME` hoặc `PATH`. [Tải Oracle JDK 25.0.4.1 từ kho chính thức](https://www.oracle.com/java/technologies/javase/jdk25-archive-downloads.html)

```powershell
git clone --branch feature/digital-contract-workflows https://github.com/hoangnguyen23/contract-document-dashboard.git
cd contract-document-dashboard
pwsh -File .\scripts\start-demo.ps1 -JavaHome 'C:\path\to\jdk-25.0.4.1' -LocalAi
```

Lệnh cài phụ thuộc Frontend theo lockfile, tải mô hình cục bộ khi có `-LocalAi`, tạo cấu hình HTTPS riêng, build Backend, khởi động PostgreSQL và ClamAV, rồi chạy Frontend. SmartCA và SMTP mặc định tắt trong cấu hình demo. Lần đầu cần mạng để tải Maven, npm, Docker image và tài nguyên AI. Có thể bỏ `-LocalAi` để chạy nhanh hơn với các nhóm tra cứu định sẵn. [Cấu hình AI](apps/web/README.md#trợ-lý-cục-bộ-cho-mục-việc-cần-theo-dõi)

1. Mở **URL demo** được in, mặc định `https://127.0.0.1:5173`. Trên máy demo, nhập **tệp CA công khai** mà script in ra vào kho chứng chỉ tin cậy của người dùng. Trình duyệt cần tin cậy chứng chỉ để mở cổng và ký qua HTTPS.
2. Đăng nhập bằng tài khoản `demo.maker`, `demo.checker` hoặc `demo.admin`. Mật khẩu `CG_DEMO_PASSWORD` được Backend tạo riêng trong `.env` nếu chưa có. Nhập mật khẩu bằng tay. Profile demo chỉ tạo tài khoản, chi nhánh, khách hàng và quan hệ mẫu trên cơ sở dữ liệu chưa có tài khoản. Hợp đồng, hồ sơ ký và kết quả duyệt cần được tạo theo luồng nghiệp vụ. [Chi tiết cấu hình Backend](apps/api/README.md)
3. Muốn mở bằng Android cùng Wi-Fi, chạy lệnh trên với thêm `-LanAddress '<IPv4 của máy tính>'`. Chuyển riêng tệp CA công khai sang Android, cài vào mục **Chứng chỉ CA**, rồi mở link lời mời trong Chrome. Trên Windows chỉ cần thông cổng web tới mạng demo. Backend vẫn lắng nghe loopback. [Quy trình cổng ký](docs/plan/contract-change-proposals/external-contract-signing.md)

Khi chạy lại, có thể truyền `-DemoEnvironmentFile '<đường dẫn demo.env đã in>'` để dùng lại chứng chỉ và cấu hình hiện có. Giữ nguyên địa chỉ và các cổng khi dùng lại. Nếu cổng bị chiếm, có thể đổi `-WebPort`, `-ApiPort`, `-DatabasePort` hoặc `-ScannerPort`. `Ctrl+C` dừng Frontend. Dùng lệnh sau để dừng API và các container do launcher quản lý, đồng thời giữ dữ liệu.

```powershell
.\scripts\stop-backend.ps1 -StopServices
```

Git chứa mã nguồn và cấu hình mẫu. Mỗi máy tự tạo cơ sở dữ liệu, mật khẩu demo, chứng chỉ và tài nguyên AI. Launcher dùng dữ liệu mô phỏng qua profile `demo`.

## Tài liệu và cấu trúc

- [Chỉ mục tài liệu và đặc tả A/B](docs/INDEX.md)
- [Kế hoạch số hóa hợp đồng](docs/plan/digital-contract-workflows.md)
- [Cấu hình PostgreSQL, ClamAV và Backend](apps/api/README.md)
- [OpenAPI mở rộng cho cổng ký](contracts/signing-portal-openapi-v1.yaml)
