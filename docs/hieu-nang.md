# Hiệu năng với kho lớn

Đo ngày 15/12/2026 trên máy phát triển (Windows, PostgreSQL 18 trong Docker), với **một bản sao** cơ sở dữ liệu được nạp thêm bằng [`scripts/perf/seed-large.sql`](../scripts/perf/seed-large.sql):

| Dữ liệu | Số lượng |
|---|---|
| Khách hàng | 5.000 |
| Hồ sơ | 10.000 |
| Tài liệu (mỗi tài liệu khoảng 1,5 KB chữ) | 50.000 |
| Dòng nhật ký | 200.000 |

Thời gian là trung vị 5 lần gọi API (sau một lần khởi động), đo bằng [`scripts/perf/bench.sh`](../scripts/perf/bench.sh), tài khoản quản trị (thấy mọi chi nhánh).

## Ba chỗ chậm đã sửa

| Thao tác | Trước | Sau | Nguyên nhân |
|---|---|---|---|
| Ghi một dòng nhật ký (mỗi lần xem, tải, sửa...) | 20 ms, tăng dần theo số dòng nhật ký | 0,02 ms, không đổi | Hàm nối chuỗi nhật ký tìm dòng cuối bằng `order by chain_no desc nulls last`, chỉ mục không dùng được nên mỗi lần ghi phải đọc và sắp xếp cả bảng. Với 10 triệu dòng, mỗi lần mở tài liệu sẽ mất khoảng 1 giây. |
| Tra cứu có lỗi gõ ("ngaan haang") | 37 giây | 0,02 giây | So gần đúng từng từ với toàn bộ chữ của mọi tài liệu. Nay chỉ so gần đúng trên tên, số hiệu, ghi chú, thẻ, khách hàng, hồ sơ, tên tệp; nội dung chữ vẫn được tìm cho mọi từ, khớp chính xác (không phân biệt hoa thường và dấu). |
| Tra cứu số hiệu ("SO-4242") từ lần thứ 6 trở đi | 1,2 đến 1,5 giây | 0,05 giây | Sau 5 lần chạy, trình điều khiển JDBC dùng lại câu lệnh đã chuẩn bị và PostgreSQL chuyển sang kế hoạch chung, không dùng được chỉ mục trigram cho mẫu `LIKE` chưa biết trước. Nay mỗi kết nối đặt `plan_cache_mode = force_custom_plan`. |
| Trang Tổng quan | 2,0 giây | 0,36 giây | Biểu đồ theo tháng chạy 12 truy vấn con, mỗi truy vấn quét toàn bộ nhật ký. Nay mỗi chuỗi là một truy vấn gom nhóm theo tháng. |

Bản nâng cấp V8 tính lại chữ tìm kiếm cho mọi tài liệu một lần: khoảng 16 giây với 50.000 tài liệu.

## Số đo sau khi sửa

| Thao tác | Thời gian |
|---|---|
| Danh sách tài liệu, trang đầu | 55 ms |
| Danh sách tài liệu, trang thứ 1.000 | 150 ms |
| Sắp xếp theo tên | 180 ms |
| Lọc sắp hết hạn | 20 ms |
| Tra cứu tên khách hàng | 30 ms |
| Tra cứu số hiệu | 50 ms |
| Tra cứu có lỗi gõ | 20 ms |
| Từ khóa có trong **mọi** tài liệu ("tín dụng") | 0,7 đến 1 giây |
| Tài liệu mở gần đây | 25 ms |
| Lịch sử của một tài liệu | 12 ms |
| Trang Tổng quan (quản trị / kiểm soát viên) | 0,36 / 0,53 giây |
| Nhật ký, trang đầu | 20 ms |
| Kiểm tra toàn vẹn 200.000 dòng nhật ký | 1,5 đến 4 giây |
| Xuất Excel 5.000 dòng | 0,3 giây |
| Danh sách khách hàng / hồ sơ, có từ khóa | dưới 65 ms |

**Giới hạn còn lại:** khi một từ khóa có trong gần như mọi tài liệu, hệ thống vẫn phải đọc chữ của tất cả tài liệu khớp để đếm và xếp hạng, nên mất khoảng 1 giây với 50.000 tài liệu và tăng theo số tài liệu. Thêm một từ khóa cụ thể hơn sẽ nhanh trở lại. Nếu kho vượt vài trăm nghìn tài liệu có chữ, nên chuyển phần tìm trong nội dung sang tìm kiếm toàn văn (`tsvector`) và chấp nhận tìm theo từ thay vì theo chuỗi con.
