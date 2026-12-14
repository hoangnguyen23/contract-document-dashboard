# Nghiệp vụ kho lưu trữ hồ sơ

Phạm vi rút gọn (12/2026): hệ thống chỉ là nơi **lưu trữ và tra cứu** hồ sơ khách hàng doanh nghiệp. Các phần duyệt L1/L2 theo chính sách, sinh và ký hợp đồng, phụ lục, thông báo, nghĩa vụ, sự cố, chấm dứt và xử lý dữ liệu cá nhân đã được bỏ. Mã cũ vẫn còn trong lịch sử Git của nhánh `dev`.

## Vai trò

| Vai trò | Phạm vi | Được làm |
|---|---|---|
| Nhân viên (`STAFF`) | Chi nhánh của mình | Tạo/sửa khách hàng, tạo/sửa hồ sơ, tải lên, phân loại, thêm phiên bản, xóa tài liệu khi hồ sơ đang bổ sung; tra cứu, xem, tải xuống |
| Kiểm soát viên (`SUPERVISOR`) | Chi nhánh của mình | Như nhân viên, thêm: xác nhận hồ sơ đã đủ, mở lại, chuyển vào lưu trữ; xem nhật ký của chi nhánh |
| Quản trị (`ADMIN`) | Toàn hệ thống | Mọi việc trên ở mọi chi nhánh; quản lý người dùng, chi nhánh, danh mục loại tài liệu; xem toàn bộ nhật ký |

Nhân viên và kiểm soát viên không thấy dữ liệu của chi nhánh khác (máy chủ trả về "không tìm thấy").

## Đối tượng dữ liệu

- **Khách hàng**: tên doanh nghiệp, mã số thuế (10 số, hoặc 10 số kèm `-XXX`, không trùng), địa chỉ, người liên hệ, chi nhánh quản lý. Quản trị có thể chuyển khách hàng sang chi nhánh khác, hồ sơ đi theo.
- **Hồ sơ**: thuộc một khách hàng, mã tự sinh `HS-<chi nhánh>-<năm>-<số thứ tự>`, tên, ghi chú, trạng thái.
- **Tài liệu**: thuộc một hồ sơ; loại tài liệu (theo danh mục), tên, số hiệu, ngày ban hành, ngày hết hạn, thẻ (tối đa 10), ghi chú.
- **Phiên bản tài liệu**: mỗi lần tải tệp là một phiên bản mới, giữ lại bản cũ. Lưu tên tệp, loại tệp, dung lượng, SHA-256, kết quả quét virus và nội dung chữ để tìm kiếm.
- **Loại tài liệu**: danh mục do quản trị quản lý (mặc định: đề nghị dịch vụ, ĐKKD, điều lệ, giấy tờ người đại diện, ủy quyền, hợp đồng, phụ lục, biên bản, khác). Loại ngừng dùng không chọn được khi tải lên mới.
- **Nhật ký**: ghi lại đăng nhập (cả thất bại), đăng xuất, tạo/sửa khách hàng và hồ sơ, đổi trạng thái, tải lên, thêm phiên bản, sửa, xóa, **xem** và **tải xuống** tài liệu, và các thay đổi quản trị. Không sửa, không xóa.

## Vòng đời hồ sơ

```
Đang bổ sung ──(kiểm soát viên xác nhận)──▶ Đã đủ ──(kiểm soát viên)──▶ Lưu trữ
      ▲                                       │
      └──────────(kiểm soát viên mở lại)──────┘
```

- Chỉ hồ sơ **Đang bổ sung** mới được thêm, sửa, xóa tài liệu.
- Xác nhận **Đã đủ** yêu cầu hồ sơ có ít nhất một tài liệu, và không còn tài liệu đang chờ quét hoặc nhiễm mã độc.
- Hồ sơ **Lưu trữ** chỉ để xem và tra cứu.

## Tải lên tài liệu

1. Chỉ nhận PDF, JPEG, PNG tối đa 10 MB. Máy chủ kiểm tra loại tệp thật qua nội dung, không tin phần mở rộng.
2. Tệp được lưu ngoài cơ sở dữ liệu (`var/archive-files`) và ở trạng thái **Đang quét virus** cho tới khi ClamAV trả kết quả. Tệp nhiễm mã độc không mở được.
3. Nội dung chữ để tìm kiếm: máy chủ đọc lớp chữ của PDF; với ảnh và bản scan, trình duyệt nhận dạng chữ tiếng Việt (OCR) trước khi gửi.
4. Xóa là xóa mềm: tài liệu biến khỏi danh sách và tra cứu nhưng tệp và nhật ký vẫn còn.

## Tra cứu

Tìm trong tên, số hiệu, ghi chú, thẻ của tài liệu, tên và mã số thuế khách hàng, mã và tên hồ sơ, tên tệp và nội dung chữ. Mỗi từ gõ vào đều phải xuất hiện, không phân biệt hoa thường và dấu tiếng Việt. Lọc thêm theo loại tài liệu, chi nhánh (quản trị), trạng thái hồ sơ, khoảng ngày ban hành, thẻ, tài liệu sắp hết hạn trong 30 ngày hoặc đã hết hạn. Kết quả hiện đoạn trích quanh từ khóa và xem trước PDF/ảnh ngay trên trình duyệt.

## Tổng quan

Số khách hàng, hồ sơ theo trạng thái, tài liệu (và số tải lên trong tháng), tài liệu sắp hết hạn và đã hết hạn, số tệp đang chờ quét, tài liệu theo loại, số liệu theo chi nhánh (quản trị), danh sách sắp hết hạn và mới cập nhật.

## Cơ sở dữ liệu

9 bảng trong `apps/api/src/main/resources/db/migration/V1__document_archive.sql`: `branches`, `users`, `sessions`, `customers`, `dossiers`, `document_types`, `documents`, `document_versions`, `audit_logs`.

## API chính (`/api/v1`)

| Nhóm | Endpoint |
|---|---|
| Phiên | `GET /session`, `POST /session/login`, `POST /session/logout`, `POST /session/password` |
| Quản trị | `GET/POST /users`, `PUT /users/{id}`, `POST /users/{id}/password`, `GET/POST /branches`, `PUT /branches/{id}`, `GET/POST /document-types`, `PUT /document-types/{code}` |
| Khách hàng | `GET/POST /customers`, `GET/PUT /customers/{id}` |
| Hồ sơ | `GET/POST /dossiers`, `GET/PUT /dossiers/{id}`, `POST /dossiers/{id}/status` |
| Tài liệu | `POST /dossiers/{id}/documents` (multipart), `GET /documents` (tra cứu), `GET/PUT/DELETE /documents/{id}`, `POST /documents/{id}/versions`, `GET /documents/{id}/versions/{n}/content` |
| Báo cáo | `GET /dashboard`, `GET /audit-logs` |

Đăng nhập dùng cookie `da-session` (HttpOnly) và header `X-CSRF-Token` cho mọi thao tác ghi. Lỗi trả về dạng RFC 9457 (`application/problem+json`) có `code` và `detail` tiếng Việt.
