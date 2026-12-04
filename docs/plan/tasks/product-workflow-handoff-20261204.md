---
id: product-workflow-handoff-20261204
scope: Bàn giao quy trình ngân hàng trên giao diện nhân viên và chuẩn bị nghiệm thu
status: ready
depends-on: []
---

# Bàn giao quy trình quản trị hợp đồng ngày 04/12/2026

Nhân viên ngân hàng cần đi từ khách hàng, hợp đồng và công việc được giao tới đúng chứng từ, người quyết định và kết quả đã ghi sổ. Kế hoạch dưới đây mô tả phần cần nối tiếp trên cây mã hiện tại. Các tiêu chí là kết quả cần quan sát khi nghiệm thu. Trạng thái thực hiện kiểm thử thuộc đợt riêng của chủ dự án.

Quy tắc nghiệp vụ và phân quyền lấy từ [đặc tả A, đặc biệt §12](../../Final_Project_Specification.md). Hình thức yêu cầu, phản hồi và lỗi lấy từ [hợp đồng B](../../FE_BE_Shared_Development_Contract.md), [OpenAPI nội bộ](../../../contracts/openapi-v1.json) và [OpenAPI cổng doanh nghiệp](../../../contracts/signing-portal-openapi-v1.yaml). Tên như `listPartys` và `listPolicys` giữ nguyên theo OpenAPI.

| Đợt | Ưu tiên | Phụ thuộc để bàn giao | Người sử dụng chính |
|---|---|---|---|
| 1. Hồ sơ khách hàng và liên hệ | P0 | Quyền phiên, chi nhánh, phân công hiện hữu | Quản trị, người lập, kiểm soát viên |
| 2. Nghĩa vụ và sự cố | P0 | Hợp đồng, thông báo và tệp hiện hữu. Có thể triển khai song song đợt 1 | Người lập, kiểm soát viên, quản lý |
| 3. Thay đổi hợp đồng | P0 | Vòng duyệt, gói ký, Notice hiện hữu. Dùng đợt 1 khi cần đổi liên hệ nhận Notice | Người lập, kiểm soát viên, quản lý |
| 4. Kiểm soát dịch vụ và thanh lý | P0 | Đợt 2 cho sự cố và CLOSEOUT. Dùng dữ liệu đợt 3 khi chấm dứt hợp đồng có thay đổi chờ hiệu lực | Vận hành, kiểm soát viên, quản lý |
| 5. Yêu cầu dữ liệu cá nhân | P1 | Đợt 1 cho sửa liên hệ. Dùng đợt 4 khi hồ sơ xử lý dựa trên thanh lý đã hoàn tất | Người lập, cán bộ dữ liệu độc lập |
| 6. Mô phỏng chính sách | P1 | Policy Studio hiện hữu. Triển khai độc lập các đợt 1–5 | Tác giả và người duyệt chính sách |
| 7. Công việc nền, tra soát và khôi phục | P1 | Có thể làm màn hình sớm. Hoàn tất liên kết khi màn hình hồ sơ nguồn tương ứng có mặt | Người phụ trách hồ sơ, vận hành, kiểm toán |
| 8. Trợ lý tra cứu và OCR | P2 | Mỗi đường dẫn cần có màn hình đích và bộ lọc đúng quyền | Nhân viên nghiệp vụ |
| 9. Nghiệm thu của chủ dự án | Sau triển khai | Theo đúng phiên bản và các đợt thực sự bàn giao | Chủ dự án cùng đại diện từng vai trò |

**Quy ước dùng chung.** Danh sách dùng bộ lọc và cursor trên máy chủ. Lệnh hiển thị theo `allowedActions` và `blockedActions`, kèm lý do khóa của máy chủ. Khi API yêu cầu, gửi ETag hiện tại và `Idempotency-Key` cho đúng ý định. Khi mất phản hồi, giữ khóa và nội dung nếu người dùng gửi lại cùng thao tác. Khi nhận 412, tải lại bản ghi và để người dùng xét lại khác biệt trước khi gửi ý định mới. Khi mất phiên hoặc mất quyền, dừng thao tác và xóa dữ liệu cũ khỏi màn hình theo phạm vi mới. Sau thành công, tải lại chi tiết, hàng đợi và số liệu liên quan. Tiêu chí chung của từng đợt gồm thao tác bằng bàn phím, trạng thái tải/rỗng/lỗi riêng và khả năng đọc ở mức phóng to 200%.

