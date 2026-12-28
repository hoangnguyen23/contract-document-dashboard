# Chạy trên Render

`render.yaml` ở thư mục gốc tạo một dịch vụ web (giao diện và API trong một container, `deploy/render/Dockerfile`) và một PostgreSQL 18, đều ở gói miễn phí. Trong Render chọn **New > Blueprint**, trỏ tới kho mã này, nhánh `deploy/render`.

Giới hạn của gói miễn phí:

- Không đủ RAM cho ClamAV: tệp tải lên được ghi "Không quét".
- Dịch vụ ngủ sau 15 phút không có ai truy cập. Lần mở kế tiếp chờ khoảng một phút, có trang "Hệ thống đang khởi động".
- Ổ đĩa bị xóa mỗi lần ngủ, nên `CG_STORAGE_MIRROR=true` giữ thêm một bản (đã mã hóa) của mọi tệp trong cơ sở dữ liệu (tối đa 1 GB).
- Cơ sở dữ liệu miễn phí hết hạn sau 30 ngày.

Render hỏi `CG_DEMO_PASSWORD` (mật khẩu các tài khoản demo) khi tạo Blueprint; xem lại ở trang Environment của dịch vụ. Nạp dữ liệu mẫu từ máy có JDK 25 và Node.js 24:

```powershell
cd apps/web
$env:CG_API_ORIGIN = 'https://<tên dịch vụ>.onrender.com'; $env:CG_DEMO_PASSWORD = '<mật khẩu>'; $env:JAVA_HOME = 'C:\Program Files\Java\jdk-25'
node scripts/demo-data/seed.mjs ..\..\var\demo-files-render
```

Nạp xong thì bấm **Manual Deploy > Restart service** một lần: `CG_DEMO_END_RETENTION=true` sẽ lùi ngày lưu trữ của hồ sơ đầu tiên 11 năm để trình diễn tiêu hủy.

Muốn làm lại từ đầu: đặt biến `DATABASE_SCHEMA` thành một tên mới (ví dụ `demo2`), deploy lại rồi nạp dữ liệu mẫu. Dữ liệu cũ vẫn nằm trong schema cũ.

AI gợi ý thông tin gọi Gemini API của Google: đặt `CG_AI_ENABLED=true` và `CG_AI_KEY` (khóa tạo ở <https://aistudio.google.com/api-keys>) trong trang Environment. Chữ của tài liệu được gửi tới Google, nên chỉ tải lên giấy tờ mẫu. Không có khóa thì hệ thống dùng quy tắc đọc chữ.

Muốn quét virus thật: thêm dịch vụ riêng `clamav/clamav:1.5.4` (2 GB RAM), rồi đặt `CG_SCANNER_ENABLED=true`, `CG_SCANNER_HOST`.
