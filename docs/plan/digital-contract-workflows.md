# Số hóa vòng đời hợp đồng

Phạm vi được chủ dự án chấp thuận: tám nâng cấp trình bày trong cuộc trao đổi ngày 25/11/2026. Giữ các quy tắc A/B về nguồn đã duyệt, phạm vi, độc lập kiểm soát, lưu bằng chứng và hiệu lực.

| Việc | Kết quả sử dụng | Phụ thuộc |
|---|---|---|
| Ký tay | Người dùng nội bộ thao tác trên màn hình cảm ứng, đối chiếu SHA-256 PDF gốc, tạo bản ký riêng và gửi file vào luồng quét hiện có | Quyền đọc PDF và tải tài liệu của hợp đồng đang PREPARED |
| Đối chiếu nét ký | Kiểm soát viên chọn bản ký cũ đã xác minh trong cùng quan hệ, xác nhận cùng người và quyền dùng mẫu, khoanh vùng rồi so hình dạng nét trong trình duyệt | PDF CLEAN có quyền đọc. Kho mẫu tập trung cần chính sách riêng nếu mở rộng |
| Ký số | Kiểm tra CMS và phạm vi byte của PDF ký đã tiếp nhận. Tích hợp từ xa theo hồ sơ SmartCA sandbox | Bộ thông tin sandbox, chứng thư, dữ liệu tin cậy và xác minh kết quả CA |
| OCR | Nhận dạng tài liệu tại máy người dùng, điền nháp trường có căn cứ và cho phép sửa | Tài nguyên OCR tiếng Việt phục vụ cùng origin |
| So sánh tài liệu | Hiển thị sai khác theo trang từ PDF đã duyệt và bản ký được phép đọc. Có chế độ OCR cục bộ cho PDF quét và đánh dấu khi không đủ chữ để kết luận | Bản ký đã qua quét, trình đọc PDF |
| Tự động hóa | Dùng các job quét, kết xuất và hiệu lực hiện có. Có cảnh báo nội bộ, nhắc email hằng ngày theo phân công và gửi lại thông báo lỗi theo quyền | Cấu hình SMTP và tên miền nhân viên để bật gửi nhắc |
| Cổng doanh nghiệp | Xác thực người nhận, quyền giới hạn theo hồ sơ và phiên bản, yêu cầu ký dùng một lần có hạn và thu hồi | Kênh xác thực, hợp đồng API và quyền mới |
| Trợ lý | MiniLM cục bộ gợi ý một nhóm tra cứu tiếng Việt. Người dùng xác nhận trước khi truy vấn API theo quyền hiện hành | Bật cấu hình và phục vụ tài nguyên mô hình từ cùng nguồn ứng dụng |

Trình tự phụ thuộc: OCR vào hồ sơ và kiểm soát tài liệu → chuẩn bị bản ký trên PDF đã duyệt → tiếp nhận bản ký và quét → biên nhận, nhận diện người ký và cổng bên ngoài → ký số và mẫu đối chiếu đã xác minh. Trợ lý tra cứu và điều hướng công việc có thể làm song song.

Nút ký tay nội bộ tạo bản PDF bằng chứng đã ghi nét tay. Backend tiếp tục quyết định quét, gắn bằng chứng vào SigningPacket, xác minh, lập lịch và ghi nhận hiệu lực. Bản PDF gốc luôn giữ riêng. Không chuyển dữ liệu tài liệu hoặc sinh trắc đến dịch vụ bên ngoài trong phần triển khai cục bộ.

```text
Chi tiết hợp đồng
  PDF đã duyệt | Tài liệu ký và kết quả quét
  Ký tay: mở PDF đã duyệt → vẽ nét → xem trang ký đính kèm → lưu bản ký
  Đối chiếu: PDF đã duyệt ↔ bản ký → khác biệt theo trang
```

## Phần nối vào ứng dụng hiện tại