## 1. Khách hàng doanh nghiệp và liên hệ nhận thông báo

1. Bổ sung danh bạ pháp nhân cho BANK_ADMIN bằng `listPartys`, `getParty`, `createParty`, `updateParty`. Phân biệt pháp nhân dùng chung với quan hệ phục vụ tại chi nhánh. Admin liên kết đúng pháp nhân theo mã số thuế, chọn chi nhánh và người lập qua `listRelationships`, `getRelationship`, `createRelationship`, `updateRelationship`.
2. Từ quan hệ được giao, người lập so sánh liên hệ đã xác nhận với thông tin đề xuất, nhập lý do và gửi `createContactRequest` cùng `expectedRelationshipVersion`. Bổ sung danh sách và chi tiết bằng `listContactRequests`, `getContactRequest`. CHECKER độc lập xem nguồn và chọn APPROVE hoặc REJECT qua `commandContactRequest`.
3. Cho phép mở hồ sơ và hợp đồng của quan hệ bằng bộ lọc `relationshipId` của `listDossiers`, `listContracts`. Liên kết người nhận trong Notice với phiên bản liên hệ mà Notice đã chụp.

**Nghiệm thu.** Trùng mã số thuế dẫn admin tới pháp nhân hiện có. Cùng pháp nhân có thể có quan hệ ở chi nhánh khác. Người lập chỉ tra được quan hệ được giao. Sửa thông tin và phân công có lý do. Sau duyệt, liên hệ mới có phiên bản mới, còn Notice đã phát hành hiển thị người nhận ban đầu.

**Khi có lỗi.** Nếu quan hệ đã đổi từ lúc đề xuất, hiển thị thông tin hiện tại và cho lập yêu cầu mới. Người đóng góp bị chặn khi tự duyệt. Yêu cầu bị từ chối giữ lại lý do và liên hệ đang dùng. **Phạm vi mã và API.** Mở rộng customer trong web, dùng lại bộ chọn quan hệ ở màn hình hồ sơ và các API customer hiện có. Quan hệ cập nhật phân công hoặc trạng thái qua PUT. Thay liên hệ đã xác nhận đi qua ContactRequest.

## 2. Nghĩa vụ, vi phạm hạn và khiếu nại

1. Mở danh sách đầy đủ bằng `listObligations` từ hợp đồng và từ hộp việc. Hiển thị loại nghĩa vụ, căn cứ, hạn gốc, hạn hiện tại, lịch sử đổi hạn, lần vi phạm và người phụ trách từ `getObligation`. Tận dụng liên kết chi tiết hiện có trong WorkInbox.
2. Qua `commandObligation`, người lập nộp chứng từ hoặc yêu cầu gia hạn/miễn. Kiểm soát viên độc lập chấp nhận hoặc trả bổ sung. Quản lý quyết định ngoại lệ với bằng chứng phù hợp loại căn cứ. Dùng `uploadFile`, `getFile` đúng đối tượng. Với NOTICE_ACK, mở Notice để ghi và duyệt ứng viên xác nhận bằng `commandNotice`. Tách SUPERSEDE/CANCEL_INAPPLICABLE thành lựa chọn có lý do theo loại nghĩa vụ đủ điều kiện.
3. Gắn `listIncidents`, `createIncident`, `getIncident`, `commandIncident` vào hợp đồng. Ghi thời điểm tiếp nhận, chứng từ nguồn, hạn bên ngoài và căn cứ nếu áp dụng. CHECKER xác minh mốc kích hoạt. Liên kết nghĩa vụ khắc phục phát sinh. Người lập nộp phương án giải quyết, kiểm soát viên xét RESOLVE rồi CLOSE. Hiển thị riêng xác nhận bên ngoài của khiếu nại thanh toán.

**Nghiệm thu.** Từ khiếu nại có thể theo dõi tới nghĩa vụ, tài liệu và kết luận độc lập. Gia hạn sau quá hạn giữ lại lần vi phạm trước. Rà soát kỳ hạn ghi nhận lựa chọn gia hạn, từ chối hoặc lập hợp đồng mới. Việc thay đổi hiệu lực đi qua đợt 3.

