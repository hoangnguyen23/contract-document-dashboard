# Đề xuất cổng ký doanh nghiệp và ký số từ xa

Chủ dự án chấp thuận thiết kế cổng, mã xác nhận qua kênh riêng và SmartCA sandbox ngày 27/11/2026. Phần mở rộng có namespace riêng. A/B 1.3.0 tiếp tục quy định quy trình hợp đồng và hồ sơ ký hiện có.

## Quy trình

```text
MAKER có quyền SIGN → chọn hợp đồng PREPARED và bên ký
  → nguồn được khóa theo contract, revision, artifact ID và SHA-256
  → kiểm tra đại diện đã duyệt và kênh giao lời mời đã xác nhận
  → tạo lời mời có hạn, có thể thu hồi

Đại diện doanh nghiệp → mở lời mời → nhập mã xác nhận từ kênh riêng
  → xem đúng PDF đã duyệt → chọn ký tay hoặc ký số đã cấu hình
  → tạo bằng chứng riêng → quét tệp → nộp hồ sơ ký

CHECKER độc lập → đối chiếu bằng chứng, nguồn và thẩm quyền
  → VERIFY_SIGNING theo quy trình hiện hành → lập lịch hiệu lực nếu đạt
```

Lời mời không thay cho quyết định về danh tính hoặc thẩm quyền. Với doanh nghiệp, một người liên hệ nhận thông báo chỉ được mời khi chứng minh được đó là đại diện cần ký hoặc người đã được ủy quyền và có kênh nhận riêng xác minh được. Trường hợp thiếu liên kết này dừng trước khi cung cấp PDF. Phía ngân hàng tiếp tục sử dụng phiên nội bộ và thẩm quyền đã xác minh.

## Ranh giới API dự kiến

| Operation ID đề xuất | Phương thức và đường dẫn dự kiến | Danh tính và phạm vi |
|---|---|---|
| `createContractSigningInvitation` | `POST /contracts/{id}/signing-invitations` | Phiên nội bộ và quyền `SIGN` hiện hành. Chọn đại diện và kênh đã xác minh. Request có ETag và khóa gửi lại. |
| `listContractSigningInvitations` | `GET /contracts/{id}/signing-invitations` | Quyền hiện hành trên hợp đồng. Trả trạng thái, bên ký và các mốc thời gian. |
| `revokeContractSigningInvitation` | `POST /contracts/{id}/signing-invitations/{inviteId}/commands` | Quyền quản lý lời mời trong phạm vi hợp đồng. Bắt buộc lý do và ETag lời mời. |
| `redeemSigningInvitation` | `POST /api/signing-portal/v1/exchange` | Token ngẫu nhiên và mã xác nhận giao riêng. Tạo phiên cổng ngắn hạn và CSRF. Không tạo tài khoản nhân viên. |
| `getPortalSigningRequest` | `GET /api/signing-portal/v1/request` | Phiên cổng, kiểm tra lại lời mời và nguồn mỗi lần. Trả thông tin giới hạn để người ký nhận biết tài liệu. |
| `getPortalSigningArtifact` | `GET /api/signing-portal/v1/artifact` | Trả private PDF theo ID và hash đã chốt, khi nguồn và quyền còn hợp lệ. |
| `submitPortalHandwriting` | `POST /api/signing-portal/v1/handwritten-evidence` | Phiên cổng và CSRF. Tiếp nhận vùng ký đã chuẩn hóa, Backend dựng bản sao từ nguồn đã kiểm, rồi đưa vào quét. |
| `getPortalDigitalSigningStatus` | `GET /api/signing-portal/v1/digital-signing` | Phiên cổng. Đọc trạng thái giao dịch đã lưu trong hệ thống. |
| `commandPortalDigitalSigning` | `POST /api/signing-portal/v1/digital-signing` | Phiên cổng và CSRF. `START` xác nhận đúng hash PDF và cần khóa chống gửi trùng. `REFRESH` đối soát giao dịch với SmartCA. |
| `getPortalSubmissionStatus` | `GET /api/signing-portal/v1/status` | Chỉ trả tiến độ tiếp nhận, trạng thái quét và kết quả xử lý có thể công bố cho người ký. |

