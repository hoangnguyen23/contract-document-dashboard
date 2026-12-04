# Đánh giá dự án quản trị hợp đồng thu hộ doanh nghiệp

Ngày 04/12/2026 · Mốc Git đối chiếu `10a7d801e9c073441781431dbcd93e1ae77d2323` · Bao gồm các sửa đổi local trong đợt rà soát này.

## 1. Kết luận cho chủ dự án

Dự án giải quyết được một vấn đề thực tế. Khi phí, người đại diện hoặc tài liệu cơ sở thay đổi, cán bộ ngân hàng cần biết **ai đã duyệt điều khoản nào, ai đã ký đúng bản nào, khi nào được cung cấp dịch vụ và ai xử lý việc còn tồn**. Phần mạnh nhất của hệ thống là giữ được quan hệ giữa bản hồ sơ đã chốt, vòng duyệt, PDF, hồ sơ ký, phiên bản hợp đồng và dấu vết quyết định. Nên giữ kiến trúc Java theo module và cơ sở dữ liệu giao dịch chung cho giai đoạn này.

Khoảng cách lớn nhất đến một sản phẩm có thể giao cho đơn vị vận hành nằm ở **khả năng hoàn thành công việc từ giao diện**. Ví dụ, khi quan hệ khách hàng mẫu đã tồn tại, người lập có thể bắt đầu hồ sơ. Khi doanh nghiệp đầu tiên chưa có trong hệ thống, giao diện hiện mới cho chọn quan hệ. Sau khi hợp đồng phát sinh nghĩa vụ, cán bộ xem được mục quá hạn nhưng vẫn cần một nơi để nộp chứng cứ, yêu cầu gia hạn và theo dõi quyết định. Ưu tiên hai điểm đứt này trước khi mở rộng AI.

[Ma trận từng API và nơi sử dụng trên web](../analysis/frontend-api-coverage-20261204.md) · [Hướng dẫn triển khai theo thứ tự phụ thuộc](../tasks/product-workflow-handoff-20261204.md)

## 2. Phạm vi và độ tin cậy

- Mốc Git có 356 tệp được theo dõi. Đã kiểm kê cây mã, đọc cấu trúc project và hợp đồng máy đọc, lần theo lời gọi từ trang → API → xử lý nghiệp vụ → lưu dữ liệu tại các luồng trọng yếu. Các font và ảnh chỉ được kiểm kê. Thư mục chứa thông tin xác thực, dữ liệu runtime, thư viện tải về và cấu hình cá nhân nằm ngoài phạm vi.
- Có 122 tệp Java ở mốc khảo sát, 16 migration SQL, 85 operation trong hợp đồng chính và 10 operation trong hợp đồng ký mở rộng. Sáu tệp JSON hợp đồng chính khớp về nội dung với bản tài nguyên trong BE. Bộ đặc tả có 63 scenario và 7 tình huống worker/race. Con số này đo quy mô tài liệu.
- Báo cáo cũ trong kho ghi rõ commit, ngày và giai đoạn kiểm chứng. Bản ghi “85/85” mô tả kiểm kê backend tại mốc cũ. Bảng mới đối chiếu **điểm vào thực tế trên FE** theo từng operation. Một endpoint có thể xử lý nhiều lệnh khác nhau, nên kiểm kê theo operation phải đọc cùng cột phạm vi.
- Đợt này sử dụng đọc mã, đối chiếu hợp đồng, biên dịch FE/BE và phân tích tĩnh FE. Kiểm thử HTTP/Android, xác minh file qua ClamAV thực, thao tác song song, phục hồi và tải thực tế thuộc đợt nghiệm thu riêng. Dữ liệu cần theo dõi tại đó gồm người thao tác, trạng thái trước/sau, phiên bản, tệp/hash, audit và công việc nền.

## 3. Những điểm cần giữ