**Khi có lỗi.** Chỉ ra căn cứ cấm miễn/gia hạn với STATUTORY_EXTERNAL, chứng từ song phương còn thiếu với CONTRACTUAL và sự cố/nghĩa vụ đang chặn thanh lý. Hồ sơ được trả bổ sung giữ các mốc tiếp nhận. **Phạm vi mã và API.** Bổ sung không gian nghĩa vụ/sự cố trong web và nối WorkInbox. Dùng ba operation nghĩa vụ và bốn operation sự cố trên. Nghĩa vụ do nghiệp vụ nguồn sinh ra.

## 3. Phụ lục, gia hạn và biểu phí

1. Từ hợp đồng, hiển thị phiên bản đang áp dụng và lịch sử qua `getContract`, `listContractVersions`. Thêm danh sách, trình lập và so sánh điều khoản gốc/hiện hành/đề nghị bằng `listChanges`, `getChange`, `createChange`, `updateChange`. Phân biệt AMENDMENT, RENEWAL và TARIFF_NOTICE. Cho thấy ngày hiệu lực cùng phiên bản nguồn dùng khi lập.
2. Nộp qua `commandChange`. Tái sử dụng `getReviewerOptions`, `listRounds`, `getRound`, `getRoundSnapshot`, `commandRound` cho đích CHANGE. Sau duyệt, phụ lục thỏa thuận và gia hạn dùng `createSigningPacket`, `listSigningPackets`, `getSigningPacket`, `commandSigningPacket` đúng đích CHANGE. Biểu phí dùng Notice liên kết qua `createNotice`, `getNotice`, `commandNotice` với người nhận đã chốt, chứng từ gửi/nhận và điều kiện thời hạn theo nguồn.
3. Khi READY, cho COMMIT với phiên bản hợp đồng và lịch dự kiến. Hiển thị lịch đang chiếm chỗ và phiên bản áp dụng thực tế. Nếu muốn hủy thay đổi đã lên lịch, mở yêu cầu hủy của người lập và quyết định độc lập của quản lý.

**Nghiệm thu.** Người dùng phân biệt ngày dự kiến, đã lên lịch và đã áp dụng. Từ mỗi thay đổi mở đúng bản đã duyệt, gói ký hoặc thông báo và phiên bản kết quả. Khi hủy lịch vẫn xem được Notice đã phát và căn cứ hủy.

**Khi có lỗi.** Hiển thị BASE_CONFLICT/SCHEDULE_CONFLICT cùng nguồn hiện hành. REBASE cần người lập xác nhận thay đổi và nộp duyệt lại. Chặn hoặc giải thích khi vị trí lịch đã có người dùng, quá mốc hiệu lực, dữ liệu ký trễ hoặc thông báo thiếu thời hạn. **Phạm vi mã và API.** Thêm giao diện Change, tái sử dụng approvals, signing-packets, notices. OpenAPI chính đã có những thao tác này. Cổng ký bên ngoài hiện mang phạm vi CONTRACT. Nếu muốn khách hàng ký trực tiếp một CHANGE qua cổng, lập đề xuất API riêng cho đích, quyền, hiện vật và biên nhận trước khi đưa vào phạm vi.

## 4. Điều khiển dịch vụ, hủy trước hiệu lực và thanh lý

1. Từ hợp đồng, mở `listControlRequests`, `getControlRequest`, `createControlRequest`, `commandControlRequest`. Hiển thị trạng thái pháp lý và trạng thái vận hành riêng. ACTIVATE/RESUME qua L1, TERMINATE qua L1 rồi L2, SUSPEND/STOP đi luồng REQUESTED. Dùng lại các operation vòng duyệt ở đợt 3 cho đích CONTROL_REQUEST.
2. Màn hình CONFIRM thu nhận chứng từ dịch vụ, thời điểm quan sát và người xác nhận độc lập. Với TERMINATE, hiển thị căn cứ chấm dứt, ngày hiệu lực và bằng chứng dừng/chưa khởi chạy. Khi hết hạn mà dịch vụ còn chạy, liên kết STOP đang chờ. Từ thanh lý, liên kết sự cố, nghĩa vụ và STOP/TERMINATE đã xác nhận trước khi duyệt CLOSEOUT.
3. Hoàn thiện hủy trước hiệu lực trên `commandContract`. Backend tính cả lần doanh nghiệp đã nộp qua cổng trước lúc người lập tạo gói. Giao diện hiện chỉ kiểm tra `signingPacketId` khi bắt tệp. Đối chiếu trạng thái lời mời nếu người dùng được phép `listContractSigningInvitations`. Cho CHECKER chuẩn bị chứng từ hủy và chọn lại tệp nếu máy chủ yêu cầu sau khi trạng thái đã đổi.

