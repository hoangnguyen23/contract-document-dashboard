# Kịch bản kiểm thử

Đợt kiểm thử ngày 15/12/2026 trên nhánh `feature/document-archive`. Mỗi kịch bản là một tình huống có thể xảy ra khi dùng thật, kiểm bằng 1–2 trường hợp tiêu biểu (không liệt kê hàng nghìn trường hợp).

**Cách kiểm:**
- **API**: kiểm thử tự động bằng JUnit trên PostgreSQL thật (Testcontainers), `cd apps/api; .\mvnw verify`.
- **Trình duyệt**: Playwright điều khiển trình duyệt Edge thật trên bản demo đang chạy, `cd apps/web; npm run test:e2e`. Kịch bản S1–S13 ở `e2e/scenarios.spec.ts`, F1–F8 (các chức năng hỗ trợ) ở `e2e/features.spec.ts`.
- **Chạy thật**: thao tác trên bản demo với ClamAV, PostgreSQL và Tesseract thật, có tắt/bật dịch vụ (Docker).

Kết quả cuối: **66/66** kiểm thử API, **32/32** kiểm thử đơn vị giao diện, **24/24** kịch bản trình duyệt (chạy cả bộ 2 lần liên tiếp), smoke test API, các kịch bản chạy thật đều **đạt**. 12 lỗi tìm được đã sửa (cột "Đã sửa"), không đổi nghiệp vụ.

## 1. Đăng nhập, phiên làm việc

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 1.1 | Sai mật khẩu: báo lỗi chung, ở lại trang đăng nhập; đúng thì vào | Trình duyệt S1, API `AuthTest` | Đạt |
| 1.2 | Sai 5 lần trong 15 phút: tạm chặn | API `AuthTest` | Đạt |
| 1.3 | Tài khoản bị khóa: không đăng nhập được, phiên đang mở bị đăng xuất | API `AuthTest` | Đạt |
| 1.4 | Xác thực 2 lớp: thiếu mã, mã sai, mã dùng lại; quản trị tắt giúp | API `SecurityTest`, Trình duyệt F7 (bật bằng mã ứng dụng xác thực, đăng nhập sai mã bị từ chối, đúng mã vào được, tắt) | Đạt |
| 1.5 | Không thao tác 30 phút: phiên hết; phút thứ 29 hỏi "Bạn vẫn đang làm việc chứ?", bấm Tiếp tục thì ở lại, để yên thì tự đăng xuất | API `SecurityTest`, Trình duyệt F8 (tua đồng hồ trình duyệt) | Đạt |
| 1.6 | Đã đăng xuất, cookie giả hoặc cookie quá dài: bị từ chối (401) | API `ScenarioTest` | Đạt |
| 1.7 | Thao tác ghi không có mã CSRF: bị từ chối | API `AuthTest` | Đạt |
| 1.8 | Mở đường dẫn hồ sơ (hoặc quét QR) khi chưa đăng nhập: đăng nhập xong về đúng hồ sơ | Trình duyệt S2 | Đạt |
| 1.9 | Phiên bị đăng xuất giữa lúc đang làm: về trang đăng nhập, đăng nhập lại thì quay về đúng trang | Trình duyệt S13 | **Đã sửa**: trước đây về trang Tổng quan, mất trang đang làm |
| 1.10 | Đổi mật khẩu: sai mật khẩu cũ, mật khẩu mới quá ngắn | API `AuthTest` | Đạt |

