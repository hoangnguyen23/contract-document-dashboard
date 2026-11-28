# Nhắc công việc cho nhân viên qua email

Worker gửi tối đa một email cho một nhân viên mỗi ngày theo giờ Việt Nam, mặc định bắt đầu từ 09:00 khi được bật. Nhân viên nhận nhắc khi còn ít nhất một vòng duyệt quá hạn đang chờ chính họ, hợp đồng được giao sắp hết hạn trong 30 ngày, nghĩa vụ quá hạn đang cần người lập xử lý, hoặc thông báo lỗi của hợp đồng được giao.

Hàng đợi lưu UUID người dùng, ngày và trạng thái gửi. Worker kiểm tra lại tài khoản, vai trò, chi nhánh đang hoạt động, phân công và tên miền email ngay trước khi gửi. Nội dung chỉ dẫn tới dashboard HTTPS. Email không chứa tên khách hàng, số hợp đồng, nội dung PDF, số liệu hồ sơ hoặc mã ký. Luồng này dành cho email nội bộ. Thông báo giao kết, xác nhận gửi và ký nhận của doanh nghiệp tiếp tục dùng nghiệp vụ Notice.

| Trạng thái | Ý nghĩa |
|---|---|
| `QUEUED` | Đã phát hiện ít nhất một việc đủ điều kiện. |
| `SENDING` | Một worker đã nhận email này để gửi. |
| `ACCEPTED` | SMTP đã tiếp nhận. Trạng thái giao đến hộp thư do dịch vụ email xác định. |
| `SKIPPED` | Hết ngày gửi hoặc nhân viên, phân công hay email không còn đủ điều kiện. |
| `UNKNOWN` | Không xác định được SMTP đã tiếp nhận. Tra soát theo `Message-ID` và UUID của hàng gửi. Worker tránh gửi lại trong cùng ngày khi kết quả đang không rõ. |

## Cấu hình vận hành

Dùng các biến `CG_STAFF_REMINDERS_*` trong `.env.example`. Cung cấp HTTPS origin nội bộ, đúng một tên miền email nhân viên, địa chỉ gửi được relay cho phép và tài khoản SMTP. Relay phải hỗ trợ STARTTLS, có chứng thư phù hợp tên máy chủ. Có thể đổi giờ gửi qua `CG_STAFF_REMINDERS_HOUR` theo giờ Việt Nam. Mặc định tính năng tắt. [Cấu hình gửi email Spring Boot](https://docs.spring.io/spring-boot/reference/io/email.html).

Triển khai cùng migration `V015__staff_reminder_delivery.sql`. Kiểm tra trạng thái bằng bảng `cg_staff_reminder_delivery` và log worker. Việc bật gửi thật, chuyển SMS hoặc nhắc trực tiếp cho khách hàng cần cấu hình kênh tương ứng và phạm vi người nhận riêng. Chưa thực hiện giao dịch SMTP trong lần triển khai mã nguồn này.