**Nghiệm thu.** Phê duyệt điều khiển và xác nhận đã thực hiện là hai bước riêng. Khi xác nhận dừng/chấm dứt thành công, hồ sơ hiển thị bằng chứng, thời điểm ghi nhận và nghĩa vụ thanh lý đúng một lần. Hủy hợp đồng đã có bản nộp qua cổng yêu cầu đúng người độc lập và tệp bằng chứng, kể cả khi chưa có gói ký.

**Khi có lỗi.** Mở sự cố đang chặn RESUME. Nếu ngày chấm dứt ngoài khoảng cho phép, hiển thị trạng thái và lý do để tạo lại yêu cầu với nguồn mới. Giữ thanh lý ở trạng thái đang xử lý nếu thiếu xác nhận dừng hoặc còn nghĩa vụ. **Phạm vi mã và API.** Thêm giao diện control, nối hợp đồng, sự cố và nghĩa vụ. Nếu các vai trò được hủy thiếu dữ liệu để nhận biết chính xác yêu cầu chứng từ, đề xuất bổ sung cờ chỉ đọc do BE tính vào Contract hoặc mô tả điều kiện của lệnh. Rà projection, OpenAPI, A/B, fixture và kiểu FE rồi mới dùng cờ. Trong thời gian đó, giữ cảnh báo, cho đính kèm bằng chứng và hiển thị quyết định thực từ BE.

## 5. Quyền riêng tư và yêu cầu dữ liệu

1. Tạo hàng đợi theo `listDataRequests`, chi tiết qua `getDataRequest`. Người lập/chuyên viên dữ liệu tạo ACCESS, CORRECTION hoặc ERASURE bằng `createDataRequest`, nêu đối tượng, mục đích và danh sách bản ghi có quyền.
2. Với `commandDataRequest`, cán bộ dữ liệu độc lập START_REVIEW, REJECT hoặc DECIDE. Hiển thị từng bản ghi, phiên bản, hành động, căn cứ, tệp thay thế và hold. Bản sao đã che dùng tệp CLEAN trên chính DataRequest. Sửa liên hệ hiện hành gắn với ContactRequest đã duyệt ở đợt 1. Cho xem bản được phép qua `getFile`, `downloadFile`.
3. Hiển thị hiệu ứng của ALLOW/PARTIAL, DEFER/REFUSE. Trước EXECUTE, đối chiếu manifest đã duyệt, hash và phiên bản. Theo dõi `listJobs`, `getJob` của DATA_DISPOSITION. PLACE_HOLD/RELEASE_HOLD hiển thị người đặt/gỡ và phạm vi hồ sơ.

**Nghiệm thu.** Sau khi máy chủ nhận EXECUTE, giao diện vẫn hiển thị DECIDED trong thời gian chờ. Chỉ hiển thị EXECUTED khi máy chủ hoàn tất mọi bản ghi. Có thể truy ngược kết quả về quyết định, phiên bản và người xác nhận trong quyền được cấp.

**Khi có lỗi.** Phân biệt tự quyết định, bản ghi đổi phiên bản, thiếu bản sao an toàn, HOLD_ACTIVE, DISPOSITION_COMMITTED và job thất bại. Tệp đã xử lý xóa hiển thị metadata giới hạn. **Phạm vi mã và API.** Thêm giao diện privacy, dùng lại bộ chọn tệp và theo dõi job ở đợt 7. OpenAPI có đủ bốn operation DataRequest. Nếu cần thao tác mới ngoài danh sách hữu hạn của manifest, mở thay đổi A/B riêng.

## 6. Mô phỏng chính sách và lịch công bố

