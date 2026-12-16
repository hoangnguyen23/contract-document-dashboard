# Dữ liệu demo

Bộ dữ liệu mẫu để trình diễn: 8 khách hàng doanh nghiệp, 12 hồ sơ nghiệp vụ và 1 hồ sơ pháp lý dùng chung, 43 tài liệu ở 2 chi nhánh. Mỗi hồ sơ thể hiện một tình huống khác nhau. Tài liệu có nội dung đầy đủ như giấy tờ thật (hợp đồng tín dụng nhiều điều khoản, giấy chứng nhận đăng ký doanh nghiệp, điều lệ, báo cáo tài chính có bảng số liệu, thư bảo lãnh, hợp đồng ngoại thương, biên bản họp, ảnh chụp giấy tờ…).

Toàn bộ là **dữ liệu giả**: tên ngân hàng (Ngân hàng TMCP Hưng Thịnh), doanh nghiệp, người, số giấy tờ, chữ ký số (chứng thư của một "DEMO CA" tự tạo) đều bịa ra để trình diễn.

## Tạo lại dữ liệu demo

```powershell
.\scripts\reset-demo-data.ps1 -JavaHome 'C:\Program Files\Java\jdk-25'
```

Script sao lưu dữ liệu đang có vào `var\backups`, làm trống cơ sở dữ liệu và kho tệp, khởi động lại API rồi tạo dữ liệu mẫu **qua API thật** (`apps/web/scripts/demo-data/seed.mjs`): tệp được quét virus, mã hóa, đọc chữ OCR và ghi nhật ký như khi dùng thật. Ngày ban hành, ngày hết hạn tính theo ngày chạy script, nên "còn 12 ngày", "đã hết hạn" luôn đúng. Mất khoảng 3–4 phút.

Xem trước toàn bộ tài liệu mà không đụng tới dữ liệu: `node apps/web/scripts/demo-data/seed.mjs --preview <thư mục>` (chạy trong `apps/web`).

## Các hồ sơ và tình huống

Mật khẩu mọi tài khoản là giá trị `CG_DEMO_PASSWORD` trong `.env`.

### Chi nhánh Hà Nội (B01): `demo.staff`, `demo.supervisor`

| Mã hồ sơ | Khách hàng | Hồ sơ | Trạng thái | Tình huống để trình diễn |
|---|---|---|---|---|
| HS-B01-…-00001 | Công ty TNHH Thương mại Minh Anh | Mở tài khoản thanh toán và Internet Banking (2 tài liệu + 3 giấy tờ pháp lý liên kết) | Lưu trữ | Hồ sơ đầy đủ, đã lưu trữ và **niêm phong số** (bấm Kiểm tra niêm phong, tải biên bản PDF ký số). Ngày lưu trữ được lùi 11 năm để **đã hết thời hạn lưu trữ**: dùng để trình diễn đề xuất và duyệt **tiêu hủy** |
| HS-B01-…-00002 | Công ty TNHH Thương mại Minh Anh | Cấp hạn mức tín dụng ngắn hạn 2027 (5 + 3 liên kết) | Đã đủ | Loại hồ sơ **Vay vốn**, danh mục 8/8 nhờ ĐKKD, điều lệ, căn cước liên kết từ hồ sơ pháp lý dùng chung. **Hồ sơ giấy đang cho Phòng Kiểm toán nội bộ mượn**, hạn trả 5 ngày nữa. Bộ hồ sơ vay điển hình: đề nghị vay, báo cáo tài chính, phương án kinh doanh, biên bản họp, hợp đồng tín dụng có **2 chữ ký số** (bên vay ký trước, ngân hàng ký sau; chữ ký đầu báo "tệp được bổ sung sau khi ký" vì có thêm chữ ký thứ hai, đúng như thực tế). Kiểm soát viên có thể bấm Lưu trữ |
| HS-B01-…-00003 | Công ty CP Xây dựng Hồng Hà | Bảo lãnh thực hiện hợp đồng – gói thầu XL-03 (4) | Đang bổ sung | Loại **Bảo lãnh**, danh mục 3/5 (thiếu đề nghị phát hành, ĐKKD). Giấy ủy quyền hết hạn đã bị kiểm soát viên **trả lại** (hiện ở Việc cần làm của `demo.staff`). Chi nhánh TP. HCM đang **xin quyền xem** hồ sơ này (`demo.supervisor` duyệt ở trang Quyền xem liên chi nhánh). **Hết hạn và sắp hết hạn**: giấy ủy quyền quá hạn 18 ngày, thư bảo lãnh còn 12 ngày. Hiện ở thẻ "Sắp hết hạn" trên Tổng quan, bảng giấy tờ sắp hết hạn và bộ lọc "Sắp hết hạn" |
| HS-B01-…-00004 | Công ty CP Xây dựng Hồng Hà | Vay trung hạn mua máy móc thiết bị (4) | Đang bổ sung | Loại **Vay vốn**, danh mục mới 2/8. **Phiên bản**: hợp đồng tín dụng có 3 phiên bản (dự thảo → sửa lãi suất, phí, lịch trả nợ → bản ký). Mở tài liệu, tab So sánh để thấy chỗ đổi; tab Lịch sử (kiểm soát viên). Biên bản định giá là **ảnh chụp**, tìm được bằng "máy xúc komatsu" nhờ OCR |
| HS-B01-…-00005 | Công ty TNHH Thực phẩm An Phát | Dịch vụ thu hộ chuỗi cửa hàng (3) | Đang bổ sung | **Ảnh chụp bằng điện thoại**: danh sách cửa hàng, căn cước; chữ trong ảnh đọc bằng OCR nên tìm được theo nội dung. Có 1 ảnh tải nhầm đã xóa (vẫn còn trong Nhật ký thao tác) |
| HS-B01-…-00006 | Công ty CP Dược phẩm Thành Đô | Thay đổi người đại diện theo pháp luật (5) | Đang bổ sung | **Đối chiếu chéo**: giấy ủy quyền cũ do Tổng Giám đốc tiền nhiệm ký, trong khi ĐKKD mới nhất ghi người đại diện khác. **Kiểm tra chữ ký số**: biên bản họp ký hợp lệ; giấy chứng nhận ĐKDN bị bổ sung sau khi ký; phụ lục hợp đồng bị sửa sau khi ký (dải đỏ "chữ ký không còn khớp") |
| HS-B01-…-00007 | Công ty TNHH Nội thất Gỗ Việt | Dịch vụ chi lương qua tài khoản (0) | Đang bổ sung | **Hồ sơ trống để tự thử tải lên** bằng các tệp mẫu trong `var\demo-files` (xem dưới) |

