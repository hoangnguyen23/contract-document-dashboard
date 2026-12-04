# Bàn giao giao diện vận hành chi nhánh

Mã nguồn tích hợp tiếp nối `5d9f7a9`. Các thao tác dùng API nội bộ hiện hành. Hợp đồng OpenAPI và lược đồ cơ sở dữ liệu giữ nguyên. Quy trình ký trên điện thoại tiếp tục dùng cổng doanh nghiệp hiện có.

| Trang | Công việc thực hiện trên giao diện |
|---|---|
| Khách hàng và liên hệ | Tra cứu, tạo, sửa pháp nhân và quan hệ theo quyền. Gán người phụ trách. Người lập đề nghị đổi liên hệ. Kiểm soát viên độc lập xem liên hệ trước và sau rồi xử lý đề nghị. Từ quan hệ mở danh sách hồ sơ và hợp đồng tương ứng. |
| Hồ sơ, xét duyệt và hợp đồng | Lập hồ sơ, gắn chứng từ đã quét, chốt dữ liệu, xét duyệt và đổi người duyệt khi đủ điều kiện. Hợp đồng hiển thị điều khoản hiện hành, lịch sử hiệu lực, PDF và đường dẫn tới công việc sau ký. |
| Nghĩa vụ và sự cố | Xem cơ sở, lịch sử hạn và lần vi phạm. Ghi nhận sự cố, xác minh điều kiện, nộp phương án giải quyết. Xử lý chứng từ, gia hạn, miễn, trả bổ sung và đóng theo loại nghĩa vụ. |
| Phụ lục và gia hạn | Lập theo phiên bản gốc, nộp duyệt, theo dõi PDF, lập và xác minh hồ sơ ký phụ lục. Liên kết thông báo biểu phí. Áp dụng thay đổi, xử lý xung đột và quyết định yêu cầu hủy lịch. |
| Kiểm soát dịch vụ | Tạo yêu cầu kích hoạt, tạm dừng, khôi phục, chấm dứt và dừng dịch vụ. Trình vòng duyệt và xác nhận đã thực hiện theo chứng từ, điều kiện pháp lý, nghĩa vụ và sự cố nguồn. |
| Thông báo | Lập bản nháp, xác nhận đúng phiên bản người nhận khi trình duyệt, theo dõi tạo PDF, duyệt hoặc trả bổ sung, ghi nhận chuyển phát và thời điểm nhận, xác minh ký nhận, xử lý gửi lại theo quyền. |
| Yêu cầu dữ liệu | Tiếp nhận yêu cầu cho tệp hoặc quan hệ cùng chi nhánh. Ghi quyết định theo từng bản ghi. Xem danh sách xử lý đã duyệt, đặt và giải tỏa lệnh giữ, theo dõi tác vụ thực hiện. Sửa liên hệ dựa trên xác nhận đã được kiểm soát viên phê duyệt. |
| Công việc nền và tài liệu | Lọc tác vụ theo trạng thái và nguồn, xem số lần thử/lỗi, tải tệp kết quả, chạy lại khi được phép. Tài liệu có chi tiết theo mã tệp, lựa chọn tải theo quyền, quét lại, đề nghị xử lý dữ liệu hoặc loại bỏ tệp staging chưa liên kết. |
| Chính sách, kiểm toán và quản trị | Mô phỏng hồ sơ hoặc bộ quy tắc, công bố theo lịch và tách người soạn/người duyệt. Tra audit theo bộ lọc máy chủ và xuất CSV bằng đúng bộ lọc. Quản trị chi nhánh và tài khoản qua biểu mẫu với phiên bản đã xem. |

## Trình tự thao tác trên một chi nhánh

1. Quản trị viên tạo chi nhánh và cấp tài khoản theo vai trò. Dùng tài khoản riêng cho người lập, kiểm soát viên, quản lý, người soạn/duyệt chính sách và cán bộ dữ liệu. Người duyệt phải thuộc đúng chi nhánh nghiệp vụ nơi API yêu cầu.
2. Với cơ sở dữ liệu mới, công bố chính sách và chờ đến ngày có hiệu lực do máy chủ xác định. Tạo pháp nhân, quan hệ và xác nhận người phụ trách.
3. Người lập nộp hồ sơ có chứng từ sạch. Kiểm soát viên xem bản chốt, xác minh căn cứ đại diện và quyết định. Hợp đồng được hiển thị với trạng thái riêng cho PDF, ký, hiệu lực và dịch vụ.
4. Sau ký, mở công việc từ hợp đồng hoặc hàng đợi. Đọc kết quả từ máy chủ trước khi xác nhận hoàn tất. Nếu phải phát hành thông báo, kiểm tra phiên bản liên hệ ở màn trình duyệt.
5. Khi có ngoại lệ, theo dõi đúng mã job hoặc traceId. Với 412, người thao tác cần đọc lại bản ghi và đối chiếu trước khi gửi quyết định mới. Với một yêu cầu bị mất phản hồi, giữ nguyên dữ liệu trong biểu mẫu để gửi lại bằng cùng khóa.

## Bằng chứng và giới hạn bàn giao

- TypeScript và Vite đã biên dịch toàn ứng dụng. Kiểm tra lint và diff thực hiện riêng. Kiểm chứng nghiệp vụ trên trình duyệt, Android, đối chiếu DB/file và khôi phục môi trường nằm trong đợt nghiệm thu riêng.
- Phát hành bằng nguồn ghi nhận bên ngoài hoặc hộp thư mô phỏng tùy quy trình. Tích hợp thực tế với hệ thống ngân hàng, dịch vụ email hoặc nhà cung cấp ký số phụ thuộc môi trường được cấp.
- Khi cần đặt lại mật khẩu hoặc kết nối SSO, API quản trị hiện hành chưa cung cấp luồng tương ứng. Biểu mẫu tài khoản hiện có hỗ trợ cấp mới, cập nhật vai trò, phạm vi và trạng thái hoạt động.
- Trước khi giao vận hành thật, đối chiếu các trạng thái và tác động trong [ma trận nghiệm thu theo vai trò](../tasks/product-workflow-handoff-20261204.md#9-hồ-sơ-nghiệm-thu-dành-cho-chủ-dự-án). Hoàn tất một giao dịch từ pháp nhân mới tới nghĩa vụ sau hiệu lực, một chu kỳ trả hồ sơ, một thay đổi phải phát hành thông báo và khôi phục cả PostgreSQL lẫn kho tệp ở môi trường riêng. [Quy trình phục hồi](../backend-recovery-runbook.md)