1. Nối Policy Studio với `simulatePolicy`. FACTS nhận bảy trường của FactVector gồm terms, representation, documents, contributorIds, candidateL1Id, candidateL2Id và mandatoryChecks. Dùng dữ liệu giả lập có thể xem/sửa, hiển thị tuyến duyệt, quy tắc, căn cứ và factsHash từ phản hồi. REGRESSION hiển thị kết quả bộ ca và phiên bản corpus.
2. Phân biệt nút mô phỏng với lệnh RUN_REGRESSION ghi báo cáo qua `commandPolicy`. Đặt kết quả cạnh cấu hình hiện hành/đề nghị lấy từ `listPolicys`, `getPolicy`. Cho thấy hash, báo cáo dùng cho REQUEST_PUBLICATION, ngày áp dụng và người duyệt độc lập.

**Nghiệm thu.** Tác giả giải thích được vì sao mức phí hoặc giấy tờ dẫn tới tuyến duyệt cụ thể. Mô phỏng có thể chạy lại với dữ liệu khác. Chỉ báo cáo đã lưu đúng cấu hình mới được tham chiếu khi xin công bố.

**Khi có lỗi.** Giữ dữ liệu nhập khi điều kiện sai và chỉ đúng trường lỗi. Khi thay đổi config, báo cáo cũ được đánh dấu cần chạy lại. Hiển thị lý do khi thiếu quyền, tự phê duyệt hoặc lịch tương lai bị chiếm. **Phạm vi mã và API.** Mở rộng `features/policies` bằng hai mode có sẵn. Tránh yêu cầu quyền đọc hồ sơ khách hàng chỉ để xây một bộ dữ liệu mô phỏng.

## 7. Công việc nền, kiểm toán và khôi phục vận hành

1. Thêm danh sách công việc qua `listJobs`, lọc theo hồ sơ nguồn và trạng thái, mở `getJob`. Trình bày loại, số lần thử, lỗi cuối, lần thử tới và hồ sơ liên quan. Khi có quyền, cho RETRY bằng `commandJob` kèm lý do. Trường hợp quét tệp qua `commandFile` và gửi lại Notice qua `commandNotice` phải dùng đúng thẩm quyền đối với nguồn.
2. Hoàn thiện màn hình audit hiện hữu. Dùng `listAuditEvents` với chi nhánh, mốc thời gian, nguồn, người thực hiện và hành động theo OpenAPI. Hiển thị traceId để tra soát một sự kiện. `exportAuditCsv` áp dụng cùng bộ lọc máy chủ, yêu cầu EXPORT và giữ dữ liệu đã che. Khi vượt 1.000 dòng, hướng người dùng thu hẹp bộ lọc.
3. Bàn giao cho vận hành cấu hình worker, dấu hiệu phát hiện và người tiếp nhận từng lỗi. Sao lưu PostgreSQL và kho tệp cùng mốc nhất quán. Đối chiếu nguồn, migration, phiên bản, hash và quyền sở hữu đường dẫn theo runbook. Đưa diễn tập khôi phục trên môi trường tách biệt vào đợt 9. [Runbook khôi phục](../backend-recovery-runbook.md)

**Nghiệm thu.** Từ job PDF/quét/thông báo/hiệu lực/xử lý dữ liệu mở được hồ sơ có quyền hoặc lý do không truy cập. RETRY xác nhận đưa vào hàng đợi. Chờ kết quả thành công/thất bại sau đó và giữ cùng danh tính tác vụ. Phân biệt mất byte, tệp DISPOSED hợp lệ và lỗi dịch vụ quét.

**Khi có lỗi.** Giữ nguồn và lỗi cuối cho vận hành nếu hết số lần thử, scope bị thu hồi hoặc dữ liệu không toàn vẹn. Hồ sơ nhạy cảm và CSV tuân projection quyền hiện hành. **Phạm vi mã và API.** Mở rộng giao diện audit, bổ sung giao diện jobs bên cạnh liên kết hồ sơ nguồn. OpenAPI hiện hỗ trợ đọc traceId trong kết quả. Tra cứu toàn máy chủ theo traceId nếu cần sẽ phải bổ sung bộ lọc chính thức cho API danh sách/xuất và đồng bộ quyền.

## 8. Trợ lý tra cứu, OCR và hỗ trợ đọc tài liệu