| Điểm thiết kế | Giá trị nghiệp vụ | Căn cứ trong kho |
|---|---|---|
| Chốt revision trước khi duyệt | Có thể giải thích một quyết định L1 nhiều tháng sau khi người dùng sửa hồ sơ khác | [RevisionStore](../../../apps/api/src/main/java/vn/contractgovernance/api/approval/RevisionStore.java), migration V006 |
| Kiểm tra ETag, phân xử khóa lặp theo actor, ghi kết quả cùng giao dịch | Hai người có thể đang xem hai phiên bản khác nhau. Một lần gửi lại sau mất mạng phải trả được kết quả của đúng ý định | [CommandExecutor](../../../apps/api/src/main/java/vn/contractgovernance/api/shared/CommandExecutor.java), [ETags](../../../apps/api/src/main/java/vn/contractgovernance/api/shared/ETags.java) |
| Tách bản PDF được duyệt, bằng chứng ký và thời điểm hiệu lực | Chờ quét, chờ xác minh và đã có hiệu lực là ba quyết định vận hành khác nhau | [PortalEvidenceWriter](../../../apps/api/src/main/java/vn/contractgovernance/api/signingportal/PortalEvidenceWriter.java), [ContractLifecycle](../../../apps/api/src/main/java/vn/contractgovernance/api/contract/ContractLifecycle.java) |
| Lịch sử thay đổi, điều kiện chấm dứt, giữ dữ liệu và xử lý tệp thuộc các module có chủ sở hữu | Có nơi kiểm tra khi một phụ lục, yêu cầu dừng dịch vụ hoặc yêu cầu xử lý dữ liệu tác động sang nghiệp vụ khác | [ChangeTimeline](../../../apps/api/src/main/java/vn/contractgovernance/api/change/ChangeTimeline.java), [ControlService](../../../apps/api/src/main/java/vn/contractgovernance/api/control/ControlService.java), [PrivacyJobs](../../../apps/api/src/main/java/vn/contractgovernance/api/privacy/PrivacyJobs.java) |
| OCR, đối chiếu PDF và phân loại câu hỏi có thể chạy cục bộ | Nhân viên xét lại từng gợi ý. API tiếp tục giới hạn dữ liệu theo người dùng và phạm vi | [OCR](../../../apps/web/src/features/ocr), [trợ lý công việc](../../../apps/web/src/features/work-inbox), [đối chiếu chữ ký](../../../apps/web/src/features/signature-comparison) |

## 4. Những điểm đã sửa trong đợt này

| Trước khi sửa | Thay đổi ở local | Ranh giới còn cần chứng minh |
|---|---|---|
| Cơ sở dữ liệu demo mới cần một chính sách ACTIVE. Web thiếu đường thao tác công bố | Người soạn và người duyệt độc lập có trang chính sách. Có thể tạo/sửa nháp, xem cấu hình, chạy bộ quy tắc nghiệp vụ, đọc kết quả từng tình huống, gửi duyệt, lên lịch, từ chối và sao chép khi BE cho phép | Từ cơ sở dữ liệu trắng, ghi đúng người, đúng ngày áp dụng tại Việt Nam, hai yêu cầu tranh cùng lịch. Màn hình mô phỏng một hồ sơ giả định thuộc phần tiếp theo |
| Bản nháp mới có danh sách tài liệu rỗng. Nộp hồ sơ tự tạo ba kết quả PASS | Cho tải tệp đúng hồ sơ, theo dõi trạng thái quét, gắn tệp sạch, chọn nguồn thẩm quyền, sửa phí, kỳ hạn và lưu phiên bản nháp. Người lập tự đánh giá điều kiện, nêu căn cứ, có thể chọn chứng từ. Cho chọn quan hệ qua nhiều trang | Nộp lại sau RETURN với điều kiện cũ, tệp bị thay trạng thái, xung đột phiên bản và chuyển màn hình đang nhập |
| L1 lập đánh giá từ danh sách kết quả trước đó, có thể rỗng, và tự đổi kết quả thành PASS | Mở bản chốt của chính vòng duyệt, hiển thị tài liệu, tải theo quyền, đánh giá từng tệp và điều kiện, xác nhận thẩm quyền riêng. Cấp ra quyết định theo bước PENDING. BE dùng chung kiểm tra xác minh cho gợi ý và quyết định hồ sơ | L1 thay người, L2 duyệt sau đó, quyền tải bị thu hồi giữa hai lần đọc, ảnh hưởng đến thay đổi/kiểm soát cần nghiệm thu riêng |
| Ở biên giữa cổng ký và lập packet, hệ thống có thể coi hợp đồng có bản nộp qua cổng là chưa ký khi hủy | BE tính cả `submitted_at`, kiểm tra độc lập và chứng cứ hủy, từ chối quyết định trên packet cũ. FE dùng lịch sử lời mời khi lấy được và hiện yêu cầu từ BE khi thiếu chứng cứ | Hai thiết bị nộp và hủy đồng thời. Khi tra cứu cổng lỗi, máy chủ là nơi quyết định cuối tại thời điểm ghi |
| Ghi nhận thông báo dùng UUID cố định, hash toàn số 0 khi thiếu dữ liệu, giờ hiện tại thay cho giờ thực tế | Tải và chọn bằng chứng thật của thông báo, nhập giờ ký nhận theo giờ Việt Nam, gửi hash tài liệu và người nhận đã chốt. Người xác minh xem ứng viên thực và chọn quyết định. Gửi vào hàng đợi cần lý do | Chứng từ đến muộn, nộp lặp sau mất kết nối, người tạo ứng viên thử xác minh, xác minh sau khi bản nguồn đổi |
| Quyết định nghĩa vụ khi thiếu request dễ sinh lỗi máy chủ. Một nhóm mục quá hạn luôn lỗi có thể chiếm lượt của những mục sau | Kiểm tra đúng ID và trạng thái PENDING, kết quả đóng theo loại nghĩa vụ, đồng bộ quyền hiển thị với lệnh. Worker phân trang theo hạn và ID, kiểm tra lại dưới khóa | Hơn 50 mục đầu lỗi, restart giữa lượt, hai worker cùng ghi vi phạm cho một lần thay hạn |
| Nhiều danh sách hiển thị phần đầu, lỗi API có thể giống danh sách rỗng. Một GET sau có thể làm đổi ETag mà người dùng đã xem | Tám danh sách có phân trang cursor và lỗi riêng. Các lệnh chỉnh đối tượng gửi phiên bản người dùng đã xem. Tách khóa lặp theo ý định ở các luồng vừa sửa. Màn audit xuất theo bộ lọc hành động, có kiểm tra quyền hiển thị | Tìm nhanh vẫn giới hạn ở trang hiện tại. Cần xác minh cursor hết hạn, hai tab, logout/login đổi người trên cùng máy |