Các đường dẫn dành cho nhân viên bắt đầu bằng `/api/v1`. Nhóm `signing-portal` dùng cookie và kiểm tra phiên riêng, chỉ có thể đọc đối tượng đã gắn với phiên. Bộ lọc của nhân viên vẫn bảo vệ những API hiện hành. Môi trường cổng sử dụng HTTPS, CSP, `Referrer-Policy: no-referrer` và `Cache-Control: no-store` cho trang và API chứa tài liệu hoặc thông tin lời mời. Chỉ cho phép CORS khi sau này có quyết định vận hành về origin riêng.

Đặc tả đã triển khai được duy trì trong [OpenAPI mở rộng](../../../contracts/signing-portal-openapi-v1.yaml).

Tách nguồn bằng chứng bên ngoài khỏi bản ghi người tải nội bộ. Backend ghi tác nhân cổng riêng. Không gán chữ ký doanh nghiệp cho `MAKER` đã mời. Chốt cách chuyển từ bản nộp ngoài sang `SIGNING_COPY` và manifest lưu giữ với các module Files, Signing, Privacy và Audit trước khi cấp cho người ngoài.

## Lời mời và quản lý phiên

- Đề xuất giá trị ban đầu cho sandbox là lời mời tối đa 24 giờ, tối đa 5 lần thử mã cho mỗi lời mời, phiên xem và ký tối đa 20 phút. Thời hạn phải ngắn hơn thời điểm nghiệp vụ chặn ký. Áp dụng giới hạn bổ sung theo nhóm nguồn truy cập và thử lại bất thường.
- Sinh token bằng CSPRNG. Chỉ lưu token hash và MAC của mã xác nhận với secret phía máy chủ. Link chỉ mang token trong fragment. Chỉ gửi token và mã qua hai kênh đã xác minh độc lập. Cổng xóa fragment khi tiếp nhận và giữ cookie `HttpOnly`, `Secure`, `SameSite` với phạm vi riêng.
- Chốt kỳ hạn tại Backend, khóa dòng khi đổi credential, thu hồi hoặc nộp. Một lời mời chỉ tạo một phiên được cấp quyền. Khi yêu cầu bị mất phản hồi, trả lại trạng thái an toàn theo khóa gửi lại hoặc cấp lại lời mời bằng thao tác riêng. Đồng bộ thu hồi với mọi phiên phụ thuộc. Sau khi nộp thành công, mã phiên chỉ có quyền theo dõi biên nhận của lần nộp đó.
- Không tái sử dụng chung mã gửi thông báo nghiệp vụ. Bản ghi phiên và lời mời giữ định danh giả danh, các hash ràng buộc, mục đích và mốc thời gian. Nhật ký không ghi token, OTP, link gửi thực tế, bytes chữ ký hay PDF.
- Từ chối khi nguồn PDF, điều kiện nghiệp vụ hoặc phạm vi hiện hành đổi. Xác thực lại trạng thái trước khi đọc tài liệu, khởi tạo ký và nhận bằng chứng. Khi có hiệu lực, hủy hoặc đổi nguồn, các lời mời còn mở bị vô hiệu hóa.

### Trạng thái hiển thị

```text
Ứng dụng nội bộ
  Hợp đồng → Lời mời ký → Xác nhận đại diện và hai kênh
    → Sao chép link và mã ở hai thao tác riêng → Theo dõi hoặc thu hồi

Cổng doanh nghiệp
  Lời mời + mã → Bản PDF đã duyệt → Vùng ký → Rà soát → Gửi
    → Đã tiếp nhận → Đang quét / Quét sạch / Cần liên hệ
```