### Chi nhánh TP. Hồ Chí Minh (B02): `demo.staff2`, `demo.supervisor2`

Người của chi nhánh Hà Nội không thấy các hồ sơ này (và ngược lại); `demo.admin` thấy cả hai.

| Mã hồ sơ | Khách hàng | Hồ sơ | Trạng thái | Tình huống để trình diễn |
|---|---|---|---|---|
| HS-B02-…-00008 | Công ty TNHH Logistics Phương Nam | Hồ sơ pháp lý doanh nghiệp (4) | Đã đủ | Bộ hồ sơ pháp lý dùng chung: ĐKDN, điều lệ, căn cước, giấy ủy quyền kế toán trưởng |
| HS-B02-…-00009 | Công ty TNHH Logistics Phương Nam | Tài trợ nhập khẩu – L/C trả chậm 90 ngày (3) | Đang bổ sung | Hồ sơ tài trợ thương mại song ngữ Việt–Anh, nhiều thẻ để lọc; hợp đồng hạn mức còn 25 ngày là hết hạn |
| HS-B02-…-00010 | Công ty CP Thủy sản Mekong Xanh | Vay vốn lưu động mùa vụ (4) | Đang bổ sung | **Tệp nhiễm virus**: bảng kê gửi qua email bị máy quét đánh dấu "Có mã độc" (mẫu thử EICAR, vô hại): không mở được, không vào ZIP, kiểm soát viên không xác nhận đủ hồ sơ được |
| HS-B02-…-00011 | Công ty CP Thủy sản Mekong Xanh | Mở tài khoản ngoại tệ và ngân hàng điện tử (3) | Lưu trữ | Hồ sơ cũ đã lưu trữ và niêm phong; đang bị **phong tỏa** theo công văn của cơ quan điều tra nên không tiêu hủy được |
| HS-B02-…-00012 | Công ty TNHH TM DV Sài Gòn Xanh | Phát hành thẻ tín dụng doanh nghiệp (3) | Đã đủ | Giấy ủy quyền hết hạn sau khoảng 40 ngày: hiện ở biểu đồ "Giấy tờ sắp hết hạn theo tháng" |

Hồ sơ pháp lý dùng chung **PL-0101234567** của Minh Anh chứa ĐKKD, điều lệ và căn cước giám đốc, được liên kết vào hai hồ sơ 00001 và 00002 (mở từ trang khách hàng, nút "Hồ sơ pháp lý dùng chung").

