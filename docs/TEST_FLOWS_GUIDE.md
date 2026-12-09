# Hướng dẫn Test các Luồng chính — Contract Document Dashboard

Tài liệu này hướng dẫn từng bước cách chuẩn bị môi trường, chạy test tự động và kiểm thử thủ công các luồng nghiệp vụ chính trên hệ thống.

---

## 1. Chuẩn bị môi trường

### Bước 1: Khởi động Database & ClamAV
Tại thư mục gốc của project, chạy:
```powershell
docker compose up -d
```
Kiểm tra container đang chạy:
```powershell
docker compose ps
```
- **PostgreSQL 18.6** chạy ở `127.0.0.1:5432` (DB: `contract_governance`).
- **ClamAV** chạy ở `127.0.0.1:3310`.

### Bước 2: Khởi động Backend API
```powershell
.\scripts\start-backend.ps1
```
Backend Spring Boot mặc định lắng nghe tại `http://127.0.0.1:8081` và tự động chạy Flyway migrations (`V001` → `V016`).

### Bước 3: Khởi động Frontend
```powershell
cd apps/web
npm run dev
```

*(Hoặc có thể dùng `.\scripts\start-demo.ps1` ở thư mục gốc để khởi động nhanh cả demo stack).*

---

## 2. Chạy Test Tự động

### 2.1. E2E Workflow Test (API Integration)
File test: `apps/web/scripts/e2e-workflow.test.mjs`
```powershell
cd apps/web
npm run test:e2e
```
Tuỳ chọn biến môi trường nếu cần:
- `API_BASE_URL` (mặc định: `http://127.0.0.1:8081`)
- `CG_DEMO_PASSWORD` (mật khẩu tài khoản demo)

### 2.2. Kiểm tra Build & Lint Frontend
```powershell
cd apps/web
npm run build   # Kiểm tra TypeScript (tsc -b) + Vite build
npm run lint    # Kiểm tra oxlint
```

---

## 3. Các Luồng Test Thủ công Chính (UI/UX & Nghiệp vụ)

Hệ thống gồm **8 role**: `BANK_ADMIN`, `MAKER`, `CHECKER`, `MANAGER`, `POLICY_AUTHOR`, `POLICY_REVIEWER`, `DATA_OFFICER`, `AUDITOR`.

### Luồng 1: Đăng nhập & Phân quyền
1. Mở trang `/login`.
2. Thử bấm **Đăng nhập** khi để trống username/password → kiểm tra thông báo lỗi inline dưới từng ô nhập.
3. Đăng nhập với từng role (ví dụ `MAKER`, `CHECKER`, `MANAGER`, `BANK_ADMIN`).
4. Kiểm tra menu sidebar và các nút thao tác chỉ hiển thị đúng theo quyền của role đang đăng nhập.

### Luồng 2: Khách hàng & Quan hệ đối tác (Customers & Relationships)
1. Đăng nhập bằng tài khoản có quyền `MAKER` hoặc `BANK_ADMIN`.
2. Vào mục **Khách hàng (Customers)** → tạo mới hoặc xem danh sách khách hàng.
3. Tạo **Quan hệ đối tác (Relationship)** gắn với khách hàng và người liên hệ xác nhận.
4. Kiểm tra thông báo lỗi nếu nhập trùng hoặc thiếu thông tin bắt buộc.

### Luồng 3: Lập Hồ sơ thu hộ (Dossiers) & Kiểm tra Validation
1. Đăng nhập bằng tài khoản `MAKER`.
2. Vào mục **Hồ sơ thu hộ (Dossiers)** → bấm **Lập hồ sơ thu hộ**.
3. **Test Validation**:
   - Bấm **Tạo hồ sơ** khi chưa điền gì → kiểm tra lỗi inline hiển thị đầy đủ dưới từng trường (Quan hệ khách hàng, Mã đối chiếu, Phí dịch vụ, Ngày hiệu lực, Thông tin đại diện).
   - Nhập phí dịch vụ có số `0` đứng đầu (VD: `01000`) hoặc số âm → kiểm tra báo lỗi.
   - Chọn loại kỳ hạn `FIXED` và nhập **Ngày hết hạn** nhỏ hơn hoặc bằng **Ngày bắt đầu** → kiểm tra báo lỗi.
   - Sửa lại giá trị hợp lệ → kiểm tra lỗi inline tự động biến mất.
4. Điền đầy đủ thông tin hợp lệ (có thể dùng tính năng **OCR** để điền nhanh thông tin đại diện) → bấm tạo hồ sơ.
5. Kiểm tra hồ sơ mới xuất hiện ở trạng thái `DRAFT`.

### Luồng 4: Trình duyệt & Phê duyệt Hồ sơ (Approvals L1 / L2)
1. **MAKER**: Mở chi tiết hồ sơ `DRAFT`, đính kèm tài liệu cần thiết → bấm **Trình duyệt (Submit)**, chọn Kiểm soát viên L1 (`CHECKER`).
2. **CHECKER**: Đăng nhập, vào mục **Phê duyệt (Approvals)** → mở hồ sơ đang chờ L1.
   - Điền kết quả kiểm tra các trường bắt buộc (`MandatoryFields`).
   - Thử 2 nhánh:
     - **Yêu cầu bổ sung (RETURNED)** hoặc **Từ chối (REJECTED)** kèm lý do.
     - **Phê duyệt (APPROVE)** để chuyển sang bước tiếp theo (hoặc L2 `MANAGER` nếu có).
3. Kiểm tra trạng thái hồ sơ cập nhật đúng trên danh sách và lịch sử xử lý.

### Luồng 5: Hợp đồng & Ký kết (Contracts & Signing Portal)
1. Sau khi hồ sơ được duyệt, vào mục **Hợp đồng (Contracts)** kiểm tra hợp đồng được sinh ra.
2. Kiểm tra tính năng xem/đối chiếu PDF (`ContractDocumentReview`) và chữ ký số (`checkPdfSignatures`).
3. Vào **Signing Portal** / **Signing Packets**:
   - Tạo lời mời ký (`SigningInvitations`) hoặc thực hiện ký tay (`SignaturePad`) / ký số (`PortalSmartCa`).
   - Xác nhận trạng thái gói ký cập nhật sau khi hoàn tất.

### Luồng 6: Thay đổi Hợp đồng, Nghĩa vụ & Sự cố
1. **Thay đổi / Phụ lục (Changes)**: Tạo yêu cầu điều chỉnh/phụ lục hợp đồng từ hợp đồng đang hiệu lực → trình duyệt và ký phụ lục.
2. **Nghĩa vụ (Obligations)**: Kiểm tra danh sách nghĩa vụ phát sinh, tải lên bằng chứng thực hiện (`OperationEvidence`).
3. **Sự cố (Incidents) & Thông báo (Notices)**: Ghi nhận sự cố, gửi/thử lại thông báo (`RetryNotice`) và kiểm tra nhật ký kiểm toán (`AuditLogsPage` với role `AUDITOR`).