Hiển thị rõ lần cấp mới và biên nhận gửi lại. Secrets chỉ hiển thị ngay sau lần cấp thành công, với thông tin nhắc giao qua hai kênh khác nhau. Nếu mất phản hồi cấp lời mời, tra cứu danh sách, thu hồi lời mời chưa giao rồi cấp mới. Không mở lại mã hoặc link sau khi đóng. Cổng cho biết lời mời không dùng được khi mã sai, hết hạn hoặc thu hồi mà không tiết lộ tài liệu. Trạng thái quét sạch chỉ biểu thị kết quả quét.

### Cấu hình cổng

- `CG_SIGNING_PORTAL_ENABLED` mặc định `false`. Khi bật, cấu hình `CG_SIGNING_PORTAL_SECRET` là secret ngẫu nhiên tối thiểu 32 byte mã hóa Base64 và `CG_SIGNING_PORTAL_ORIGIN` là HTTPS origin đầy đủ, gồm cổng nếu có, không chứa đường dẫn. Cất secret trong cấu hình riêng của môi trường.
- Backend yêu cầu servlet nhận yêu cầu HTTPS thực tế. Cấu hình hiện hành không tin cậy forwarded headers. Triển khai cổng qua TLS trực tiếp trên Backend hoặc thiết kế proxy tin cậy trước khi mở cổng trên mạng. Cổng trả cookie phiên riêng `/api/signing-portal/v1` và giao diện cổng dùng cùng origin với API.
- Lần cấp đầu trả link và mã cho nhân viên được giao. Nhân viên giao thủ công qua hai kênh đã xác minh. Việc dùng email/SMS tự động cần cấu hình dịch vụ và phê duyệt vận hành riêng.
- Trong môi trường phát triển HTTPS, đặt `CG_WEB_TLS_CERT` và `CG_WEB_TLS_KEY` trỏ tới cặp PEM của origin Vite, cùng `CG_WEB_API_HTTPS_ORIGIN` trỏ đến HTTPS origin Backend. Cấu hình TLS của API dùng `SERVER_SSL_CERTIFICATE` và `SERVER_SSL_CERTIFICATE_PRIVATE_KEY` theo Spring Boot. Cấp CA cho Node bằng `NODE_EXTRA_CA_CERTS` khi dùng CA nội bộ. Chứng thư phải khớp hostname của từng kết nối. `CG_SIGNING_PORTAL_ORIGIN` chứa đúng origin trình duyệt, ví dụ `https://localhost:5173`. [Vite HTTPS và proxy](https://vite.dev/config/server-options), [Thuộc tính SSL của Spring Boot](https://docs.spring.io/spring-boot/appendix/application-properties/).
- Demo Android nối cùng Wi-Fi có thể dùng `scripts/prepare-android-signing-demo.ps1 -LanAddress <IPv4-của-máy>`. Script tạo chứng chỉ ngắn hạn và `demo.env` trong hồ sơ người dùng Windows. Khi khởi chạy demo, nạp tệp này vào biến môi trường của Backend và Vite. Vite chỉ nghe trên địa chỉ LAN đã chọn khi có `CG_WEB_LAN_HOST`; Backend tiếp tục nghe trên loopback. Chuyển riêng `android-demo-ca.crt` sang Android và cài ở mục chứng chỉ CA. Máy demo cần cho phép Android truy cập cổng web qua mạng LAN.
- Khi chọn bằng chứng từ cổng để lập hồ sơ ký, giao diện điền thời điểm bên doanh nghiệp thực hiện lần nộp đã xác nhận. Backend kiểm lại chính xác mốc này, liên kết hợp đồng/phiên bản, hash nguồn và sự kiện nộp. Bản ký và thời điểm ký phía ngân hàng vẫn do người lập ghi nhận từ bằng chứng. Kiểm soát viên xác minh theo quy trình hiện có.

## SmartCA app sandbox

VNPT cung cấp luồng ký hash và tra cứu giao dịch. Người giữ chứng thư xác nhận trên ứng dụng của nhà cung cấp. Phiên bản API và bộ thông tin tích hợp phải do cổng nhà phát triển cấp cho sandbox. [Hướng dẫn tích hợp API](https://doitac-smartca.vnpt.vn/help/document/Tai_lieu_tich_hop_smartca_v4.1.pdf), [Quy trình onboarding SmartCA](https://doitac-smartca.vnpt.vn/tich-hop-ky-so).

1. Chốt người ký, số sê-ri chứng thư, fingerprint khóa và nguồn PDF. Lấy chain tham khảo bằng `get_certificate`. Dùng kho gốc tin cậy do đơn vị vận hành cung cấp. Chứng thư gốc trong phản hồi của nhà cung cấp không tự được thêm vào kho tin cậy.
2. Tạo PDF chờ ký với vùng CMS riêng, tính hash đúng của dữ liệu cần ký theo hồ sơ kỹ thuật được CA xác nhận. Lưu ràng buộc nguồn thực tế, PDF chờ ký, bên ký, `transaction_id`, tài liệu và phiên. Giá trị ký PDF và SHA-256 của artifact là hai trường khác nhau.
3. Gửi `v1/signatures/sign` bằng credential sandbox, sử dụng xác nhận trên app. Khi lần gửi có kết quả không chắc chắn, đối soát trạng thái giao dịch cũ trước khi cho phép tạo yêu cầu khác. Không suy luận đã ký từ HTTP 200 của lệnh khởi tạo.
4. `POST v1/signatures/sign/{tranId}/status` là nguồn lấy kết quả chủ động. Nếu bổ sung webhook, chỉ dùng để yêu cầu kiểm tra lại, chịu giới hạn tần suất và không làm thay đổi trạng thái trực tiếp. Chốt trước cách nhà cung cấp trả `transaction_id` và cách phân biệt đang chờ, hết hạn, từ chối và hoàn tất.
5. Đối chiếu giao dịch, tài liệu và chứng thư đã chốt. Ghép CMS đúng hồ sơ nhận được từ CA. Kiểm tra chữ ký với bytes đã chốt, tin cậy, thu hồi, dấu thời gian, mức bao phủ phiên bản PDF và tính toàn vẹn nguồn. File PASS kỹ thuật vẫn phải đi qua quét và quy trình xác minh độc lập thẩm quyền.

Thông tin cần cấp để xác nhận hoạt động gồm tài khoản nhà phát triển, URL sandbox thật, mã đối tác và secret qua cấu hình vận hành, chứng thư kiểm chứng của từng bên, kho gốc tin cậy và kết quả mẫu của nhà cung cấp. Đây là đầu vào tích hợp. Chỉ dùng file mô phỏng và danh tính sandbox khi được duyệt chạy.

### Phần SmartCA đã có trong mã nguồn

- Gateway Java chỉ cho phép địa chỉ UAT `https://rmgateway.vnptit.vn`. Có thao tác tra cứu chứng thư, khởi tạo giao dịch ký hash, tra cứu kết quả theo `tran_code` và kiểm tra chữ ký RSA/SHA-256 trả về với khoá đã chốt. Giao dịch chưa rõ kết quả được giữ riêng với giao dịch nhận kết quả.
- Bộ xử lý PDF chuẩn bị phiên bản tăng dần với vùng ký cố định, giữ nguyên byte của artifact đã duyệt, tính hai digest cho byte PDF và thuộc tính CMS. Bộ ghép dùng chứng thư đã chốt và kiểm lại chữ ký bao rời trước khi trả bản PDF ứng viên. [PDFBox External Signing](https://github.com/apache/pdfbox/blob/3.0.6/pdfbox/src/main/java/org/apache/pdfbox/pdmodel/PDDocument.java), [Bouncy Castle CMS](https://downloads.bouncycastle.org/java/docs/bcpkix-jdk18on-javadoc/org/bouncycastle/cms/CMSSignedDataGenerator.html).
- Cổng hiển thị lựa chọn SmartCA khi cấu hình UAT đầy đủ và lời mời có ánh xạ chứng thư. Backend lưu giao dịch trước khi gọi nhà cung cấp, điều tiết tra cứu, khóa nộp ký tay khi giao dịch còn chờ và giữ trạng thái chưa rõ khi phản hồi mơ hồ. Khi chưa nhận được `tran_code`, cần đối soát theo mã giao dịch đối tác với VNPT. Tắt/mở ứng dụng không gửi lại yêu cầu mới.
- Backend kiểm tra chuỗi PKIX từ kho gốc riêng, CRL toàn phần còn hiệu lực cho từng chứng thư, dấu thời gian RFC 3161 gắn với đúng chữ ký và PDF CMS sau khi ghép. Kết quả qua kiểm tra mới được ghi bằng chứng, đưa vào quét và chuyển cho kiểm soát viên. Trang ký cung cấp trạng thái tiếp nhận, kết quả quét và nhắc người dùng xác nhận trên app SmartCA.
- Biến cấu hình server gồm `CG_SMARTCA_SANDBOX_ENABLED`, `CG_SMARTCA_SANDBOX_ORIGIN`, `CG_SMARTCA_SANDBOX_PARTNER_ID`, `CG_SMARTCA_SANDBOX_PARTNER_PASSWORD`, `CG_SMARTCA_SANDBOX_ENROLLMENT_FILE`, `CG_SMARTCA_SANDBOX_TRUST_ROOTS` và `CG_SMARTCA_SANDBOX_CRLS`. Mặc định tắt. Hai file tin cậy chứa chứng thư gốc và CRL của môi trường UAT. File JSON ánh xạ từ UUID lời mời đến object gồm `contractId`, `artifactHash`, `subscriberId`, `certificateSerial`, `publicKeySha256`. Chỉ nhập ánh xạ sau khi đã xác nhận danh tính người nhận với chứng thư thử. Ba đường dẫn trỏ tới tệp riêng của tiến trình Backend. Không đưa chúng hoặc secret vào Git.

Hiện chưa có kết quả giao dịch UAT để xác nhận VNPT trả `timestamp_signature` theo RFC 3161 và `signature_value` theo RSA/SHA-256 prehash như hợp đồng kỹ thuật ứng viên. Nếu nhà cung cấp trả định dạng khác hoặc thiếu dữ liệu xác thực, hệ thống giữ kết quả ở trạng thái cần đối soát. [Tài liệu cụ thể của nhà cung cấp](https://doitac-smartca.vnpt.vn/help/document/Tai_lieu_tich_hop_smartca_v4.1.pdf).

## Bằng chứng và các trường hợp cần nghiệm thu riêng

- Thử tối thiểu trường hợp hết hạn, dùng lại, thu hồi, đổi nguồn PDF, đổi thẩm quyền, giao mã sai, hai người nộp cùng lúc và gửi lại sau mất phản hồi. Kiểm tra phiên cổng không thể truy cập bất kỳ API nhân viên nào.
- Phân biệt được trạng thái nhận yêu cầu, chờ người ký, nhận kết quả, từ chối, không rõ kết quả, lỗi chữ ký và lỗi quét. Đối soát `transaction_id` và file hash sau khi tiến trình khởi động lại. Một yêu cầu thành công chỉ sinh một bản bằng chứng có thể sử dụng.
- Chặn PDF khác nguồn, chữ ký bị hỏng, chữ ký trên phiên bản cũ, root không tin cậy, revocation chưa xác định và thẩm quyền không còn hợp lệ ở thời điểm cần kiểm tra. Lưu kết quả cuối theo phiên bản cụ thể. Chỉ tiến hành nghiệp vụ hiệu lực từ quyết định xác minh theo A/B.

Căn cứ rà soát pháp lý cho đội phụ trách gồm quy định giao dịch điện tử, dịch vụ tin cậy và bảo vệ dữ liệu cá nhân. Cần xác nhận kết luận áp dụng với loại hợp đồng và chính sách lưu trữ thực tế. [Văn bản hợp nhất 154/2026/VBHN-LQ-VPQH](https://vanban.chinhphu.vn/?docid=219870&pageid=27160), [Nghị định 23/2025/NĐ-CP](https://vanban.chinhphu.vn/?classid=1&docid=212829&pageid=27160), [Luật 91/2025/QH15](https://vanban.chinhphu.vn/?classid=1&docid=214590&orggroupid=1&pageid=27160).
