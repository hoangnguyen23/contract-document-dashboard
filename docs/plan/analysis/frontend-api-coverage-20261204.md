# Độ phủ API của giao diện ngày 04/12/2026

Giao diện có đường gọi tới **41/85 operation của API chính** và **10/10 operation của đặc tả cổng ký**. Trong API chính, 15 operation hiện chỉ phục vụ một phần quy trình. Hai hàm đọc lịch sử phiên bản hợp đồng và chi tiết quan hệ khách hàng đã có trong adapter nhưng chưa được giao diện sử dụng.

| Đặc tả | UI gọi | Một phần | Chỉ adapter | Chưa gọi | Tổng |
|---|---:|---:|---:|---:|---:|
| API chính | 26 | 15 | 2 | 42 | 85 |
| Cổng ký, gồm 3 operation cho nhân viên và 7 cho người ký | 10 | 0 | 0 | 0 | 10 |
| **Cộng** | **36** | **15** | **2** | **42** | **95** |

## Phạm vi và cách đọc

Đối chiếu tĩnh mã sản phẩm trong [ứng dụng web](../../../apps/web/src) với [OpenAPI chính](../../../contracts/openapi-v1.json) và [OpenAPI cổng ký](../../../contracts/signing-portal-openapi-v1.yaml). Mỗi cặp phương thức và đường dẫn có `operationId` được tính một lần. Giữ nguyên tên gốc như `listBranchs`, `listPartys` và `listPolicys`. Các đường dẫn trong bảng API chính dùng tiền tố `/api/v1`.

- **UI gọi** có thể lần từ trang, nút hoặc hook đang được UI sử dụng tới request tương ứng. Việc thiếu bộ lọc tùy chọn hoặc chỉ hiển thị một số trường trên màn hình danh sách không tự động làm giảm mức này.
- **Một phần** có request thật trong mã giao diện nhưng chỉ mở cho một loại đối tượng, một bước nghiệp vụ, hoặc một tập lệnh/giá trị bị giới hạn cụ thể. Mỗi dòng nêu giới hạn được quan sát.
- **Chỉ adapter** có hàm bao HTTP cho operation nhưng chưa tìm thấy nơi gọi từ giao diện.
- **Chưa gọi** chưa tìm thấy lời gọi trong mã sản phẩm sau khi kiểm tra adapter chung, lời gọi trực tiếp và URL ghép động. Các tham chiếu ở những dòng này dẫn đến màn hình liên quan hoặc danh sách route đã kiểm tra.

Các số trên mô tả đường gọi trong mã. Báo cáo chưa xác nhận kết quả khi chạy với phân quyền, dữ liệu, nhà cung cấp SmartCA hoặc cấu hình triển khai thực tế.

## 85 operation của API chính

### Phiên, danh tính và khách hàng (23)