## 2. Nhập liệu sai

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 2.1 | Mã số thuế sai định dạng, trùng toàn hệ thống | API `CustomerTest`, Trình duyệt (archive) | Đạt |
| 2.2 | Vượt độ dài (tên 251 ký tự), email sai, mã đơn vị phụ thuộc sai; khoảng trắng thừa được cắt | API `ScenarioTest` | Đạt |
| 2.3 | Tài liệu: loại không tồn tại, ngày hết hạn trước ngày ban hành, quá 10 thẻ | API `DocumentTest` | Đạt |
| 2.4 | JSON hỏng, trạng thái không tồn tại, mã định danh sai dạng, ngày `15/12/2026` trong bộ lọc | API `ScenarioTest` | **Đã sửa**: bộ lọc tra cứu có mã sai dạng (`?customerId=xyz`) trả lỗi máy chủ 500, nay trả 400 chỉ rõ tham số |
| 2.5 | Gửi sai kiểu dữ liệu (JSON thay vì tệp) hoặc sai phương thức | API `ScenarioTest` | **Đã sửa**: trước trả 500, nay 415/405 |
| 2.6 | Quản trị gán khách hàng cho chi nhánh không tồn tại | API `ScenarioTest` | **Đã sửa**: trước trả 500, nay 400 |
| 2.7 | Từ khóa có `%`, `_`, `\`, dấu nháy, 5.000 ký tự; trang âm, cỡ trang 100.000 | API `ScenarioTest` | Đạt (tìm đúng chữ, cỡ trang bị giới hạn 100) |
| 2.8 | Tạo hồ sơ bị từ chối vì thiếu tên | Rà mã | **Đã sửa**: trước vẫn tiêu một số thứ tự, làm mã hồ sơ bị nhảy số |

## 3. Tệp tải lên

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 3.1 | Tệp không phải PDF/JPEG/PNG (đổi đuôi), tệp rỗng | API `DocumentTest`, Trình duyệt S3 | Đạt |
| 3.2 | PDF bị cắt ngang (hỏng), PDF đặt mật khẩu | API `ScenarioTest` | Đạt (báo "Không đọc được tệp PDF…", không để lại tài liệu dở dang) |
| 3.3 | Ảnh PNG đặt tên `.pdf`: lưu đúng là ảnh | API `ScenarioTest` | Đạt |
| 3.4 | Tệp hơn 10 MB | API `ScenarioTest` (413), Trình duyệt S3 (chặn trước khi gửi) | Đạt |
| 3.5 | Hơn 20 tệp một lần | Trình duyệt S3 | Đạt |
| 3.6 | Tên tệp chứa đường dẫn `..\..\` và dấu nháy; tên tiếng Việt | API `ScenarioTest` | Đạt (chỉ giữ `evil.pdf`, tải xuống an toàn) |
| 3.7 | Thiếu tệp, hồ sơ hoặc tài liệu không tồn tại | API `ScenarioTest` | Đạt (404) |
| 3.8 | Tệp trùng (cùng SHA-256): cảnh báo, không chặn; chi nhánh khác không bị lộ | API `UploadCheckTest`, Trình duyệt F2 | Đạt |
| 3.9 | Điền sẵn số hiệu, ngày ban hành, ngày hết hạn, loại tài liệu; cảnh báo lệch mã số thuế/tên doanh nghiệp, đã hết hạn (chỉ nhắc, vẫn tải lên được) | API `UploadCheckTest`, `FieldExtractorTest`; Trình duyệt F1, F2 | Đạt |
| 3.10 | Ảnh scan: OCR tiếng Việt trên máy chủ rồi tìm được | API `OcrTest` (Tesseract thật) | Đạt |
| 3.11 | Chụp bằng điện thoại: 2 trang, trang nhỏ và tối bị đánh dấu, ghép thành 1 PDF rồi tải lên | Trình duyệt S8 (màn hình 390×844) | Đạt |
| 3.12 | PDF có chữ ký số: hợp lệ, ký thêm, bị sửa | API `SignatureTest`; Trình duyệt F3 (PDF ký thật: dải "Chữ ký hợp lệ…", tên người ký, nơi cấp) | Đạt |

## 4. Quét virus (ClamAV thật)

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 4.1 | PDF chứa mẫu virus EICAR: đánh dấu Nhiễm, không mở, không có ảnh thu nhỏ, không vào ZIP, không xác nhận đủ được hồ sơ | Chạy thật | Đạt |
| 4.2 | Thay bằng phiên bản sạch: quét Sạch, xác nhận đủ được | Chạy thật | Đạt |
| 4.3 | Máy quét tắt: vẫn tải lên, tệp ở trạng thái Đang quét, chưa mở được; bật lại thì tự quét xong | Chạy thật (tắt/bật container) | Đạt |
| 4.4 | Một tệp lưu trữ bị mất/hỏng nằm đầu hàng đợi quét | API `ScanQueueTest` | **Đã sửa**: trước đây cả hàng đợi bị kẹt, mọi tệp tải lên sau đó không bao giờ được quét |

## 5. Phân quyền và phạm vi chi nhánh

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 5.1 | Chi nhánh khác đoán đúng đường dẫn: xem, tải, nội dung chữ, chữ ký, ảnh thu nhỏ, lịch sử, ZIP, sửa, xóa, thêm phiên bản, tải vào hồ sơ: đều "Không tìm thấy" | API `ScenarioTest`, `DossierLifecycleTest`; Trình duyệt S6 | Đạt |
| 5.2 | Nhân viên: không có nút xác nhận hồ sơ, không vào được Nhật ký, Người dùng (giao diện chuyển về Tổng quan; API 403) | Trình duyệt S6, API `ScenarioTest` | Đạt |
| 5.3 | Nhân viên gửi kèm mã chi nhánh khác để chuyển khách hàng: bị bỏ qua | API `ScenarioTest` | Đạt |
| 5.4 | Kiểm soát viên không quản trị người dùng, không kiểm tra toàn vẹn | API `ScenarioTest`, `AdminTest` | Đạt |
| 5.5 | Tab Lịch sử tài liệu chỉ kiểm soát viên/quản trị thấy | Trình duyệt S7 | Đạt |
| 5.6 | Quản trị sửa người dùng ở chi nhánh đã ngừng hoạt động (không chuyển chi nhánh) | API `ScenarioTest` | **Đã sửa**: trước bị báo "chi nhánh ngừng hoạt động", không sửa được kể cả họ tên |
| 5.7 | Không tự khóa/hạ quyền chính mình; tên đăng nhập, mã chi nhánh trùng | API `AdminTest`, `ScenarioTest` | Đạt |

## 6. Vòng đời hồ sơ

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 6.1 | Đang bổ sung → Đã đủ → Lưu trữ, mở lại; chuyển sai sơ đồ bị chặn; hồ sơ rỗng không xác nhận được | API `DossierLifecycleTest`, Trình duyệt (archive) | Đạt |
| 6.2 | Hồ sơ Đã đủ/Lưu trữ: không thêm, sửa, xóa tài liệu; hồ sơ lưu trữ không sửa tên | API `DossierLifecycleTest` | Đạt |
| 6.3 | Hai người cùng lúc: nhân viên tải lên đúng lúc kiểm soát viên bấm xác nhận đủ | API `ScenarioTest` (5 lần) | **Đã sửa**: trước đây tài liệu có thể lọt vào hồ sơ đã xác nhận đủ |
| 6.4 | Hai người cùng thêm phiên bản mới cho một tài liệu | API `ScenarioTest` | **Đã sửa**: trước một người bị báo lỗi "Giá trị đã tồn tại"; nay cả hai được lưu thành phiên bản 2 và 3 |
| 6.5 | Hai chi nhánh cùng tạo khách hàng một mã số thuế | API `ScenarioTest` | Đạt (một bên được, một bên báo trùng) |

## 7. Tra cứu, xem, xuất

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 7.1 | Không dấu, sai chính tả, xếp hạng, chỉ trong chi nhánh | API `DocumentTest`, Trình duyệt (archive) | Đạt |
| 7.2 | Xem PDF tô sáng từ khóa, nội dung chữ, thêm phiên bản, so sánh phiên bản | Trình duyệt S7, (archive) | Đạt |
| 7.3 | Xem/tải được ghi nhật ký; lịch sử tài liệu | API `DocumentTest`, `DocumentHistoryTest` | Đạt |
| 7.4 | Tải cả hồ sơ ZIP kèm danh mục Excel | Trình duyệt S10, API `ExportTest` | Đạt |
| 7.5 | In bìa có mã QR và mục lục | Trình duyệt S9 | Đạt |
| 7.6 | Bộ lọc đã lưu (lưu, chạy lại, xóa), tài liệu mở gần đây; xuất kết quả tra cứu ra Excel | API `PreferenceTest`, `ExportTest`; Trình duyệt F5 | Đạt |
| 7.7 | Tổng quan và biểu đồ 12 tháng | API `DashboardTest`, Trình duyệt F6 | Đạt |
| 7.8 | Xem dạng lưới ảnh thu nhỏ trang đầu | API `ThumbnailTest`, Trình duyệt F4 | Đạt |

## 8. Mất kết nối, máy chủ lỗi

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 8.1 | Mất mạng giữa lúc tải 2 tệp: tệp lên xong rời danh sách, tệp lỗi ở lại với lời báo tiếng Việt; có mạng gửi lại, không bị trùng | Trình duyệt S4 | **Đã sửa**: trước lời báo là "Network Error" tiếng Anh |
| 8.2 | Máy chủ trả lỗi khi mở danh sách | Trình duyệt S5 | **Đã sửa**: trước trang báo "Chưa có khách hàng — bấm Thêm khách hàng", dễ hiểu nhầm là mất dữ liệu; nay báo "Không tải được dữ liệu" kèm nút Thử lại (áp dụng cho Khách hàng, Hồ sơ, Tra cứu, Nhật ký, chi tiết khách hàng/hồ sơ, Tổng quan) |
| 8.3 | Tắt PostgreSQL khi đang dùng: API trả lời ngay, không treo; bật lại thì tự hồi phục, phiên cũ vẫn dùng được | Chạy thật (tắt/bật container) | **Đã sửa**: trước trả lỗi 500 dạng mặc định không có lời giải thích; nay 503 "Máy chủ tạm thời không kết nối được cơ sở dữ liệu…" |

## 9. Nhật ký, sao lưu, giao diện

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 9.1 | Nhật ký không sửa/xóa được; sửa, xóa dòng bị phát hiện | API `AuditChainTest` | Đạt |
| 9.2 | Quản trị bấm Kiểm tra toàn vẹn | Trình duyệt S11 | Đạt |
| 9.3 | Tệp lưu trữ được mã hóa; chép sang tên khác hoặc sai khóa thì không mở | API `SecurityTest`, `BlobStoreTest` | Đạt |
| 9.4 | Sao lưu, tạo thêm dữ liệu, khôi phục: dữ liệu mới mất, tệp cũ mở được, nhật ký vẫn toàn vẹn | Chạy thật (`backup.ps1`, `restore.ps1 -Force`) | Đạt |
| 9.5 | Bản sao lưu bị hỏng; khôi phục không xác nhận | Chạy thật | Đạt (từ chối) |
| 9.6 | Giao diện tối được nhớ sau khi tải lại; phím `/` mở tra cứu | Trình duyệt S12 | Đạt |

## 10. Chức năng nổi bật (phiên bản 0.3)

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 10.1 | Danh mục giấy tờ theo loại hồ sơ: báo thiếu và chặn xác nhận đủ; hồ sơ không chọn loại giữ quy tắc cũ; loại cố định sau khi xác nhận; chỉ quản trị sửa loại hồ sơ | API `ChecklistTest` | Đạt |
| 10.2 | Rà soát: chặn xác nhận khi còn tài liệu bị trả lại, sửa tài liệu đã chấp nhận thì phải rà soát lại, kiểm soát viên chi nhánh khác không rà soát được | API `ReviewTest` | Đạt |
| 10.3 | Đối chiếu chéo: tìm mâu thuẫn giữa các giấy tờ, hồ sơ khớp thì không báo; tách tên người trong văn bản tiếng Việt | API `ConsistencyTest`, `PartyExtractorTest` | Đạt |
| 10.4 | Giấy tờ pháp lý dùng chung: liên kết tính vào danh mục, báo có bản mới, bỏ liên kết | API `LegalDocumentsTest` | Đạt |
| 10.5 | Đóng dấu người xem trên PDF, ảnh; PDF ký số vẫn giữ chữ ký; bản gốc chỉ cho kiểm soát viên; tắt theo loại tài liệu | API `WatermarkTest` | Đạt |
| 10.6 | Cảnh báo truy cập: xem nhiều trong thời gian ngắn, truy cập ban đêm; chỉ quản trị đổi quy tắc | API `AccessAlertTest` | Đạt |
| 10.7 | Mượn quyền xem: xin, duyệt, chỉ đọc đến khi thu hồi; từ chối bắt buộc lý do; không tự duyệt yêu cầu của mình | API `AccessRequestTest` | Đạt |
| 10.8 | Niêm phong khi lưu trữ: biên bản PDF ký số hợp lệ; thay một tệp lưu trữ thì kiểm tra báo "đã khác với lúc niêm phong"; niêm phong bổ sung hồ sơ cũ | API `SealTest` | Đạt |
| 10.9 | Hồ sơ giấy: vị trí đầy, chi nhánh khác, cho mượn khi chưa xếp kho, hạn trả trong quá khứ, quá hạn hiện trên Tổng quan, trả hai lần | API `PaperTest` | Đạt |
| 10.10 | Tiêu hủy: chưa hết hạn, lưu vĩnh viễn, phong tỏa, đề xuất trùng, người đề xuất tự duyệt, từ chối không lý do; duyệt xong tệp và nội dung chữ bị xóa, biên bản ký số | API `RetentionTest` | Đạt |
| 10.11 | Bộ dữ liệu demo mới chạy trọn qua API (loại hồ sơ, liên kết pháp lý, trả lại, kho, mượn quyền, phong tỏa), rồi đề xuất và duyệt tiêu hủy hồ sơ hết hạn | Chạy thật trên Linux với PostgreSQL 18 (tắt ClamAV và OCR) | Đạt |

Toàn bộ kiểm thử API (`mvn verify`, 94 bài) và kiểm thử đơn vị giao diện (32 bài) đạt. Kiểm thử trình duyệt (`npm run test:e2e`) chưa được bổ sung kịch bản cho các chức năng này.

## 11. Rà soát cuối trước khi chốt bản chạy cục bộ (16/12/2026, nhánh `feature/final-upgrade`)

Chạy lại toàn bộ kiểm thử, đi qua mọi trang bằng trình duyệt Edge thật với 3 vai trò (nhân viên, kiểm soát viên, quản trị) ở giao diện sáng, tối và màn hình điện thoại (390 px), chạy lại dữ liệu demo từ đầu, bật và tắt Ollama. Không đổi nghiệp vụ.

| # | Kịch bản | Cách kiểm | Kết quả |
|---|---|---|---|
| 11.1 | Mọi trang của 3 vai trò, sáng, tối, điện thoại: không lỗi trên console, không lời gọi API lỗi, không tràn ngang | Script Playwright đi qua 23 trang × 3 vai trò × 3 kiểu màn hình | Đạt |
| 11.2 | Quản trị viên sửa khách hàng của chi nhánh B: nhân viên chi nhánh A không được nhận tin cập nhật tức thời về việc đó | API `LiveTest` | **Đã sửa**: trước đây thao tác của quản trị viên (không thuộc chi nhánh) được phát cho mọi chi nhánh, kèm tên khách hàng |
| 11.3 | Mở trang đăng nhập rồi đăng nhập ngay | Trình duyệt (toàn bộ e2e), giao diện `authApi` | **Đã sửa**: đôi khi báo 403 vì trang hỏi phiên hai lần cùng lúc, trình duyệt giữ cookie của lần sau nhưng mã CSRF của lần trước; nay hai lần hỏi dùng chung một câu trả lời, và nếu mã CSRF đã cũ (mở thêm tab) thì tự lấy mã mới và thử lại một lần |
| 11.4 | Tải lên một giấy một dòng chữ (biên nhận, giấy mời) khi khách hàng đã có giấy khác cũng ít chữ | API `ScanAndSearchTest` | **Đã sửa**: trang gần như trắng nên dấu vân tay ảnh giống nhau, hệ thống báo nhầm "có vẻ là bản scan lại"; nay khi cả hai tệp có chữ thì chữ cũng phải khớp |
| 11.5 | Tắt Ollama khi đang dùng | Trình duyệt: mở hộp tải lên với tệp mẫu 1 khi Ollama bật (AI gợi ý sau khoảng 5 giây) và khi tắt | Đạt: màn hình ghi "Không kết nối được Ollama… hệ thống chỉ dùng quy tắc", số hiệu và các ngày vẫn được điền bằng quy tắc |
| 11.6 | `reset-demo-data.ps1` chạy từ đầu, kể cả khi ghi kết quả ra tệp (chạy nền, lịch tự động) | Chạy thật 4 lần | **Đã sửa**: Windows PowerShell 5.1 dừng script khi Docker, psql, Maven ghi thông báo ra stderr lúc đầu ra bị chuyển hướng; ba script `backup`, `restore`, `reset-demo-data` thiếu BOM nên chữ tiếng Việt hỏng trên máy dùng bảng mã mặc định của Windows |
| 11.7 | Biểu đồ luồng hồ sơ: tên loại hồ sơ dài, màn hình điện thoại | Trình duyệt | **Đã sửa**: tên bị cắt ở hai bên; nay đủ chỗ và cuộn ngang trên điện thoại. Bảng luồng hồ sơ không còn tràn khỏi màn hình điện thoại. Số thập phân viết kiểu Việt (0,0 ngày; 102,5 KB) |
| 11.8 | Kiểm thử trình duyệt đổi người dùng ngay trên trang đang mở | Trình duyệt S6, kịch bản chi nhánh khác, F7 | Sửa kịch bản: rời trang trước khi xóa cookie, vì lời gọi nền của trang (cập nhật tức thời) sau khi mất cookie sẽ đưa về trang đăng nhập giữa lúc đăng nhập người khác. Kiểm thử trình duyệt chạy lần lượt từng trình duyệt trên máy cá nhân (máy cũng quét virus, OCR và chạy AI cho mỗi tệp tải lên) |

Kết quả đợt này: **117/117** kiểm thử API, **47/47** kiểm thử đơn vị giao diện, **31/31** kịch bản trình duyệt (chạy 2 lần liên tiếp), smoke test API, `vite build` và oxlint (0 lỗi, 41 cảnh báo về cách viết React, không ảnh hưởng chạy) đều đạt.

## 12. Độ chính xác trích thông tin (26/12/2026)

Chấm giống trang Độ chính xác AI: số giá trị đúng trên số giá trị trong đáp án. Tài liệu, đáp án và mã đo nằm trong `apps/api/src/test/resources/extraction-benchmark` và `ExtractionBenchmark`. Đáp án được khóa (commit) trước khi sửa mã. Mô hình không đổi: qwen2.5:3b. **Các số ở mục này đo với qwen2.5:3b chạy bằng Ollama; từ 28/12/2026 hệ thống dùng Gemini, xem mục 13.**

| Bộ tài liệu | Bản cũ, AI sau kiểm tra | Bản mới, riêng quy tắc | Bản mới, riêng AI | Bản mới, kết hợp |
|---|---|---|---|---|
| **28 tài liệu mới, đo đúng một lần sau khi khóa mã** (`unseen2`) | 104/123 = 84,6% | 82/123 = 66,7% | 106/123 = 86,2% | **112/123 = 91,1%** |
| 43 tài liệu demo của lượt 17/12 (`demo`, đã dùng để chỉnh) | 144/155 = 92,9% | 118/155 = 76,1% | 146/155 = 94,2% | 152/155 = 98,1% |
| 35 tài liệu (`unseen`), vòng 1, khi chưa dùng để chỉnh | 128/153 = 83,7% | 88/153 = 57,5% | 131/153 = 85,6% | 135/153 = 88,2% |
| Cùng 35 tài liệu, vòng 2, đã dùng để chỉnh | như trên | | | 146/153 = 95,4% |

- Số dùng để nói về tài liệu mới là **84,6% lên 91,1%**, đo ở commit `f833225`. Số 98,1% đo trên tài liệu đã dùng để chỉnh nên cao hơn thực tế.
- Trên 28 tài liệu mới, bản kết hợp còn 7 giá trị sai và 4 giá trị bỏ trống. Trong 89 giá trị ghi độ tin cậy cao, 86 giá trị đúng.
- Sau lần đo, kiểm thử trình duyệt F9 phát hiện bộ quy tắc mới bỏ qua ngày nằm cùng dòng với tên văn bản và số hiệu ("HỢP ĐỒNG … Số: … ngày …"); đã sửa và chấm lại cả bốn bộ, kết quả không đổi một giá trị nào.
- Kiểm thử của đợt này: **123/123** kiểm thử API, **47/47** kiểm thử đơn vị giao diện, **31/31** kịch bản trình duyệt. Sau khi gộp thêm bản sửa nhật ký đăng nhập (lần đăng nhập sai nay được ghi lại): **124/124** kiểm thử API, hai bộ còn lại không đổi.
- Giới hạn: tài liệu là hư cấu, do cùng một bên soạn tài liệu và sửa mã; 28 tài liệu là mẫu nhỏ; chưa đo trên giấy tờ thật của ngân hàng.
- Ba giá trị sai còn lại ở bộ demo là do đáp án lưu trong dữ liệu demo không trùng với chữ của tài liệu (phụ lục lịch trả nợ, báo cáo tài chính, một ngày hết hạn không ghi trong tài liệu). Đáp án được giữ nguyên.

Chạy lại (cần khóa Gemini; bản dùng Ollama ở commit `949343b`): `CG_AI_KEY=... BENCH_SETS=demo,tuning,unseen,unseen2 BENCH_OUT=target/bench ./mvnw test -Dtest=ExtractionBenchmark`.

## 13. Chuyển sang Gemini gọi qua mạng (28/12/2026)

Mô hình `gemini-3.5-flash-lite` thay cho qwen2.5:3b. Quy tắc, bước kiểm chứng, tài liệu và đáp án giữ nguyên như mục 12; đo một lần, không chỉnh mã theo kết quả.

| Bộ tài liệu | Riêng quy tắc | Riêng AI | Kết hợp | Kết hợp với qwen2.5:3b (mục 12) | Trung bình mỗi tài liệu |
|---|---|---|---|---|---|
| 28 tài liệu (`unseen2`) | 82/123 = 66,7% | 112/123 = 91,1% | **113/123 = 91,9%** | 112/123 = 91,1% | 2,0 giây |
| 43 tài liệu demo (`demo`, đã dùng để chỉnh) | 118/155 = 76,1% | 151/155 = 97,4% | 151/155 = 97,4% | 152/155 = 98,1% | 1,6 giây |

- Kết quả kết hợp chênh một giá trị ở mỗi bộ, coi như ngang nhau. Riêng AI trên `unseen2` tăng từ 86,2% lên 91,1%.
- 10 giá trị sai hoặc trống ở `unseen2`: 7 giá trị không có trong phần chữ OCR đọc được (c03, c18), 2 ngày hết hạn do phần chữ ghi 31/12/2028 còn đáp án là 31/12/2026 (c06, c14), 1 tài sản bảo đảm chép thừa (c04).
- Kiểm thử API: 129 ca, 128 đạt, 1 bỏ qua; kiểm thử đơn vị giao diện 47/47. Các kiểm thử dùng Gemini giả lập, không cần khóa. Kịch bản trình duyệt chưa chạy lại sau thay đổi này.
- Giới hạn như mục 12: tài liệu hư cấu, mẫu nhỏ, `unseen2` đã từng được đo.

## Chưa kiểm trong đợt này

- Chạy cả ứng dụng bằng Docker (`compose --profile app`): đã có bước build ảnh Docker trên GitHub Actions, chưa chạy lại trên máy.
- Camera thật của điện thoại: kiểm bằng ảnh chọn từ tệp trên màn hình điện thoại giả lập.