Các thay đổi này dùng API đang có, giữ định dạng request/response và các migration hiện hành. BE có thể từ chối thao tác trước đây qua được do chưa kiểm tra bản đã nộp, chưa xác minh đủ tài liệu hoặc đang xử lý sai phiên bản. FE và các client gọi API cần xử lý lý do từ BE.

## 5. Các khoảng trống theo mức ảnh hưởng

| Mức | Vấn đề | Cách khắc phục và tiêu chí hoàn tất |
|---|---|---|
| Cao | **Khởi tạo và quản lý khách hàng**. Web thiếu tạo Party, tạo Relationship và xét duyệt yêu cầu sửa liên hệ. Seed che khuất thiếu sót trong lần trình diễn đầu | Làm tra cứu mã số thuế, xử lý trùng, chọn chi nhánh/người phụ trách, tạo quan hệ và quản lý liên hệ xác nhận. Đầu ra là lập được hồ sơ đầu tiên từ một doanh nghiệp mới. Thay đổi liên hệ sau đó giữ nguyên người nhận lịch sử trên thông báo cũ |
| Cao | **Nghĩa vụ và sự cố**. Dashboard hiển thị việc trễ, cán bộ vẫn thiếu biểu mẫu xử lý đến cùng | Làm màn hình công việc theo hạn, loại, nguồn hợp đồng và người chịu trách nhiệm. Mở đúng bằng chứng, nộp, trả, xác minh, gia hạn hoặc miễn theo loại. Sự cố cần liên kết nghĩa vụ khắc phục và căn cứ đóng. Hoàn tất khi hai người độc lập giải quyết được một việc trễ trên web |
| Cao | **Phụ lục, thông báo và kiểm soát dịch vụ**. Web đã có một số thao tác thông báo. Tạo/sửa yêu cầu thay đổi, đề nghị phát hành thông báo và phê duyệt hành động dịch vụ còn thiếu | Dựng luồng từ đúng phiên bản gốc, duyệt thay đổi, phát hành theo điều khoản, kiểm tra dẫn chiếu và ngày áp dụng. Màn lịch sử hiển thị khoảng hiệu lực cùng trạng thái dịch vụ. Trùng lịch hoặc căn cứ hết hiệu lực phải chỉ ra cách xử lý |
| Cao | **Quyền riêng tư và lưu giữ**. BE có quy trình xử lý. Người chịu trách nhiệm cần màn quản lý yêu cầu, căn cứ, lệnh giữ, giải tỏa và kết quả dọn tệp | Dùng ID và hash đã lưu để phân biệt bản gốc/bản dẫn xuất. Phân biệt đã chấp thuận, đã hoàn tất nghiệp vụ và đã dọn byte. Ca bắt buộc là yêu cầu xử lý tệp đang được giữ làm bằng chứng |
| Cao trước thí điểm | **Phục hồi và quan sát vận hành**. Đã có tài liệu sao lưu. Lần phục hồi kết hợp PostgreSQL và kho tệp vẫn cần bằng chứng thực thi | Chốt RPO/RTO với đơn vị vận hành. Phục hồi sang namespace riêng, đối soát PDF/sha256, trạng thái job và lịch sử audit. Ghi thời gian thực tế, độ trễ worker, lỗi quét và cách xác định hợp đồng bị ảnh hưởng. [Runbook hiện có](../backend-recovery-runbook.md) |
| Trung bình | **Quy tắc nghiệp vụ cần quản trị**. Phí mẫu, ngày không làm việc và mẫu hợp đồng thích hợp cho phạm vi mô phỏng. Quy tắc xác minh lại L1 khi đã PASS cần thống nhất với tình huống S013 | Chỉ định người chịu trách nhiệm cho biểu phí, lịch làm việc và mẫu văn bản. Lưu nguồn, ngày áp dụng và lịch sử thay đổi. Chốt S013 theo ý nghĩa thao tác “đánh giá lại”, gồm audit của hai lần, rồi đồng bộ scenario với quyền hiển thị |
| Trung bình | **Khả năng bảo trì**. Có service Java chứa SQL, chuyển trạng thái, quyền, audit và cách trình bày kết quả trong cùng phương thức. Một số trang React dài hàng trăm dòng, trộn danh sách và nhiều biểu mẫu quyết định. Các kiểu wire viết tay từng lệch với schema | Với từng PR nghiệp vụ, tách điều kiện dùng chung giữa hiển thị và ghi, tách biểu mẫu khỏi trang danh sách, ưu tiên sinh kiểu DTO từ schema. Đối chiếu một thay đổi từ OpenAPI đến build FE. Giữ một giao dịch cho toàn bộ tác động của một lệnh |
| Trung bình | **Dữ liệu lớn và UX**. Dashboard chạy nhiều phép đếm có lọc phạm vi. Danh sách sử dụng tìm trong trang. Một số projection ràng buộc số sự cố hoặc hold có thể trả về | Tách tìm kiếm toàn bộ và tìm trong trang. Chọn index sau khi đo truy vấn trên kích thước dữ liệu đại diện. Đề xuất endpoint phân trang cho các liên kết có lịch sử dài. Giữ tổng hợp có dấu thời gian và hỗ trợ đi tới tập bản ghi tạo thành số liệu |
| Trung bình | **AI và nhận dạng nét ký**. Dự án có công cụ so hình dạng, OCR và mô hình phân loại câu hỏi. Chưa có số đo thực nghiệm trong lượt rà này về độ chính xác nghiệp vụ | Tạo bộ dữ liệu tổng hợp có nhãn cho ảnh mờ, lệch góc, chữ có dấu, chữ ký cùng người qua nhiều lần và chữ ký khác người. Đo sai số theo trường, tỷ lệ gợi ý sai, tỷ lệ từ chối và thời gian trên Android. Hiển thị vùng nguồn OCR và cho sửa trước khi lưu. Quyết định quyền ký vẫn thuộc người rà soát |
| Trung bình | **Quy trình giao hàng**. Workflow GitHub hiện đóng gói BE và kiểm tra contract trích xuất, thiếu bước đóng gói FE. Chạy trên máy lập trình viên phụ thuộc toolchain và chứng chỉ demo | Thêm build FE từ checkout sạch, dùng lockfile và ghi phiên bản thực tế. Trước một bản thí điểm, xác minh luồng cài đặt bằng máy thứ hai, công bố release cùng hash tài liệu và ứng dụng, ghi hướng dẫn rollback. Kiểm tra chức năng và môi trường chạy được phê duyệt ở giai đoạn riêng |