- Tạo hồ sơ nhận gợi ý từ OCR tiếng Việt. Người lập xem đoạn nguồn và chọn từng trường trước khi điền vào nháp. Trình duyệt xử lý PDF tối đa 5 trang và tệp đầu vào tối đa 10 MiB.
- Chi tiết hợp đồng ghi nét ký vào trang cuối của bản sao PDF. Tệp đi qua `uploadFile` và luồng quét backend. Hồ sơ ký chọn tài liệu `CLEAN` và tài liệu thẩm quyền; lệnh xác minh độc lập dùng ETag và khóa gửi lại cùng ý định.
- Màn hình hợp đồng dùng trạng thái lifecycle từ API và chọn bằng chứng thật khi giữ, giải tỏa hoặc hủy. Tải tài liệu truyền đúng chế độ `FULL` hoặc `REDACTED` theo quyền.
- Chuông vận hành dùng `GET /dashboard`, kiểm tra lại mỗi 60 giây khi ứng dụng đang mở và hiển thị lần cập nhật theo giờ Việt Nam. Dashboard mở nhóm việc được chọn, gồm vòng duyệt quá hạn, nghĩa vụ quá hạn, thông báo lỗi, hợp đồng sắp hết hạn và hợp đồng cần rà soát. Bộ lọc quá hạn lấy mốc từ máy chủ và giữ mốc khi chuyển trang.
- Người dùng có quyền `RETRY` có thể nhập lý do và đưa thông báo lỗi trở lại hàng đợi. Giao diện gửi ETag và giữ nguyên khóa yêu cầu khi kết quả gửi chưa rõ. Trạng thái `QUEUED` biểu thị đã tiếp nhận chờ xử lý.
- Kiểm soát viên có thể đối chiếu nét trong bản ký đang chờ và bản ký của hồ sơ đã xác minh. Công cụ xử lý vùng ảnh cục bộ và hiển thị độ giống về hình dạng để hỗ trợ quyết định. Việc đối chiếu không tạo kho mẫu mới, không tự xác minh danh tính và không thay đổi trạng thái hợp đồng.
- Kiểm tra chữ ký số trong PDF tách riêng từng chữ ký CMS và xác định các byte được bao phủ, kể cả khi chữ ký chỉ thuộc phiên bản trước. Chuỗi chứng thư, thu hồi, dấu thời gian và thẩm quyền được trình bày riêng với trạng thái chưa xác minh khi thiếu nguồn tin cậy.
- AI tra cứu chỉ nhận câu hỏi gõ trên màn hình. Trình duyệt xử lý bằng mô hình/nền WASM cùng origin. Mô hình chỉ trả gợi ý thuộc nhóm tra cứu có sẵn. Câu trả lời và số liệu lấy từ API khi người dùng chọn gợi ý. [Cách cấu hình](../../apps/web/README.md).
- Cổng doanh nghiệp có luồng riêng để cấp/thu hồi lời mời, nạp đúng PDF đã duyệt, lấy nét ký cảm ứng, sinh bản bằng chứng và đưa vào quét. Hồ sơ ký lấy mốc nộp theo biên nhận phía Backend. Cấu hình cổng mặc định tắt và yêu cầu HTTPS. [API và cấu hình cổng](contract-change-proposals/external-contract-signing.md).

## Điều kiện để triển khai phần tích hợp

Luồng cổng và ký số có [đề xuất thay đổi API](contract-change-proposals/external-contract-signing.md) ghi rõ phạm vi tài liệu, vòng đời lời mời, SmartCA và bằng chứng cần giữ.

1. **Ký số.** Chọn nhà cung cấp và sandbox. Dùng một yêu cầu ký được gắn với hash artifact và từng bên ký. Khi callback đã được xác thực, đối chiếu mã giao dịch và xử lý lặp an toàn, tải file kết quả qua kênh riêng rồi đưa vào quét. Xác minh độc lập vẫn dùng hồ sơ ký hiện có. Chốt operation, quyền và cơ chế quản lý khóa trước khi tích hợp.
2. **Cổng doanh nghiệp.** Chốt kênh xác thực và nguồn đại diện được mời. Mỗi lời mời giới hạn đúng đối tượng, bên ký, phiên bản và thời hạn. Thu hồi hoặc hết hạn chặn truy cập ngay. Tài khoản cổng chỉ thấy các thao tác được cấp riêng. Mở rộng OpenAPI sau khi duyệt thiết kế.
3. **Đối chiếu nét ký.** Chốt nguồn mẫu đã được xác minh, mục đích sử dụng và thời hạn lưu. Mẫu gắn với người ký đã nhận diện và hồ sơ bằng chứng; có nguồn gốc, quyền đọc riêng, thu hồi và lịch sử xử lý. Điểm đối chiếu chỉ hỗ trợ kiểm soát viên. Chốt dữ liệu đánh giá trước khi sử dụng ngưỡng hoặc kết quả tự động.
4. **Tự động hóa ngoài ứng dụng.** Đã có [nhắc công việc qua SMTP](staff-email-reminders.md). Kênh này chỉ gửi cho nhân viên đủ quyền qua tên miền cấu hình. Mặc định tắt và chưa nghiệm thu với SMTP thực tế.

Kiểm thử nghiệp vụ và nghiệm thu trình duyệt thực hiện ở giai đoạn riêng theo chỉ đạo chủ dự án. Có thể biên dịch và đóng gói source để phát hiện lỗi tích hợp.