1. Duy trì năm nhóm tra cứu MiniLM hiện hữu. Một gợi ý đã được người dùng chọn mới mở bộ lọc nghiệp vụ. Dùng `getDashboard`, `listContracts`, `listRounds`, `listObligations`, `listNotices`. Với nghĩa vụ, mở tiếp màn hình xử lý của đợt 2. Nếu bổ sung một nhóm về sự cố hoặc kiểm soát, định nghĩa câu hỏi, bộ lọc API, màn hình đích và quyền đọc trước khi thêm nhãn.
2. OCR hiển thị trường, đoạn nguồn và lựa chọn của người lập trước khi điền vào nháp. Người dùng sửa được kết quả rồi lưu qua thao tác hồ sơ hiện hữu. So PDF/nét ký hiển thị bản được chọn, vùng/trang và giới hạn dữ liệu. Quyết định xác minh vẫn thuộc kiểm soát viên có quyền.

**Nghiệm thu.** Lựa chọn cùng bộ lọc bằng tay và qua gợi ý dẫn tới cùng danh sách. Khi mô hình tắt, thiếu tài nguyên, câu hỏi ngoài phạm vi hoặc PDF khó đọc, người dùng vẫn tra cứu/nhập tay. Khi đổi phiên, kết quả trước được dọn theo scope.

**Khi có lỗi.** Hiển thị “không đủ dữ liệu” cho OCR hoặc so sánh không đáng tin. Dữ liệu tài liệu xử lý cục bộ theo thiết kế hiện hành. **Phạm vi mã và API.** WorkInbox, OCR, so sánh PDF và chữ ký. Các bước trên dùng API đọc và thao tác lưu nháp hiện hữu. Đề xuất riêng nếu muốn gửi dữ liệu sang dịch vụ AI bên ngoài hoặc cho AI thực hiện lệnh nghiệp vụ. [Phạm vi số hóa](../digital-contract-workflows.md)

## 9. Hồ sơ nghiệm thu dành cho chủ dự án

Gắn mỗi đợt đã bàn giao với bản sửa nguồn, phiên bản API, điều kiện môi trường, vai trò và dữ liệu giả lập. Trong đợt kiểm thử sau, chủ dự án chọn môi trường và người thực hiện, ghi kết quả thực tế, thời gian, mã lỗi, traceId và artifact đã che. Đánh dấu riêng ca đã chạy, thất bại, bị chặn và chưa chạy. Dùng [danh mục kịch bản](../../../contracts/scenarios-v1.json), [ma trận nghiệm thu](../backend-acceptance-matrix.md) và [kế hoạch xác minh](../backend-verification-plan.md).

| Nhóm cần chứng kiến | Hành trình và bằng chứng kết quả |
|---|---|
| Khách hàng → hồ sơ → ký | S051, S052, S059, S026 cho trùng khách hàng, cạnh tranh cập nhật, bảo toàn người nhận. S007, S010, S013, S016, S017 cho ảnh chụp hồ sơ, tệp, xác minh và hạn. Bổ sung tình huống cổng đã nhận bản ký trước gói ký, rồi hủy bằng đúng vai trò và chứng từ. |
| Thay đổi và vận hành | S019–S025 cho lịch thay đổi, conflict và thông báo. S030–S036, S057 cho tạm dừng, khắc phục, khiếu nại, chấm dứt và thanh lý. Ghi cả trạng thái hợp đồng lẫn dịch vụ sau mỗi quyết định. |
| Chính sách, dữ liệu, vận hành và audit | S027, S028, S063 cho công bố độc lập và báo cáo. Thêm hai mode mô phỏng chỉ đọc. S037–S045, S050, S056, S062 cho quyền, hold, job và replay. Ghi nhận job kết thúc, bản ghi cuối, bản sao/tombstone và CSV trong đúng scope. |
| Trợ lý và các phụ thuộc bên ngoài | So sánh điều hướng thủ công và có trợ lý, OCR có nguồn và tình huống thiếu mô hình. Nếu nằm trong phạm vi của đợt nghiệm thu, ghi riêng kết quả thực của SmartCA sandbox, SMTP và khôi phục DB cùng tệp. Mỗi cấu hình thiếu được ghi là phụ thuộc cụ thể. |

**Tiêu chí bàn giao.** Mỗi lỗi nối về thao tác, hồ sơ nguồn và người phụ trách. Chủ dự án có thể đối chiếu kết quả API với màn hình, chứng từ, lịch sử và quyền của đúng người tại thời điểm thực hiện. Đợt này sử dụng các operation đã nêu và các kịch bản bổ sung của cổng theo API riêng.