## 6. Ký trên Android và AI trong một triển khai thực

Khi doanh nghiệp ký trên điện thoại, cán bộ xử lý tranh chấp cần trả lời được người nhận lời mời là ai, họ đã xem PDF nào, hệ thống tiếp nhận lúc nào, chứng từ đại diện còn hiệu lực ở mốc ký hay không, và ai đã kiểm tra độc lập. Luồng nên cung cấp một gói bằng chứng có phạm vi truy cập rõ, gồm mã phiên bản, hash PDF gốc, tài liệu được nộp, biên nhận và quyết định kiểm soát. Đồng hồ thiết bị chỉ thích hợp để hỗ trợ nhập liệu. Mốc tiếp nhận từ máy chủ cần được bảo toàn.

Khi chuẩn bị thí điểm ở Việt Nam, đề nghị pháp chế đối chiếu loại giao dịch, loại chữ ký, cơ chế xác định chủ thể và mục đích xử lý dữ liệu trên từng màn. Nhãn giới thiệu đúng khả năng hiện tại là “ký tay trên bản PDF” và “đối chiếu hình dạng để tham khảo”. Việc dùng ảnh chữ ký cho một kho mẫu lâu dài cần quyết định riêng về mục đích, quyền đọc, lưu giữ và xử lý khi có tranh chấp. [Luật Giao dịch điện tử, Điều 22–23](https://congbao.chinhphu.vn/tai-ve-van-ban-so-20-2023-qh15-39848-45939#page=12) · [Luật Bảo vệ dữ liệu cá nhân](https://chinhphu.vn/?docid=214590&pageid=27160)

Về kỹ thuật, FE phải giữ strong ETag của dữ liệu mà người quyết định đã đọc. Khi máy chủ trả 412, hiển thị dữ liệu mới, phần người dùng đang nhập và yêu cầu xác nhận ý định tiếp theo. Với thao tác tài chính, màn xác nhận nên cho kiểm tra và sửa thông tin trước khi gửi. [RFC 9110 §13.1.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1) · [WCAG 2.2, SC 3.3.4](https://www.w3.org/TR/WCAG22/#error-prevention-legal-financial-data)

## 7. Bằng chứng kỹ thuật của đợt sửa

| Hạng mục | Ghi nhận |
|---|---|
| Java | Oracle JDK 25.0.4.1, Maven Wrapper đóng gói offline với `-Dmaven.test.skip=true`, kết quả `BUILD SUCCESS` |
| Web | Build bằng `npm run build` gồm TypeScript và Vite. Lint chạy riêng bằng Oxlint. Các cảnh báo còn lại liên quan tới React hooks/Fast Refresh và phân tích mã ở các thành phần hiện hữu |
| JAR SHA-256 | `f9c68b5b625a9ddbaf5f82cdb8d0534fbe6ce9dfaa05b3e03736059e974a7d1f` |
| OpenAPI chính SHA-256 | `819576854ca56d9a9dd7e62fd887e7b3b7bd1fe3b78dfa5bdcf7bfdf4d751787` |
| OpenAPI cổng ký SHA-256 | `5b73c398353d7d79b0a37d7da7462ebb5a48e94951282295b4662cd007c90187` |
| Giai đoạn nghiệm thu | Chưa thực hiện trên đợt sửa này. Ưu tiên một giao dịch từ khách hàng mới tới xử lý nghĩa vụ sau hiệu lực, một đường trả hồ sơ và một trường hợp từ chối hủy sau khi doanh nghiệp đã ký. Thu thập bằng chứng từ trình duyệt, API, DB, worker và kho file trên cùng mã giao dịch |

Đơn vị nhận bàn giao có thể bắt đầu từ màn danh mục khách hàng và hồ sơ. Khi một người lập và một người duyệt độc lập hoàn thành được hồ sơ đầu tiên từ dữ liệu mới, tiếp tục nghiệm thu cùng hợp đồng đó qua vòng đời sau ký và khôi phục dữ liệu. Đây là tiêu chí có thể quan sát được cho nhận xét “dùng như dự án thật”.
