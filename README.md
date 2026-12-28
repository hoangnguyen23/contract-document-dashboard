# Kho lưu trữ hồ sơ

Hệ thống lưu trữ và tra cứu hồ sơ khách hàng doanh nghiệp cho ngân hàng. Nhân viên tạo khách hàng, lập hồ sơ, tải lên và phân loại tài liệu. Kiểm soát viên xác nhận hồ sơ đã đủ và chuyển vào lưu trữ. Mọi người tra cứu nhanh theo khách hàng, loại tài liệu, ngày tháng, thẻ hoặc nội dung chữ trong tài liệu. Mọi thao tác xem, tải, sửa, xóa đều được ghi nhật ký.

Điểm nổi bật: danh mục giấy tờ theo loại hồ sơ, kiểm soát viên rà soát từng tài liệu, đối chiếu chéo nội dung giấy tờ, giấy tờ pháp lý dùng chung, đóng dấu tên người xem, cảnh báo truy cập bất thường, mượn quyền xem liên chi nhánh, niêm phong số khi lưu trữ, quản lý hồ sơ giấy và thời hạn lưu trữ, tiêu hủy hai người duyệt, trích thông tin giấy tờ bằng AI (Gemini API) (mục 5b của đặc tả); việc của tôi, tìm nhanh Ctrl K, cập nhật tức thời và “ai đang xem”, ghi chú trên trang tài liệu, cỗ máy thời gian của hồ sơ, sơ đồ quan hệ, dòng thời gian 360° khách hàng, bảng luồng hồ sơ, phân tích luồng và lịch hết hạn, sơ đồ kho giấy, xem chuỗi chống sửa nhật ký, tách xấp giấy tờ scan chung (mục 5c).

Nghiệp vụ chi tiết: [docs/nghiep-vu.md](docs/nghiep-vu.md).
Hiệu năng với 50.000 tài liệu: [docs/hieu-nang.md](docs/hieu-nang.md).

## Công nghệ

- **Backend** `apps/api`: Java 25, Spring Boot 4.1 (Web MVC, JDBC, Flyway), PostgreSQL 18 (`pg_trgm`, `unaccent` cho tìm kiếm không dấu, chịu lỗi gõ), PDFBox để đọc chữ trong PDF, Tesseract (Tess4J) để đọc chữ tiếng Việt trên ảnh và bản scan, ClamAV để quét virus, fastexcel để xuất Excel, Bouncy Castle để kiểm tra chữ ký số trong PDF. Nhật ký thao tác được nối chuỗi băm SHA-256 để phát hiện sửa, xóa. Tệp lưu trữ được mã hóa AES-256-GCM.
- **Frontend** `apps/web`: React 19, Vite 8, TypeScript, Tailwind CSS, TanStack Query, pdf.js để xem PDF và tô sáng từ khóa.
- **Hạ tầng** `compose.yml`: PostgreSQL và ClamAV chạy bằng Docker; cả ứng dụng cũng chạy được bằng Docker (profile `app`).

## Chạy demo trên Windows

Cần Docker Desktop đang chạy, JDK 25 và Node.js 24.

```powershell
.\scripts\start-demo.ps1 -JavaHome 'C:\Program Files\Java\jdk-25'
```

Script tự tạo mật khẩu và khóa mã hóa tệp `CG_STORAGE_KEY` trong `.env` (không đưa lên Git), tải mô hình OCR tiếng Việt (7,4 MB, kiểm tra SHA-256) vào `var/tessdata`, bật PostgreSQL và ClamAV, build và chạy API ở `http://127.0.0.1:8081`, rồi chạy giao diện ở `http://127.0.0.1:5173`. Đăng nhập bằng một trong các tài khoản demo, mật khẩu là giá trị `CG_DEMO_PASSWORD` trong `.env`:

| Tài khoản | Vai trò | Chi nhánh |
|---|---|---|
| `demo.staff` | Nhân viên | B01 Hà Nội |
| `demo.supervisor` | Kiểm soát viên | B01 Hà Nội |
| `demo.staff2` | Nhân viên | B02 TP. HCM |
| `demo.supervisor2` | Kiểm soát viên | B02 TP. HCM |
| `demo.admin` | Quản trị | Toàn hệ thống |

Lần đầu chạy, hệ thống chỉ có chi nhánh và tài khoản. Nạp bộ dữ liệu mẫu (8 khách hàng, 12 hồ sơ, mỗi hồ sơ một tình huống để trình diễn; danh sách ở [docs/du-lieu-demo.md](docs/du-lieu-demo.md)), hoặc đưa demo về đúng bộ dữ liệu này sau khi đã thử nghiệm (dữ liệu cũ được sao lưu trước):

```powershell
.\scripts\reset-demo-data.ps1 -JavaHome 'C:\Program Files\Java\jdk-25'
```