| Operation ID | HTTP | Mức độ | Hành vi hoặc giới hạn | Bằng chứng |
|---|---|---|---|---|
| `listBranchs` | `GET /branches` | UI gọi | Trang chi nhánh tải danh sách có phân trang. | [BranchesPage L22](../../../apps/web/src/features/identity/BranchesPage.tsx#L22) |
| `createBranch` | `POST /branches` | Chưa gọi | Trang chi nhánh có danh sách. Chưa có lời gọi riêng cho thao tác này. | [BranchesPage L22](../../../apps/web/src/features/identity/BranchesPage.tsx#L22) |
| `getBranch` | `GET /branches/{id}` | Chưa gọi | Trang chi nhánh có danh sách. Chưa có lời gọi riêng cho thao tác này. | [BranchesPage L22](../../../apps/web/src/features/identity/BranchesPage.tsx#L22) |
| `updateBranch` | `PUT /branches/{id}` | Chưa gọi | Trang chi nhánh có danh sách. Chưa có lời gọi riêng cho thao tác này. | [BranchesPage L22](../../../apps/web/src/features/identity/BranchesPage.tsx#L22) |
| `listContactRequests` | `GET /contact-requests` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu sửa thông tin liên hệ. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `createContactRequest` | `POST /contact-requests` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu sửa thông tin liên hệ. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `getContactRequest` | `GET /contact-requests/{id}` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu sửa thông tin liên hệ. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `commandContactRequest` | `POST /contact-requests/{id}/commands` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu sửa thông tin liên hệ. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `listPartys` | `GET /parties` | Chưa gọi | Biểu mẫu chọn quan hệ khách hàng qua relationships. Chưa thấy lời gọi cho parties. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95) |
| `createParty` | `POST /parties` | Chưa gọi | Biểu mẫu chọn quan hệ khách hàng qua relationships. Chưa thấy lời gọi cho parties. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95) |
| `getParty` | `GET /parties/{id}` | Chưa gọi | Biểu mẫu chọn quan hệ khách hàng qua relationships. Chưa thấy lời gọi cho parties. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95) |
| `updateParty` | `PUT /parties/{id}` | Chưa gọi | Biểu mẫu chọn quan hệ khách hàng qua relationships. Chưa thấy lời gọi cho parties. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95) |
| `listRelationships` | `GET /relationships` | Một phần | Chọn quan hệ khi tạo hồ sơ hoặc tải tệp. Trang tạo hồ sơ dùng active và cursor. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95), [DocumentsPage L63](../../../apps/web/src/features/documents/DocumentsPage.tsx#L63) |
| `createRelationship` | `POST /relationships` | Chưa gọi | Biểu mẫu tìm quan hệ hiện có. Chưa có lời gọi ghi quan hệ. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95) |
| `getRelationship` | `GET /relationships/{id}` | Chỉ adapter | Có relationshipApi.getById, chưa thấy nơi gọi trong giao diện. | [businessApi L164](../../../apps/web/src/lib/businessApi.ts#L164) |
| `updateRelationship` | `PUT /relationships/{id}` | Chưa gọi | Biểu mẫu tìm quan hệ hiện có. Chưa có lời gọi ghi quan hệ. | [DossiersPage L95](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L95) |
| `getSession` | `GET /session` | UI gọi | Khôi phục phiên người dùng. | [AuthContext L32](../../../apps/web/src/context/AuthContext.tsx#L32) |
| `login` | `POST /session/login` | UI gọi | Đăng nhập bằng tên người dùng và mật khẩu. | [AuthContext L61](../../../apps/web/src/context/AuthContext.tsx#L61) |
| `logout` | `POST /session/logout` | UI gọi | Đăng xuất khỏi phiên hiện tại. | [AuthContext L72](../../../apps/web/src/context/AuthContext.tsx#L72) |
| `listUsers` | `GET /users` | UI gọi | Trang người dùng tải danh sách có phân trang. | [UsersPage L24](../../../apps/web/src/features/identity/UsersPage.tsx#L24) |
| `createUser` | `POST /users` | Chưa gọi | Trang người dùng gọi danh sách. Chưa có lời gọi riêng cho thao tác này. | [UsersPage L24](../../../apps/web/src/features/identity/UsersPage.tsx#L24) |
| `getUser` | `GET /users/{id}` | Chưa gọi | Trang người dùng gọi danh sách. Chưa có lời gọi riêng cho thao tác này. | [UsersPage L24](../../../apps/web/src/features/identity/UsersPage.tsx#L24) |
| `updateUser` | `PUT /users/{id}` | Chưa gọi | Trang người dùng gọi danh sách. Chưa có lời gọi riêng cho thao tác này. | [UsersPage L24](../../../apps/web/src/features/identity/UsersPage.tsx#L24) |

### Hồ sơ, chính sách và xét duyệt (16)

| Operation ID | HTTP | Mức độ | Hành vi hoặc giới hạn | Bằng chứng |
|---|---|---|---|---|
| `listDossiers` | `GET /dossiers` | UI gọi | Trang hồ sơ tải danh sách có phân trang. | [DossiersPage L88](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L88) |
| `createDossier` | `POST /dossiers` | Một phần | Tạo bản nháp với danh sách tệp rỗng và linkedFromDossierId bằng null. Người dùng gắn tệp sau khi tạo. | [DossiersPage L120](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L120), [DossiersPage L264](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L264), [DraftDocuments L101](../../../apps/web/src/features/dossiers/DraftDocuments.tsx#L101) |
| `getDossier` | `GET /dossiers/{id}` | Một phần | Luồng ký đọc bản sửa đổi đã duyệt qua GET theo ID. Trang hồ sơ chọn đối tượng từ danh sách. | [contractEvidence L33](../../../apps/web/src/features/signing-packets/contractEvidence.ts#L33), [DossiersPage L88](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L88) |
| `updateDossier` | `PUT /dossiers/{id}` | Một phần | Sửa phí, kỳ hạn, thông tin hiệu lực đại diện và tệp đính kèm. Giữ nguyên externalAccountReference khi lưu. | [DraftDocuments L101](../../../apps/web/src/features/dossiers/DraftDocuments.tsx#L101) |
| `commandDossier` | `POST /dossiers/{id}/commands` | UI gọi | Gửi đủ bốn loại lệnh SUBMIT, WITHDRAW, CANCEL, CLONE. Luồng nhân bản sử dụng quan hệ khách hàng hiện tại. | [DossiersPage L140](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L140), [DossiersPage L160](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L160), [DossiersPage L175](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L175), [DossiersPage L189](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L189) |
| `listPolicys` | `GET /policies` | UI gọi | Danh sách chính sách lọc theo trạng thái và phân trang. | [PoliciesPage L126](../../../apps/web/src/features/policies/PoliciesPage.tsx#L126) |
| `createPolicy` | `POST /policies` | Một phần | Soạn chính sách mới với cloneFromId bằng null. Chức năng sao chép đi qua commandPolicy. | [PoliciesPage L51](../../../apps/web/src/features/policies/PoliciesPage.tsx#L51), [policy L47](../../../apps/web/src/features/policies/policy.ts#L47), [PoliciesPage L102](../../../apps/web/src/features/policies/PoliciesPage.tsx#L102) |
| `getPolicy` | `GET /policies/{id}` | UI gọi | Chọn chính sách để tải phiên bản hiện tại. | [PoliciesPage L127](../../../apps/web/src/features/policies/PoliciesPage.tsx#L127) |
| `updatePolicy` | `PUT /policies/{id}` | UI gọi | Biểu mẫu lưu thay đổi cấu hình của bản nháp. | [PoliciesPage L51](../../../apps/web/src/features/policies/PoliciesPage.tsx#L51), [policy L51](../../../apps/web/src/features/policies/policy.ts#L51) |
| `commandPolicy` | `POST /policies/{id}/commands` | UI gọi | Chạy hồi quy, yêu cầu công bố, duyệt, từ chối và nhân bản. Kiểm tra hồi quy dùng endpoint commands. | [PoliciesPage L53](../../../apps/web/src/features/policies/PoliciesPage.tsx#L53), [PoliciesPage L102](../../../apps/web/src/features/policies/PoliciesPage.tsx#L102), [policy L52](../../../apps/web/src/features/policies/policy.ts#L52) |
| `simulatePolicy` | `POST /policies/{id}/simulation` | Chưa gọi | Nút chạy bộ kiểm tra hồi quy gọi commands với RUN_REGRESSION. Chưa thấy lời gọi simulation. | [PoliciesPage L58](../../../apps/web/src/features/policies/PoliciesPage.tsx#L58) |
| `getReviewerOptions` | `GET /reviewer-options` | Một phần | Chỉ hỏi danh sách người duyệt cho DOSSIER. Đặc tả còn cho CHANGE và CONTROL_REQUEST. | [DossiersPage L102](../../../apps/web/src/features/dossiers/DossiersPage.tsx#L102) |
| `listRounds` | `GET /rounds` | UI gọi | Danh sách vòng duyệt phân trang. Dashboard cũng lọc các vòng quá hạn. | [ApprovalsPage L51](../../../apps/web/src/features/approvals/ApprovalsPage.tsx#L51), [WorkInbox L24](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L24) |
| `getRound` | `GET /rounds/{id}` | UI gọi | Liên kết từ dashboard truyền rounds cho hook tải bản ghi theo ID. | [ApprovalsPage L36](../../../apps/web/src/features/approvals/ApprovalsPage.tsx#L36), [useLinkedRecord L29](../../../apps/web/src/features/work-inbox/useLinkedRecord.ts#L29) |
| `commandRound` | `POST /rounds/{id}/commands` | Một phần | Có VERIFY_EVIDENCE, APPROVE, RETURN và REJECT. REASSIGN chỉ xuất hiện trong kiểu dữ liệu. | [ReviewEvidence L56](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L56), [ApprovalsPage L69](../../../apps/web/src/features/approvals/ApprovalsPage.tsx#L69), [ApprovalsPage L111](../../../apps/web/src/features/approvals/ApprovalsPage.tsx#L111) |
| `getRoundSnapshot` | `GET /rounds/{id}/snapshot` | UI gọi | Khi mở bản chụp, UI tải revision và hiển thị theo loại đối tượng. | [ApprovalsPage L57](../../../apps/web/src/features/approvals/ApprovalsPage.tsx#L57), [ReviewEvidence L35](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L35) |

### Hợp đồng, thay đổi, hồ sơ ký và tệp (19)

| Operation ID | HTTP | Mức độ | Hành vi hoặc giới hạn | Bằng chứng |
|---|---|---|---|---|
| `listChanges` | `GET /changes` | Chưa gọi | Màn hình vòng duyệt có hiển thị snapshot của thay đổi. Việc đó sử dụng API rounds. | [ReviewEvidence L61](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L61) |
| `createChange` | `POST /changes` | Chưa gọi | Màn hình vòng duyệt có hiển thị snapshot của thay đổi. Việc đó sử dụng API rounds. | [ReviewEvidence L61](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L61) |
| `getChange` | `GET /changes/{id}` | Chưa gọi | Màn hình vòng duyệt có hiển thị snapshot của thay đổi. Việc đó sử dụng API rounds. | [ReviewEvidence L61](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L61) |
| `updateChange` | `PUT /changes/{id}` | Chưa gọi | Màn hình vòng duyệt có hiển thị snapshot của thay đổi. Việc đó sử dụng API rounds. | [ReviewEvidence L61](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L61) |
| `commandChange` | `POST /changes/{id}/commands` | Chưa gọi | Màn hình vòng duyệt có hiển thị snapshot của thay đổi. Việc đó sử dụng API rounds. | [ReviewEvidence L61](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L61) |
| `listContracts` | `GET /contracts` | UI gọi | Danh sách hợp đồng và hàng việc sắp hết hạn. | [ContractsPage L95](../../../apps/web/src/features/contracts/ContractsPage.tsx#L95), [WorkInbox L23](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L23) |
| `getContract` | `GET /contracts/{id}` | UI gọi | Mở chi tiết hợp đồng từ liên kết. | [ContractsPage L52](../../../apps/web/src/features/contracts/ContractsPage.tsx#L52) |
| `commandContract` | `POST /contracts/{id}/commands` | UI gọi | Gửi HOLD_READINESS, RELEASE_READINESS hoặc CANCEL. | [ContractsPage L135](../../../apps/web/src/features/contracts/ContractsPage.tsx#L135) |
| `listContractVersions` | `GET /contracts/{id}/versions` | Chỉ adapter | Có contractApi.getVersions. Chưa thấy màn hình gọi hàm đọc lịch sử. | [businessApi L84](../../../apps/web/src/lib/businessApi.ts#L84) |
| `listFiles` | `GET /files` | UI gọi | Danh sách tài liệu có phân trang. Hồ sơ còn truy vấn theo đối tượng sở hữu. | [DocumentsPage L54](../../../apps/web/src/features/documents/DocumentsPage.tsx#L54), [DraftDocuments L20](../../../apps/web/src/features/dossiers/DraftDocuments.tsx#L20) |
| `uploadFile` | `POST /files` | Một phần | Tải tệp cho quan hệ khách hàng, hồ sơ, hợp đồng và thông báo. Đặc tả còn cho phép CHANGE, INCIDENT, OBLIGATION, CONTROL_REQUEST, DATA_REQUEST và POLICY. | [DocumentsPage L91](../../../apps/web/src/features/documents/DocumentsPage.tsx#L91), [DocumentsPage L350](../../../apps/web/src/features/documents/DocumentsPage.tsx#L350), [NoticesPage L73](../../../apps/web/src/features/notices/NoticesPage.tsx#L73) |
| `deleteUnattachedFile` | `DELETE /files/{id}` | Chưa gọi | Trang tài liệu tải lên, liệt kê và tải xuống tệp. Chưa thấy lời gọi cho thao tác này. | [DocumentsPage L54](../../../apps/web/src/features/documents/DocumentsPage.tsx#L54) |
| `getFile` | `GET /files/{id}` | UI gọi | Đọc metadata của tệp bằng chứng trước khi cho tải về. | [ReviewEvidence L13](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L13) |
| `commandFile` | `POST /files/{id}/commands` | Chưa gọi | Trang tài liệu tải lên, liệt kê và tải xuống tệp. Chưa thấy lời gọi cho thao tác này. | [DocumentsPage L54](../../../apps/web/src/features/documents/DocumentsPage.tsx#L54) |
| `downloadFile` | `GET /files/{id}/content` | UI gọi | Tải bản đầy đủ hoặc bản che thông tin theo hành động được phép. | [DocumentsPage L269](../../../apps/web/src/features/documents/DocumentsPage.tsx#L269), [ReviewEvidence L21](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L21) |
| `listSigningPackets` | `GET /signing-packets` | Một phần | Bảng hồ sơ ký lấy tối đa 20 bản ghi cho hợp đồng đang mở. Chưa có luồng cho CHANGE. | [SigningPacketsPanel L155](../../../apps/web/src/features/signing-packets/SigningPacketsPanel.tsx#L155) |
| `createSigningPacket` | `POST /signing-packets` | Một phần | Tạo hồ sơ ký với targetKind cố định là CONTRACT. Đặc tả còn cho CHANGE. | [SigningPacketsPanel L72](../../../apps/web/src/features/signing-packets/SigningPacketsPanel.tsx#L72), [SigningPacketsPanel L84](../../../apps/web/src/features/signing-packets/SigningPacketsPanel.tsx#L84) |
| `getSigningPacket` | `GET /signing-packets/{id}` | Một phần | Bảng ký mở chi tiết theo ID từ danh sách của hợp đồng. | [SigningPacketsPanel L168](../../../apps/web/src/features/signing-packets/SigningPacketsPanel.tsx#L168), [PacketDecision L46](../../../apps/web/src/features/signing-packets/PacketDecision.tsx#L46) |
| `commandSigningPacket` | `POST /signing-packets/{id}/commands` | Một phần | Có VERIFY_SIGNING và RETURN_SIGNING. Điểm vào là bảng hồ sơ ký của hợp đồng. | [SigningPacketsPanel L168](../../../apps/web/src/features/signing-packets/SigningPacketsPanel.tsx#L168), [PacketDecision L19](../../../apps/web/src/features/signing-packets/PacketDecision.tsx#L19), [PacketDecision L105](../../../apps/web/src/features/signing-packets/PacketDecision.tsx#L105) |

### Thông báo, nghĩa vụ, sự cố và kiểm soát (17)

| Operation ID | HTTP | Mức độ | Hành vi hoặc giới hạn | Bằng chứng |
|---|---|---|---|---|
| `listControlRequests` | `GET /control-requests` | Chưa gọi | Trang vòng duyệt hiển thị snapshot yêu cầu kiểm soát qua API rounds. | [ReviewEvidence L38](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L38) |
| `createControlRequest` | `POST /control-requests` | Chưa gọi | Trang vòng duyệt hiển thị snapshot yêu cầu kiểm soát qua API rounds. | [ReviewEvidence L38](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L38) |
| `getControlRequest` | `GET /control-requests/{id}` | Chưa gọi | Trang vòng duyệt hiển thị snapshot yêu cầu kiểm soát qua API rounds. | [ReviewEvidence L38](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L38) |
| `commandControlRequest` | `POST /control-requests/{id}/commands` | Chưa gọi | Trang vòng duyệt hiển thị snapshot yêu cầu kiểm soát qua API rounds. | [ReviewEvidence L38](../../../apps/web/src/features/approvals/ReviewEvidence.tsx#L38) |
| `listIncidents` | `GET /incidents` | Chưa gọi | Chưa thấy màn hình hoặc adapter xử lý sự cố. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `createIncident` | `POST /incidents` | Chưa gọi | Chưa thấy màn hình hoặc adapter xử lý sự cố. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `getIncident` | `GET /incidents/{id}` | Chưa gọi | Chưa thấy màn hình hoặc adapter xử lý sự cố. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `commandIncident` | `POST /incidents/{id}/commands` | Chưa gọi | Chưa thấy màn hình hoặc adapter xử lý sự cố. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `listNotices` | `GET /notices` | UI gọi | Trang thông báo tải danh sách có phân trang. | [NoticesPage L83](../../../apps/web/src/features/notices/NoticesPage.tsx#L83) |
| `createNotice` | `POST /notices` | Chưa gọi | Trang thông báo đọc danh sách và gửi một số lệnh cho bản ghi đã có. | [NoticesPage L83](../../../apps/web/src/features/notices/NoticesPage.tsx#L83) |
| `getNotice` | `GET /notices/{id}` | UI gọi | Liên kết từ dashboard và hộp gửi lại tải bản ghi theo ID. | [NoticesPage L40](../../../apps/web/src/features/notices/NoticesPage.tsx#L40), [useLinkedRecord L29](../../../apps/web/src/features/work-inbox/useLinkedRecord.ts#L29), [RetryNotice L25](../../../apps/web/src/features/notices/RetryNotice.tsx#L25) |
| `updateNotice` | `PUT /notices/{id}` | Chưa gọi | Trang thông báo đọc danh sách và gửi một số lệnh cho bản ghi đã có. | [NoticesPage L83](../../../apps/web/src/features/notices/NoticesPage.tsx#L83) |
| `getNoticeCapture` | `GET /notices/{id}/capture` | UI gọi | Mở bản chụp của thông báo đã chọn. | [NoticesPage L89](../../../apps/web/src/features/notices/NoticesPage.tsx#L89) |
| `commandNotice` | `POST /notices/{id}/commands` | Một phần | Có DISPATCH, RETRY, RECORD_ACK, VERIFY_ACK và CANCEL. Thiếu SUBMIT, APPROVE, RETURN, REJECT, RECORD_EXTERNAL_DISPATCH và RECORD_RECEIPT. | [NoticesPage L95](../../../apps/web/src/features/notices/NoticesPage.tsx#L95), [NoticesPage L113](../../../apps/web/src/features/notices/NoticesPage.tsx#L113), [NoticesPage L131](../../../apps/web/src/features/notices/NoticesPage.tsx#L131), [NoticesPage L145](../../../apps/web/src/features/notices/NoticesPage.tsx#L145), [RetryNotice L45](../../../apps/web/src/features/notices/RetryNotice.tsx#L45) |
| `listObligations` | `GET /obligations` | Một phần | Dashboard chỉ truy vấn nghĩa vụ quá hạn, theo trạng thái và hạn chót. | [WorkInbox L25](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L25), [WorkInbox L157](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L157) |
| `getObligation` | `GET /obligations/{id}` | Một phần | Mở từ danh sách quá hạn để xem căn cứ, trạng thái, hạn và hợp đồng liên quan. | [WorkInbox L234](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L234), [WorkInbox L241](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L241) |
| `commandObligation` | `POST /obligations/{id}/commands` | Chưa gọi | Dashboard đọc nghĩa vụ quá hạn và chi tiết. Chưa có thao tác gửi lệnh. | [WorkInbox L234](../../../apps/web/src/features/work-inbox/WorkInbox.tsx#L234) |

### Quyền dữ liệu, báo cáo và vận hành (10)

| Operation ID | HTTP | Mức độ | Hành vi hoặc giới hạn | Bằng chứng |
|---|---|---|---|---|
| `listAuditEvents` | `GET /audit-events` | UI gọi | Danh sách nhật ký theo bộ lọc hành động và con trỏ. | [AuditLogsPage L28](../../../apps/web/src/features/audit/AuditLogsPage.tsx#L28) |
| `getDashboard` | `GET /dashboard` | UI gọi | Hook tải số liệu cho bảng điều khiển và cảnh báo. | [useDashboardMetrics L15](../../../apps/web/src/features/work-inbox/useDashboardMetrics.ts#L15) |
| `listDataRequests` | `GET /data-requests` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu dữ liệu cá nhân. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `createDataRequest` | `POST /data-requests` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu dữ liệu cá nhân. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `getDataRequest` | `GET /data-requests/{id}` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu dữ liệu cá nhân. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `commandDataRequest` | `POST /data-requests/{id}/commands` | Chưa gọi | Chưa thấy màn hình hoặc adapter cho yêu cầu dữ liệu cá nhân. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `exportAuditCsv` | `GET /exports/audit` | UI gọi | Xuất CSV theo bộ lọc đang chọn. | [AuditLogsPage L34](../../../apps/web/src/features/audit/AuditLogsPage.tsx#L34) |
| `listJobs` | `GET /jobs` | Chưa gọi | Chưa thấy màn hình hoặc adapter vận hành tác vụ nền. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `getJob` | `GET /jobs/{id}` | Chưa gọi | Chưa thấy màn hình hoặc adapter vận hành tác vụ nền. | [App L104](../../../apps/web/src/App.tsx#L104) |
| `commandJob` | `POST /jobs/{id}/commands` | Chưa gọi | Chưa thấy màn hình hoặc adapter vận hành tác vụ nền. | [App L104](../../../apps/web/src/App.tsx#L104) |

## 10 operation của đặc tả cổng ký

Ba operation quản trị lời mời thuộc đặc tả cổng ký dù URL bắt đầu bằng `/api/v1/contracts`. Bảy operation còn lại sử dụng phiên riêng của người ký. [Đường dẫn trong đặc tả](../../../contracts/signing-portal-openapi-v1.yaml#L9) · [HTTP client của cổng ký](../../../apps/web/src/features/signing-portal/portalApi.ts#L45).

| Operation ID | HTTP | Mức độ | Hành vi hoặc giới hạn | Bằng chứng |
|---|---|---|---|---|
| `listContractSigningInvitations` | `GET /api/v1/contracts/{id}/signing-invitations` | UI gọi | Nhân viên mở danh sách lời mời theo hợp đồng. | [SigningInvitations L27](../../../apps/web/src/features/signing-portal/SigningInvitations.tsx#L27), [staffInvitations L27](../../../apps/web/src/features/signing-portal/staffInvitations.ts#L27) |
| `createContractSigningInvitation` | `POST /api/v1/contracts/{id}/signing-invitations` | UI gọi | Tạo lời mời sau khi xác nhận đại diện và hai kênh độc lập. | [SigningInvitations L64](../../../apps/web/src/features/signing-portal/SigningInvitations.tsx#L64) |
| `revokeContractSigningInvitation` | `POST /api/v1/contracts/{id}/signing-invitations/{inviteId}/commands` | UI gọi | Thu hồi lời mời theo ID kèm lý do. | [SigningInvitations L74](../../../apps/web/src/features/signing-portal/SigningInvitations.tsx#L74) |
| `redeemSigningInvitation` | `POST /api/signing-portal/v1/exchange` | UI gọi | Đổi token và mã xác nhận lấy phiên cổng ký. | [SigningPortalPage L117](../../../apps/web/src/features/signing-portal/SigningPortalPage.tsx#L117) |
| `getPortalSigningRequest` | `GET /api/signing-portal/v1/request` | UI gọi | Tải yêu cầu ký đang gắn với phiên. | [SigningPortalPage L12](../../../apps/web/src/features/signing-portal/SigningPortalPage.tsx#L12) |
| `getPortalSigningArtifact` | `GET /api/signing-portal/v1/artifact` | UI gọi | Tải PDF để người ký xem trước. | [PortalSigning L55](../../../apps/web/src/features/signing-portal/PortalSigning.tsx#L55) |
| `submitPortalHandwriting` | `POST /api/signing-portal/v1/handwritten-evidence` | UI gọi | Gửi bằng chứng ký tay. | [PortalSigning L99](../../../apps/web/src/features/signing-portal/PortalSigning.tsx#L99) |
| `getPortalSubmissionStatus` | `GET /api/signing-portal/v1/status` | UI gọi | Khôi phục hoặc kiểm tra kết quả nộp. | [SigningPortalPage L39](../../../apps/web/src/features/signing-portal/SigningPortalPage.tsx#L39), [PortalSigning L121](../../../apps/web/src/features/signing-portal/PortalSigning.tsx#L121) |
| `getPortalDigitalSigningStatus` | `GET /api/signing-portal/v1/digital-signing` | UI gọi | Đọc trạng thái ký số SmartCA. | [PortalSmartCa L35](../../../apps/web/src/features/signing-portal/PortalSmartCa.tsx#L35) |
| `commandPortalDigitalSigning` | `POST /api/signing-portal/v1/digital-signing` | UI gọi | Bắt đầu hoặc làm mới yêu cầu ký số. | [PortalSmartCa L55](../../../apps/web/src/features/signing-portal/PortalSmartCa.tsx#L55) |