Kho hồ sơ giấy: B01 có 3 vị trí (T2-A-01, T2-A-02, T2-B-01), B02 có 2 (K1-01, K1-02); hồ sơ đã đủ và lưu trữ được xếp sẵn vào kho.

Có sẵn 2 bộ lọc đã lưu: "Giấy tờ sắp hết hạn" (của `demo.supervisor`) và "Hợp đồng tín dụng" (của `demo.staff`).

## Tệp mẫu để tự thử tải lên (`var\demo-files`)

Đăng nhập `demo.staff`, mở hồ sơ "Dịch vụ chi lương qua tài khoản" của Công ty TNHH Nội thất Gỗ Việt, bấm "Tải lên tài liệu", chọn từng tệp:

| Tệp | Điều sẽ thấy |
|---|---|
| 1 - Hợp đồng chi lương | Tự điền số hiệu, ngày ký, ngày hết hạn, gợi ý loại "Hợp đồng" |
| 2 - Giấy xác nhận của công ty khác | Cảnh báo mã số thuế trên giấy tờ khác mã số thuế của khách hàng |
| 3 - Giấy ủy quyền đã hết hạn | Tự điền ngày hết hạn và cảnh báo giấy tờ đã hết hạn |
| 4 - Ảnh chụp căn cước giám đốc | Ảnh: chữ được đọc bằng OCR rồi tự điền |
| 5 - Hợp đồng đã ký số | Sau khi tải lên, mở tài liệu thấy dải "Chữ ký hợp lệ" và thông tin người ký |
| 6 - GCN ĐKDN Minh Anh | Tệp đã có trong hồ sơ pháp lý dùng chung PL-0101234567: cảnh báo trùng tệp, kèm cảnh báo lệch mã số thuế (giấy tờ của công ty khác) |

Các cảnh báo chỉ để nhắc, vẫn tải lên được.

## Kịch bản trình diễn nhanh các chức năng nổi bật

1. `demo.staff` mở Tổng quan: mục **Việc cần làm** có 1 tài liệu bị trả lại. Mở hồ sơ 00003 xem danh mục giấy tờ còn thiếu và lý do trả lại.
2. Mở hồ sơ 00006, thẻ **Đối chiếu chéo giấy tờ** báo giấy ủy quyền cũ.
3. Mở một tài liệu bất kỳ: tệp xem được in mờ tên người xem, chi nhánh, giờ, IP.
4. `demo.staff2` (TP. HCM) vào **Quyền xem liên chi nhánh**: yêu cầu xem hồ sơ 00003 đang chờ. `demo.supervisor` duyệt, `demo.staff2` mở được hồ sơ ở chế độ chỉ đọc.
5. `demo.supervisor` mở hồ sơ 00001: kiểm tra niêm phong, tải biên bản niêm phong; thẻ **Thời hạn lưu trữ** báo đã hết hạn, bấm **Đề xuất tiêu hủy**. `demo.admin` duyệt ở trang **Thời hạn lưu trữ**, tải biên bản tiêu hủy.
6. Trang **Kho hồ sơ giấy**: hồ sơ 00002 đang cho mượn; ghi nhận trả ở thẻ Hồ sơ giấy của hồ sơ.
7. `demo.admin` vào **Cảnh báo truy cập**, chỉnh ngưỡng (ví dụ "xem quá nhiều tài liệu" còn 5 lượt trong 60 phút), mở vài tài liệu rồi bấm **Quét ngay** để thấy cảnh báo.

## Lưu ý

- Riêng ngày lưu trữ của hồ sơ HS-B01-…-00001 được script lùi 11 năm (sửa trực tiếp bảng hồ sơ, không đụng nhật ký) để có hồ sơ hết thời hạn lưu trữ. Không có hồ sơ giấy quá hạn trả sẵn vì hạn trả không được đặt về quá khứ.
- Ngày tải lên của mọi tài liệu là ngày chạy script, nên biểu đồ "Tệp tải lên" và "Lượt xem" chỉ có cột ở tháng hiện tại. Dữ liệu không được chỉnh ngày lùi về quá khứ vì nhật ký thao tác được nối chuỗi băm, sửa ngày sẽ làm hỏng kiểm tra toàn vẹn.
- Chạy kiểm thử trình duyệt (`npm run test:e2e`) sẽ tạo thêm khách hàng, hồ sơ kiểm thử. Chạy lại `reset-demo-data.ps1` để về đúng bộ dữ liệu này.