Script hỏi xác nhận (gõ `co`), thêm `-Force` để bỏ qua câu hỏi; mất khoảng 3–4 phút. Với `start-demo.ps1`: thêm `-NoScanner` nếu không muốn chờ ClamAV tải chữ ký virus lần đầu, `-SkipBuild` để dùng lại bản build cũ, `-ApiOnly` để chỉ build và chạy lại API. `Ctrl+C` dừng giao diện. Dừng API và container (dữ liệu được giữ):

```powershell
.\scripts\stop-demo.ps1 -StopServices
```

## Trợ lý AI (tùy chọn)

Chức năng gợi ý thông tin giấy tờ bằng AI (mục 5b.11 của đặc tả) gọi [Gemini API](https://ai.google.dev/gemini-api/docs) của Google qua mạng, mô hình `gemini-3.5-flash-lite`. **Chữ của tài liệu được gửi tới Google.** Với gói miễn phí, Google được dùng nội dung đó để cải thiện sản phẩm, nên chỉ dùng giấy tờ mẫu; giấy tờ thật cần gói trả phí và sự đồng ý của ngân hàng.

1. Tạo khóa ở <https://aistudio.google.com/api-keys>.
2. Ghi vào `.env` dòng `CG_AI_KEY=<khóa>`. Tệp này không được đưa lên Git; không gửi khóa qua chat hay email.
3. Chạy lại `start-demo.ps1` (hoặc thêm `-ApiOnly -SkipBuild` để chỉ khởi động lại API).

Không có khóa, mất mạng hoặc hết lượt gọi thì mọi chức năng khác vẫn chạy: màn hình ghi lý do và hệ thống tự dùng quy tắc đọc chữ. Đổi mô hình bằng `CG_AI_MODEL`, tắt hẳn bằng `CG_AI_ENABLED=false`. Giới hạn số lượt gọi của khóa xem ở <https://aistudio.google.com/rate-limit>.

## Chạy cả ứng dụng bằng Docker

Không cần cài Java hay Node.js. Đặt trong `.env` ít nhất `CG_DATABASE_PASSWORD`, `CG_STORAGE_KEY` (32 byte ngẫu nhiên dạng Base64; `start-demo.ps1` tạo sẵn) và `CG_ADMIN_PASSWORD` (mật khẩu cho tài khoản `admin` đầu tiên), rồi:

```powershell
docker compose --profile app up -d --build
```

Mở `http://127.0.0.1:8080` (đổi bằng `CG_WEB_PORT`) và đăng nhập `admin`. Đổi mật khẩu, bật xác thực 2 lớp, rồi tạo chi nhánh và người dùng. Muốn có dữ liệu demo thay vì tài khoản `admin`: đặt `CG_DOCKER_PROFILE=demo`, `CG_DEMO_PASSWORD` và để trống `CG_ADMIN_PASSWORD`. Ảnh API đã có Tesseract và mô hình tiếng Việt; tệp lưu trong volume `archive_files`.

## Sao lưu và khôi phục

```powershell
.\scripts\backup.ps1              # demo trên máy này
.\scripts\backup.ps1 -Docker -Keep 14   # bản chạy bằng Docker, giữ 14 bản mới nhất
.\scripts\restore.ps1 -From var\backups\20261214-093000 [-Docker]
```

Mỗi bản sao lưu là một thư mục gồm `database.dump` (pg_dump), `archive-files` (tệp đã mã hóa) và `manifest.json`. **Khóa `CG_STORAGE_KEY` không nằm trong bản sao lưu** (trừ khi thêm `-IncludeKey`): hãy cất khóa ở nơi riêng, vì thiếu khóa thì không mở được tệp. Khôi phục kiểm tra checksum và khóa trước, hỏi xác nhận, rồi mới thay dữ liệu; bản demo giữ lại thư mục tệp cũ bên cạnh.

## Kiểm thử

Danh sách kịch bản đã kiểm và kết quả: [docs/kiem-thu.md](docs/kiem-thu.md).

Tự động (cũng chạy trên GitHub Actions ở mỗi lần push):

```powershell
cd apps/api; .\mvnw verify          # 124 kiểm thử API, PostgreSQL thật qua Testcontainers (cần Docker; dừng API demo trước vì Windows khóa tệp jar)
cd apps/web; npm test              # 47 kiểm thử đơn vị giao diện
cd apps/web; npm run test:e2e      # 31 kịch bản trên trình duyệt, cần demo đang chạy và CG_DEMO_PASSWORD; tạo thêm dữ liệu kiểm thử, chạy lại reset-demo-data.ps1 sau đó
```

Kiểm thử nhanh qua API khi demo đang chạy (tạo khách hàng, hồ sơ, tải tài liệu, tra cứu, phân quyền, nhật ký):

```powershell
$env:CG_DEMO_PASSWORD = '<mật khẩu demo>'; node apps/web/scripts/smoke-test.mjs
```
