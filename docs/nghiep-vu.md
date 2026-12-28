# Đặc tả nghiệp vụ: Kho lưu trữ hồ sơ khách hàng

Phiên bản 0.4, tháng 12/2026. Tài liệu này mô tả hệ thống trên nhánh `feature/final-upgrade` (nối tiếp `feature/document-archive` → `feature/highlights` → `feature/ui-refresh` → `feature/ai-extraction`), gồm các chức năng nổi bật ở mục 5b và các chức năng làm việc cùng nhau, nhìn toàn cảnh ở mục 5c.

## 1. Mục tiêu và phạm vi

Hệ thống là nơi **lưu trữ tập trung và tra cứu nhanh** hồ sơ giấy tờ của khách hàng doanh nghiệp tại các chi nhánh ngân hàng. Nó trả lời ba câu hỏi:

1. Khách hàng này đã nộp những giấy tờ gì, bản mới nhất là bản nào?
2. Tìm nhanh một giấy tờ theo tên, số hiệu, mã số thuế hoặc nội dung bên trong.
3. Giấy tờ nào sắp hết hạn để nhắc khách hàng bổ sung?

**Trong phạm vi:** quản lý khách hàng, hồ sơ, tài liệu và phiên bản; quét virus; trích chữ (PDF và OCR ảnh) để tìm kiếm; cảnh báo hết hạn; phân quyền theo chi nhánh; nhật ký truy cập. Từ phiên bản 0.3: danh mục giấy tờ theo loại hồ sơ, rà soát từng tài liệu, đối chiếu chéo nội dung, giấy tờ pháp lý dùng chung, đóng dấu người xem, cảnh báo truy cập bất thường, mượn quyền xem liên chi nhánh, niêm phong số khi lưu trữ, quản lý hồ sơ giấy, thời hạn lưu trữ và tiêu hủy. Từ phiên bản 0.4: **trích thông tin bằng AI, chỉ gợi ý; từ 28/12/2026 gọi Gemini API của Google qua mạng** (mục 5b.11).

**Ngoài phạm vi (đã bỏ):** duyệt hồ sơ nhiều cấp theo chính sách, sinh và ký hợp đồng điện tử, phụ lục, thông báo khách hàng, nghĩa vụ, sự cố, chấm dứt hợp đồng, xử lý dữ liệu cá nhân, so khớp chữ ký. Mã cũ vẫn còn trong lịch sử Git của nhánh `dev`.

## 2. Vai trò và phân quyền

| Vai trò | Mã | Phạm vi dữ liệu |
|---|---|---|
| Nhân viên | `STAFF` | Chỉ chi nhánh của mình |
| Kiểm soát viên | `SUPERVISOR` | Chỉ chi nhánh của mình |
| Quản trị | `ADMIN` | Toàn hệ thống |

Mỗi nhân viên và kiểm soát viên bắt buộc thuộc đúng một chi nhánh. Quản trị viên không cần chi nhánh.

### Ma trận quyền

| Chức năng | Nhân viên | Kiểm soát viên | Quản trị |
|---|:-:|:-:|:-:|
| Xem tổng quan | ✓ (chi nhánh) | ✓ (chi nhánh) | ✓ (toàn hệ thống, có thêm số liệu theo chi nhánh) |
| Tạo, sửa khách hàng | ✓ | ✓ | ✓ |
| Chuyển khách hàng sang chi nhánh khác | | | ✓ |
| Tạo hồ sơ, sửa tên và ghi chú hồ sơ | ✓ | ✓ | ✓ |
| Tải lên, sửa thông tin, thêm phiên bản, xóa tài liệu | ✓ | ✓ | ✓ |
| Xác nhận hồ sơ **Đã đủ**, **Mở lại**, chuyển **Lưu trữ** | | ✓ | ✓ |
| Tra cứu, xem, tải xuống tài liệu | ✓ | ✓ | ✓ |
| Xuất Excel danh sách tra cứu, tải cả hồ sơ (ZIP) | ✓ | ✓ | ✓ |
| Xuất Excel nhật ký | | ✓ (chi nhánh) | ✓ (toàn bộ) |
| Xem nhật ký | | ✓ (chi nhánh) | ✓ (toàn bộ) |
| Xem lịch sử của một tài liệu | | ✓ (chi nhánh) | ✓ |
| Kiểm tra toàn vẹn nhật ký | | | ✓ |
| Quản lý người dùng, chi nhánh, loại tài liệu | | | ✓ |
| Đổi mật khẩu, bật/tắt xác thực 2 lớp của chính mình | ✓ | ✓ | ✓ |
| Tắt xác thực 2 lớp cho người mất điện thoại | | | ✓ |
| Lưu bộ lọc tra cứu của riêng mình | ✓ | ✓ | ✓ |
| Chọn loại hồ sơ, xem danh mục giấy tờ và đối chiếu chéo | ✓ | ✓ | ✓ |
| Chấp nhận / trả lại từng tài liệu | | ✓ | ✓ |
| Liên kết giấy tờ pháp lý dùng chung vào hồ sơ | ✓ | ✓ | ✓ |
| Xem bản gốc không đóng dấu | | ✓ | ✓ |
| Xử lý cảnh báo truy cập bất thường | | ✓ (chi nhánh) | ✓ (đổi ngưỡng) |
| Xin quyền xem hồ sơ chi nhánh khác | ✓ | ✓ | |
| Duyệt, thu hồi quyền xem hồ sơ của chi nhánh mình | | ✓ | ✓ |
| Kiểm tra niêm phong, tải biên bản niêm phong | ✓ | ✓ | ✓ |
| Khai báo vị trí kho | | ✓ | ✓ |
| Xếp kho, cho mượn, nhận trả hồ sơ giấy | ✓ | ✓ | ✓ |
| Phong tỏa hồ sơ, đề xuất tiêu hủy | | ✓ | ✓ |
| Duyệt tiêu hủy (không tự duyệt đề xuất của mình) | | | ✓ |
| Quản lý loại hồ sơ, thời hạn lưu trữ của loại tài liệu | | | ✓ |
| Việc của tôi, tìm nhanh Ctrl K, sơ đồ quan hệ, dòng thời gian khách hàng, cỗ máy thời gian, phân tích luồng, sơ đồ kho (mục 5c) | ✓ (chi nhánh) | ✓ (chi nhánh) | ✓ |
| Viết ghi chú trên trang tài liệu, đánh dấu đã xử lý | ✓ | ✓ | ✓ |
| Xóa ghi chú của người khác | | ✓ | ✓ |
| Xem bảng luồng hồ sơ | ✓ (chi nhánh) | ✓ (chi nhánh) | ✓ |
| Kéo thẻ để chuyển trạng thái trên bảng luồng (máy chủ kiểm tra như mục 4) | | ✓ | ✓ |
| Xem chuỗi chống sửa nhật ký, quản lý từ viết tắt khi tìm | | | ✓ |

**Quy tắc phạm vi chi nhánh:** khi nhân viên hoặc kiểm soát viên truy cập dữ liệu của chi nhánh khác (kể cả đoán đúng đường dẫn), máy chủ trả về "Không tìm thấy" thay vì "Không có quyền", để không lộ việc dữ liệu đó tồn tại. Thao tác vượt vai trò trong chi nhánh của mình thì trả về "Không có quyền" (403).

## 3. Đối tượng dữ liệu

### 3.1. Chi nhánh
| Trường | Bắt buộc | Quy tắc |
|---|:-:|---|
| Mã | ✓ | Tối đa 20 ký tự, chữ in hoa, số, `-`, `_`; không trùng; không sửa sau khi tạo |
| Tên | ✓ | Tối đa 200 ký tự |
| Địa chỉ | | Tối đa 300 ký tự |
| Hoạt động | | Chi nhánh ngừng hoạt động không gán được cho người dùng mới |

### 3.2. Người dùng
| Trường | Bắt buộc | Quy tắc |
|---|:-:|---|
| Tên đăng nhập | ✓ | 3–60 ký tự `a-z 0-9 . - _`, lưu chữ thường, không trùng |
| Họ tên | ✓ | Tối đa 120 ký tự |
| Email | | Tối đa 200 ký tự |
| Vai trò | ✓ | `STAFF`, `SUPERVISOR`, `ADMIN` |
| Chi nhánh | ✓ trừ quản trị | Phải đang hoạt động |
| Mật khẩu | ✓ | 8–128 ký tự, lưu dạng băm PBKDF2 |
| Hoạt động | | Tài khoản bị khóa không đăng nhập được, phiên đang mở bị đăng xuất ngay ở lần gọi kế tiếp |
| Xác thực 2 lớp | | Tùy chọn, người dùng tự bật bằng ứng dụng xác thực (TOTP); quản trị chỉ tắt được, không bật hộ |

Quản trị viên không thể tự khóa hoặc tự hạ quyền tài khoản của mình.

### 3.3. Loại tài liệu
Danh mục do quản trị quản lý. Mã gồm chữ in hoa, số và `_`, tối đa 40 ký tự, không sửa sau khi tạo. Mỗi loại có cờ **có ngày hết hạn** (ví dụ ĐKKD, ủy quyền): khi chọn loại này, giao diện nhắc nhập ngày hết hạn để được cảnh báo; không bắt buộc. Loại **ngừng dùng** vẫn giữ trên các tài liệu cũ nhưng không chọn được khi tải lên hoặc sửa.

Danh mục mặc định:

| Mã | Tên |
|---|---|
| `DE_NGHI_DICH_VU` | Giấy đề nghị dịch vụ |
| `DKKD` | Giấy chứng nhận đăng ký kinh doanh |
| `DIEU_LE` | Điều lệ công ty |
| `GIAY_TO_NDD` | Giấy tờ người đại diện |
| `UY_QUYEN` | Giấy ủy quyền |
| `HOP_DONG` | Hợp đồng |
| `PHU_LUC` | Phụ lục hợp đồng |
| `BIEN_BAN` | Biên bản |
| `KHAC` | Khác |

### 3.4. Khách hàng (doanh nghiệp)
| Trường | Bắt buộc | Quy tắc |
|---|:-:|---|
| Tên doanh nghiệp | ✓ | Tối đa 250 ký tự |
| Mã số thuế | ✓ | `10 chữ số` hoặc `10 chữ số-3 chữ số` (đơn vị phụ thuộc); **không trùng toàn hệ thống** |
| Chi nhánh quản lý | ✓ | Nhân viên/kiểm soát viên: tự lấy chi nhánh của mình. Quản trị: chọn |
| Địa chỉ | | Tối đa 300 ký tự |
| Người liên hệ, số điện thoại, email | | Tối đa 120 / 30 / 200 ký tự; email phải đúng định dạng |
| Ghi chú | | Tối đa 1000 ký tự |

Khách hàng không bị xóa. Khi quản trị chuyển khách hàng sang chi nhánh khác, **toàn bộ hồ sơ của khách hàng đi theo**.

### 3.5. Hồ sơ
Một khách hàng có nhiều hồ sơ (ví dụ: hồ sơ mở tài khoản, hồ sơ vay vốn năm 2026).

| Trường | Quy tắc |
|---|---|
| Mã hồ sơ | Tự sinh: `HS-<mã chi nhánh>-<năm>-<số thứ tự 5 chữ số>`, ví dụ `HS-B01-2026-00001`. Không sửa được |
| Khách hàng | Bắt buộc, không đổi sau khi tạo |
| Chi nhánh | Lấy theo chi nhánh của khách hàng |
| Tên hồ sơ | Bắt buộc, tối đa 250 ký tự |
| Ghi chú | Tối đa 1000 ký tự |
| Trạng thái | Xem mục 4 |
| Người/ngày xác nhận đủ, người/ngày lưu trữ | Hệ thống tự ghi |

### 3.6. Tài liệu và phiên bản
Tài liệu là một giấy tờ trong hồ sơ. Mỗi lần tải tệp lên là một **phiên bản**; phiên bản cũ được giữ lại và vẫn xem được.

| Trường tài liệu | Bắt buộc | Quy tắc |
|---|:-:|---|
| Loại tài liệu | ✓ | Phải đang được sử dụng |
| Tên tài liệu | ✓ | Tối đa 250 ký tự |
| Số hiệu | | Tối đa 100 ký tự |
| Ngày ban hành, ngày hết hạn | | Định dạng `YYYY-MM-DD`; ngày hết hạn không được trước ngày ban hành |
| Thẻ | | Tối đa 10 thẻ, mỗi thẻ tối đa 40 ký tự, tự chuyển chữ thường, bỏ trùng |
| Ghi chú | | Tối đa 1000 ký tự |

| Trường phiên bản (hệ thống tự ghi) | |
|---|---|
| Số phiên bản | 1, 2, 3… |
| Tên tệp gốc, loại tệp, dung lượng | |
| SHA-256 | Dùng đối chiếu tệp không bị thay đổi |
| Kết quả quét virus | Đang quét / Sạch / Nhiễm mã độc / Bỏ qua (khi tắt máy quét) |
| Đọc chữ (OCR) | Không cần / Đang đọc chữ / Đã đọc / Không đọc được, cho ảnh và PDF scan |
| Nội dung chữ | Tối đa 200.000 ký tự, dùng cho tìm kiếm, tô sáng và so sánh phiên bản |
| Người tải, thời điểm tải | |

## 4. Vòng đời hồ sơ

```
                 kiểm soát viên xác nhận
  Đang bổ sung ───────────────────────────▶ Đã đủ ─────────────▶ Lưu trữ
  (IN_PROGRESS) ◀─────────────────────────── (COMPLETE)  kiểm     (ARCHIVED)
                 kiểm soát viên mở lại                    soát viên     │ hết thời hạn lưu trữ,
                                                                        │ đề xuất + quản trị duyệt
                                                                        ▼
                                                                   Đã tiêu hủy (DISPOSED)
```

| Từ | Sang | Ai | Điều kiện |
|---|---|---|---|
| (mới tạo) | Đang bổ sung | Mọi vai trò | Khách hàng thuộc phạm vi chi nhánh |
| Đang bổ sung | Đã đủ | Kiểm soát viên, quản trị | Có ít nhất 1 tài liệu (của hồ sơ hoặc liên kết); bản hiện hành của mọi tài liệu đã quét xong và không nhiễm mã độc; không còn tài liệu bị trả lại; đủ giấy tờ bắt buộc theo loại hồ sơ (mục 5b.1) |
| Đã đủ | Đang bổ sung (mở lại) | Kiểm soát viên, quản trị | Không; xóa thông tin người/ngày xác nhận |
| Đã đủ | Lưu trữ | Kiểm soát viên, quản trị | Không; hệ thống tự niêm phong số (mục 5b.8) |
| Lưu trữ | Đã tiêu hủy | Kiểm soát viên đề xuất, quản trị khác duyệt | Hết thời hạn lưu trữ, không bị phong tỏa, hồ sơ giấy không đang cho mượn (mục 5b.10) |
| Đã tiêu hủy | (bất kỳ) | Không ai | Trạng thái cuối |

Mọi chuyển trạng thái khác bị từ chối với thông báo "Không thể chuyển hồ sơ từ … sang …".

**Hệ quả của trạng thái:**

| Thao tác | Đang bổ sung | Đã đủ | Lưu trữ |
|---|:-:|:-:|:-:|
| Sửa tên, ghi chú hồ sơ | ✓ | ✓ | |
| Tải lên, thêm phiên bản, sửa thông tin, xóa tài liệu | ✓ | | |
| Xem, tải xuống, tra cứu | ✓ | ✓ | ✓ |

Muốn bổ sung giấy tờ vào hồ sơ **Đã đủ**, kiểm soát viên phải **mở lại** trước. Hồ sơ **Lưu trữ** không mở lại được; nếu khách hàng nộp giấy tờ mới thì tạo hồ sơ mới.

## 5. Các luồng nghiệp vụ

### 5.1. Đăng nhập và phiên làm việc
1. Người dùng nhập tên đăng nhập và mật khẩu.
2. Sai thông tin, hoặc tài khoản bị khóa: báo chung "Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản đã bị khóa" và ghi nhật ký `LOGIN_FAILED`.
3. Sai **5 lần trong 15 phút** (theo cặp tên đăng nhập và địa chỉ IP): tạm chặn 15 phút.
4. Tài khoản đã bật **xác thực 2 lớp**: sau mật khẩu đúng, hệ thống hỏi thêm mã 6 số trong ứng dụng xác thực (Google Authenticator, Microsoft Authenticator…). Mã sai được tính như một lần đăng nhập sai và ghi `LOGIN_FAILED`; mỗi mã chỉ dùng được một lần.
5. Đúng: tạo phiên mới (đổi mã phiên để chống chiếm phiên), ghi nhật ký `LOGIN`. Phiên hết hạn sau **8 giờ**, và kết thúc sớm hơn nếu **30 phút không thao tác** (cấu hình `CG_IDLE_MINUTES`). Trước khi tự đăng xuất 1 phút, trình duyệt hỏi "Bạn vẫn đang làm việc chứ?"; làm việc ở tab nào cũng giữ phiên cho mọi tab.
6. Mọi thao tác ghi phải kèm mã chống giả mạo yêu cầu (CSRF), trình duyệt tự gửi.
7. Người dùng tự đổi mật khẩu ở trang **Tài khoản của tôi** (phải nhập đúng mật khẩu hiện tại). Quản trị có thể đặt lại mật khẩu cho người khác.
8. Bật xác thực 2 lớp ở **Tài khoản của tôi**: quét mã QR bằng ứng dụng, nhập một mã để xác nhận (`TWO_FACTOR_ENABLED`). Tắt phải nhập mật khẩu (`TWO_FACTOR_DISABLED`). Người mất điện thoại nhờ quản trị tắt giúp ở trang Người dùng (`TWO_FACTOR_RESET`); các phiên đang mở của họ bị đóng.

### 5.2. Tiếp nhận khách hàng mới
1. Nhân viên vào **Khách hàng → Thêm khách hàng**, nhập tên và mã số thuế (bắt buộc) cùng thông tin liên hệ.
2. Hệ thống kiểm tra định dạng mã số thuế và **chặn trùng** trên toàn hệ thống. Nếu trùng, nghĩa là khách hàng đã có (có thể ở chi nhánh khác): liên hệ quản trị để chuyển chi nhánh, không tạo bản thứ hai.
3. Khách hàng gắn với chi nhánh của nhân viên.

### 5.3. Lập hồ sơ và tải giấy tờ lên
1. Trong trang khách hàng, chọn **Tạo hồ sơ**, nhập tên hồ sơ. Hệ thống sinh mã hồ sơ, trạng thái **Đang bổ sung**.
2. Trong hồ sơ, chọn **Tải tài liệu lên**, kéo thả hoặc chọn **tối đa 20 tệp một lần**. Hệ thống gợi ý tên theo tên tệp, rồi **đọc nội dung tệp để điền sẵn** (mục 5.3a); với từng tệp, người dùng kiểm tra và điền: loại, tên, số hiệu, ngày ban hành, ngày hết hạn; thẻ áp dụng cho cả lượt. Tệp được gửi lần lượt; tệp lỗi ở lại trong danh sách để sửa và gửi lại, tệp đã lên xong không bị gửi trùng.
   - **Chụp bằng camera:** nút **Chụp giấy tờ bằng camera và ghép thành PDF** mở camera sau của điện thoại (trên máy tính là hộp chọn ảnh). Chụp lần lượt từng trang (tối đa 30), có thể đổi thứ tự, xoay, bỏ trang; tùy chọn **Làm rõ chữ** chuyển ảnh sang đen trắng, giấy thành trắng và chữ thành đen. Bấm **Ghép thành PDF**: trình duyệt ghép các trang thành **một tệp PDF** (mỗi trang vừa khổ A4, ảnh thu về khoảng 200 dpi) và đưa vào danh sách tải lên như một tệp bình thường; tệp vượt 10 MB sẽ bị báo để bớt trang. Ảnh không rời khỏi máy trước khi ghép; sau đó tệp PDF đi qua đủ các bước kiểm tra, quét virus và đọc chữ như mọi tệp khác.
3. Kiểm tra tệp:
   - Chỉ nhận **PDF, JPEG, PNG**, tối đa **10 MB**. Loại tệp được xác định qua nội dung thật (chữ ký đầu tệp), không tin phần mở rộng. Tệp rỗng, PDF hỏng hoặc có mật khẩu bị từ chối.
4. Trích chữ để tìm kiếm:
   - PDF có lớp chữ: máy chủ đọc ngay.
   - Ảnh hoặc PDF scan (gần như không có lớp chữ): **máy chủ nhận dạng chữ tiếng Việt (OCR)** sau khi quét virus xong, tối đa 10 trang đầu. Trong lúc đó tài liệu mang nhãn **Đang đọc chữ**; khi xong, nội dung tự vào chỉ mục tìm kiếm.
5. Tệp được lưu ngoài cơ sở dữ liệu, **mã hóa AES-256** (khóa `CG_STORAGE_KEY`), kèm mã SHA-256 của tệp gốc, trạng thái **Đang quét virus**.
6. Ghi nhật ký `DOCUMENT_UPLOADED`.

#### 5.3a. Điền sẵn thông tin từ nội dung tệp
- Ngay khi chọn tệp, máy chủ đọc chữ trong tệp (lớp chữ của PDF, hoặc OCR **trang đầu** với ảnh và bản scan) và tìm: **số hiệu** ("Số: 12/2026/HĐTD"), **ngày ban hành** (mỗi ngày trong văn bản được chấm theo những chữ đứng quanh nó, như "ngày cấp", "Hôm nay, ngày", "Hà Nội, ngày"; bỏ qua ngày sinh, ngày của văn bản khác, hạn nộp; ngày có nhãn rõ nhất được chọn), **ngày hết hạn** (ngày đi sau "hiệu lực đến", "có giá trị đến", "hết hạn"…), **mã số thuế** và **tên doanh nghiệp**. Loại tài liệu được gợi ý theo phần đầu nội dung nếu tên tệp chưa gợi ý được.
- Chỉ điền vào ô **còn trống**, không ghi đè thứ người dùng đã nhập. Dưới mỗi tệp ghi rõ những ô nào được điền sẵn; người dùng vẫn phải kiểm tra trước khi bấm tải lên.
- Đây là gợi ý theo quy tắc nhận dạng; sau đó AI đọc thêm (mục 5b.11). Bước đọc trước không lưu tệp, không ghi nhật ký; quyền xem hồ sơ vẫn được kiểm tra. Mã số thuế và tên doanh nghiệp đọc được dùng cho cảnh báo ở mục 5.3b.

#### 5.3b. Cảnh báo khi tải lên
Cảnh báo hiện màu vàng dưới từng tệp, **chỉ để nhắc, không chặn** việc tải lên:
- **Lệch mã số thuế**: mã số thuế đọc được khác mã của khách hàng (mã đơn vị phụ thuộc `0101234567-001` vẫn được coi là khớp với `0101234567`).
- **Lệch tên doanh nghiệp**: khi giấy tờ không có mã số thuế, tên doanh nghiệp đọc được không khớp tên khách hàng (so sánh sau khi bỏ dấu, bỏ các từ như "Công ty", "TNHH", "Cổ phần").
- **Trùng tệp**: đúng tệp này (cùng mã SHA-256) đã có trong một tài liệu chưa xóa mà người dùng được xem; cảnh báo nêu tên tài liệu và mã hồ sơ. Tệp ở chi nhánh khác không được nhắc tới.
- **Đã hết hạn**: ngày hết hạn (điền sẵn hoặc tự nhập) đã qua.
- **Ảnh kém chất lượng** (với ảnh tải lên và từng trang chụp bằng camera, kiểm tra ngay trên trình duyệt, ảnh không gửi đi đâu):
  - **Ảnh nhỏ**: cạnh ngắn dưới 850 điểm ảnh (trang A4 dưới khoảng 100 dpi), chữ khó đọc và OCR dễ sai.
  - **Ảnh tối**: độ sáng trung bình dưới 85/255.
  - **Ảnh mờ hoặc rung**: các nét chữ ở giữa trang không đủ sắc (đo bằng độ thay đổi độ sáng giữa các điểm ảnh liền nhau). Trang gần như trống thì không xét.
  Khi chụp bằng camera, trang có cảnh báo được đánh dấu ngay trên ảnh để bỏ và chụp lại trước khi ghép.

### 5.4. Quét virus
1. Cứ 5 giây, hệ thống lấy tối đa 20 tệp đang chờ và gửi sang ClamAV.
2. Kết quả **Sạch**: tệp mở được bình thường. **Nhiễm mã độc**: tệp không bao giờ mở hay tải xuống được, hồ sơ không xác nhận đủ được cho tới khi tài liệu đó được thay bằng phiên bản sạch hoặc xóa.
3. Nếu máy quét không chạy, tệp giữ trạng thái **Đang quét** và được quét lại khi máy quét hoạt động trở lại; trong lúc đó tệp chưa mở được.
4. Khi tắt máy quét (môi trường thử nghiệm), tệp có trạng thái **Bỏ qua** và mở được ngay.

### 5.5. Cập nhật giấy tờ
- **Thêm phiên bản:** khi khách hàng nộp bản mới của cùng giấy tờ (ví dụ ĐKKD thay đổi lần 3). Phiên bản mới trở thành bản hiện hành, bản cũ vẫn xem được trong lịch sử. Ghi nhật ký `DOCUMENT_VERSION_ADDED`.
- **Sửa thông tin:** sửa loại, tên, số hiệu, ngày, thẻ, ghi chú mà không đổi tệp. Ghi nhật ký `DOCUMENT_UPDATED`.
- **Xóa:** xóa mềm. Tài liệu biến khỏi hồ sơ, tra cứu và thống kê, nhưng tệp và nhật ký vẫn được giữ. Ghi nhật ký `DOCUMENT_DELETED`.
- Cả ba thao tác chỉ làm được khi hồ sơ **Đang bổ sung**.

### 5.6. Kiểm soát và lưu trữ hồ sơ
1. Kiểm soát viên mở hồ sơ, đối chiếu giấy tờ.
2. Thiếu hoặc sai: trao đổi với nhân viên để bổ sung (hồ sơ vẫn ở **Đang bổ sung**).
3. Đủ: bấm **Xác nhận đã đủ**. Hệ thống kiểm tra điều kiện ở mục 4.
4. Cần sửa sau khi đã xác nhận: **Mở lại**.
5. Hồ sơ đã hoàn tất, không còn thay đổi: **Chuyển lưu trữ**. Từ đây hồ sơ chỉ để xem và tra cứu.
6. Mỗi lần đổi trạng thái ghi nhật ký `DOSSIER_STATUS` dạng "Đang bổ sung → Đã đủ".

### 5.7. Tra cứu
Trang **Tra cứu** tìm trên toàn bộ tài liệu trong phạm vi chi nhánh.

**Từ khóa** được tìm trong: tên, số hiệu, ghi chú, thẻ tài liệu; tên và mã số thuế khách hàng; mã và tên hồ sơ; tên tệp; **nội dung chữ** của phiên bản hiện hành.
- Mỗi từ gõ vào đều phải xuất hiện (ở bất kỳ trường nào).
- Không phân biệt hoa thường và **dấu tiếng Việt**: gõ "uy quyen" tìm được "Ủy quyền".
- **Chịu lỗi gõ:** từ từ 4 ký tự trở lên được so gần đúng với tên, số hiệu, ghi chú, thẻ, khách hàng, hồ sơ và tên tệp, nên "quyenn" vẫn tìm được "Giấy ủy quyền". Nội dung chữ của tệp được so khớp đúng từng từ (vẫn không phân biệt hoa thường và dấu), vì so gần đúng trên toàn bộ chữ của hàng chục nghìn tài liệu quá chậm (xem [hieu-nang.md](hieu-nang.md)).

**Bộ lọc:** loại tài liệu, chi nhánh (chỉ quản trị), trạng thái hồ sơ, khoảng ngày ban hành, thẻ, tình trạng hạn (sắp hết hạn trong 30 ngày, đã hết hạn).

**Sắp xếp:** khi có từ khóa, mặc định là **phù hợp nhất** (khớp ở tên tài liệu xếp trước, rồi số hiệu, khách hàng, hồ sơ, rồi mới tới khớp trong nội dung; trùng hẳn số hiệu hoặc mã số thuế được đưa lên đầu); ngoài ra: mới cập nhật, ngày hết hạn gần nhất, ngày ban hành mới nhất, tên A–Z.

**Bộ lọc đã lưu:** người dùng lưu bộ lọc đang dùng dưới một tên (tối đa 20 bộ) để chạy lại bằng một cú bấm. Bộ lọc là của riêng từng người và chạy qua tra cứu bình thường, nên không bao giờ thấy quá phạm vi hiện tại của mình.

**Xuất Excel:** xuất danh sách đúng theo bộ lọc đang dùng (tối đa 5.000 dòng), ghi nhật ký `DOCUMENTS_EXPORTED` kèm bộ lọc.

**Kết quả:** mỗi dòng hiện khách hàng, hồ sơ, loại, ngày, trạng thái quét và **đoạn trích** khoảng 80 ký tự quanh từ khóa tìm thấy trong nội dung; từ khóa được tô sáng. Mỗi trang tối đa 100 kết quả.

**Danh sách hoặc lưới:** kết quả tra cứu và danh sách tài liệu trong hồ sơ xem được dạng bảng hoặc **lưới ảnh thu nhỏ trang đầu** (nút chuyển ở góc, trình duyệt ghi nhớ lựa chọn). Ảnh thu nhỏ rộng 200 điểm ảnh, chỉ có khi tệp đã quét sạch, được tạo lần đầu khi cần và lưu lại (mã hóa như tệp gốc, tạo mới khi có phiên bản mới). Ảnh quá nhỏ để đọc nội dung nên **không ghi nhật ký xem**; người dùng chỉ thấy ảnh của tài liệu mình được xem.

**Xem tài liệu:** bấm vào một dòng để mở tài liệu:
- **Xem tệp:** PDF hiện ngay trên trang và **từ khóa được tô sáng trong chính trang PDF**; ô "Tìm trong tài liệu" đếm số kết quả và nhảy giữa chúng (Enter / Shift+Enter).
- **Chữ ký số:** nếu PDF có chữ ký số, phía trên bản xem hiện một dải màu: xanh (**hợp lệ**, tệp không bị sửa sau khi ký), vàng (**chữ ký còn khớp nhưng tệp được bổ sung sau khi ký**, ví dụ thêm chữ ký thứ hai hoặc chỉnh sửa), đỏ (**nội dung đã bị sửa**, chữ ký không còn khớp). Bấm vào để xem người ký, tổ chức, thời điểm ký, lý do, nơi ký, nhà cung cấp chứng thư, thời hạn chứng thư (có ghi chú nếu chứng thư hết hạn lúc ký) và số sê-ri. Hệ thống **không đối chiếu** nhà cung cấp chứng thư với danh sách được cấp phép; người xem tự đánh giá qua tên nhà cung cấp. Đây là một phần của việc xem tệp nên không ghi nhật ký riêng.
- **Nội dung chữ:** chữ hệ thống đã đọc được (lớp chữ PDF hoặc OCR), cũng tô sáng; hữu ích với ảnh scan. Mở tab này ghi `DOCUMENT_VIEWED` như mở tệp.
- **Lịch sử** (kiểm soát viên và quản trị): dòng thời gian của riêng tài liệu này, mới nhất trước, nhóm theo ngày: ai tải lên, thêm phiên bản, sửa thông tin, **xem**, **tải xuống** (kể cả tải qua ZIP cả hồ sơ), lúc nào, từ địa chỉ IP nào; kèm số lượt xem, lượt tải và số người đã mở. Khác trang Nhật ký, tab này hiện cả thao tác của người ngoài chi nhánh (như quản trị) trên tài liệu. Hiện tối đa 500 sự kiện gần nhất; xem lịch sử không ghi nhật ký.
- **So sánh phiên bản** (khi có từ 2 phiên bản): hai phiên bản cạnh nhau và phần chữ thêm/bớt giữa chúng.
- Lịch sử phiên bản và tải xuống.

### 5.8. Cảnh báo hết hạn
- Tài liệu có **ngày hết hạn trong 30 ngày tới** được tính là **sắp hết hạn**; ngày hết hạn đã qua là **đã hết hạn**.
- Trang Tổng quan hiện số lượng hai nhóm này và danh sách tài liệu sắp hết hạn để nhân viên liên hệ khách hàng bổ sung.
- Từ trang Tra cứu có thể lọc đúng các nhóm này (cửa sổ ngày tùy chỉnh 1–365 ngày qua API).
- Hệ thống chỉ cảnh báo trên giao diện, không gửi email hay tin nhắn.

### 5.9. Tổng quan
Số khách hàng; số hồ sơ theo từng trạng thái; số tài liệu và số tải lên trong tháng; số sắp hết hạn, đã hết hạn; số tệp đang chờ quét; tài liệu theo loại; danh sách sắp hết hạn (xuất Excel được), **tài liệu bạn mở gần đây** (lấy từ nhật ký xem/tải của chính người dùng trong 90 ngày) và tài liệu mới cập nhật. Quản trị thấy thêm bảng số liệu theo chi nhánh. Nhân viên và kiểm soát viên chỉ thấy số của chi nhánh mình.

**Biểu đồ theo tháng** (giờ Việt Nam, rê chuột để xem số):
- **Tệp tải lên** 12 tháng qua (tài liệu mới và phiên bản mới).
- **Lượt xem và tải xuống** 12 tháng qua, đếm từ nhật ký.
- **Giấy tờ sắp hết hạn** từ tháng này đến 11 tháng tới, theo ngày hết hạn (tài liệu đã xóa không tính), để chuẩn bị nhắc khách hàng bổ sung.

Thẻ Tài liệu ghi thêm **dung lượng đang lưu** (tổng kích thước mọi phiên bản của tài liệu chưa xóa).

### 5.10. Tải cả hồ sơ
Trong trang hồ sơ, **Tải cả hồ sơ (ZIP)** gói phiên bản hiện hành của mọi tài liệu, đặt tên `01 - <tên tài liệu>.pdf`…, kèm tệp Excel **Danh mục tài liệu** (loại, số hiệu, ngày, thẻ, phiên bản, tên tệp gốc, SHA-256). Tệp đang quét hoặc nhiễm mã độc có trong danh mục nhưng không được đưa vào ZIP. Ghi nhật ký `DOSSIER_EXPORTED` và một dòng `DOCUMENT_DOWNLOADED` cho từng tệp, như khi tải từng tệp.

### 5.11. Tiện ích giao diện
- **In bìa có mã QR:** trong trang hồ sơ, **In bìa có mã QR** mở một trang A4 gồm mã hồ sơ, tên hồ sơ, khách hàng, mã số thuế, chi nhánh, trạng thái, ngày lập, **mã QR** và **mục lục tài liệu** (số thứ tự, tên, loại, số hiệu, ngày ban hành, ngày hết hạn). Kẹp trang này lên bìa hồ sơ giấy. Quét mã QR bằng điện thoại sẽ mở đúng hồ sơ trên hệ thống; mã chỉ chứa đường dẫn, người quét **vẫn phải đăng nhập** và chỉ xem được nếu đúng chi nhánh. Sau khi đăng nhập, hệ thống đưa người dùng về đúng trang họ định mở (áp dụng cho mọi đường dẫn trong hệ thống).
- **Phím tắt:** `/` hoặc `Ctrl+K` để tìm kiếm; `G` rồi `T`/`S`/`K`/`H`/`N` để sang Tổng quan, Tra cứu, Khách hàng, Hồ sơ, Nhật ký; `?` để xem danh sách.
- **Giao diện sáng/tối:** nút ở đầu trang, chọn sáng, tối hoặc theo hệ điều hành; lưu trên trình duyệt.

### 5.12. Quản trị
- **Người dùng:** tạo, sửa họ tên/email/vai trò/chi nhánh, khóa/mở khóa, đặt lại mật khẩu, tắt xác thực 2 lớp.
- **Chi nhánh:** tạo, sửa tên/địa chỉ, ngừng hoạt động.
- **Loại tài liệu:** thêm, sửa tên/mô tả/cờ có ngày hết hạn/thứ tự hiển thị, ngừng sử dụng.
- **Chuyển khách hàng** sang chi nhánh khác (kéo theo hồ sơ).

## 5b. Chức năng nổi bật (phiên bản 0.3)

### 5b.1. Danh mục giấy tờ theo loại hồ sơ
- Quản trị khai báo **loại hồ sơ** (Mở tài khoản, Vay vốn, Bảo lãnh, Thay đổi thông tin…) và danh mục loại tài liệu bắt buộc hoặc tùy chọn của từng loại.
- Khi tạo hồ sơ, nhân viên chọn loại hồ sơ (không đổi được sau khi hồ sơ rời trạng thái Đang bổ sung). Thẻ **Danh mục giấy tờ** cho biết từng mục: **Đã có**, **Còn thiếu**, **Hết hạn** hoặc **Bị trả lại**, kèm thanh tiến độ ở danh sách hồ sơ.
- Kiểm soát viên chỉ xác nhận **Đã đủ** khi mọi mục bắt buộc đã có bản còn hạn và không bị trả lại; nếu không, hệ thống liệt kê giấy tờ còn thiếu (`DOSSIER_INCOMPLETE`). Hồ sơ không chọn loại giữ quy tắc cũ.

### 5b.2. Kiểm soát viên rà soát từng tài liệu
- Mỗi tài liệu có trạng thái rà soát **Chờ rà soát / Đã chấp nhận / Bị trả lại**. Kiểm soát viên chấp nhận hoặc trả lại (bắt buộc ghi lý do) ngay trong trình xem.
- Nhân viên thấy tài liệu bị trả lại ở mục **Việc cần làm** trên trang tổng quan và lọc được ở trang tra cứu. Thêm phiên bản mới hoặc sửa thông tin đưa tài liệu về **Chờ rà soát**.
- Hồ sơ còn tài liệu bị trả lại thì chưa xác nhận đủ được (`DOSSIER_HAS_REJECTED`).

### 5b.3. Giấy tờ pháp lý dùng chung
- Mỗi khách hàng có một **hồ sơ pháp lý dùng chung** (mã `PL-<MST>`) chứa ĐKKD, điều lệ, giấy tờ người đại diện… Hồ sơ này luôn mở, không xác nhận hay lưu trữ.
- Hồ sơ nghiệp vụ **liên kết** tới các giấy tờ đó thay vì tải lại. Giấy tờ liên kết được tính vào danh mục, đối chiếu chéo, tải ZIP và niêm phong. Khi giấy tờ có phiên bản mới hơn lúc kiểm soát viên xác nhận, hồ sơ hiện nhắc **có bản mới**.
- Trình xem tài liệu cho biết giấy tờ đang được dùng ở những hồ sơ nào.

### 5b.4. Đối chiếu chéo nội dung giấy tờ
Từ chữ trích xuất (PDF, OCR) của các tài liệu trong hồ sơ, hệ thống tìm điểm mâu thuẫn và xếp theo mức độ:

| Quy tắc | Mức |
|---|---|
| Mã số thuế trên giấy tờ khác mã số thuế khách hàng | Nghiêm trọng |
| Giấy ủy quyền đã hết hạn | Nghiêm trọng |
| Người ủy quyền không phải người đại diện theo ĐKKD mới nhất | Cần xem |
| Người ký hợp đồng không phải người đại diện hoặc người được ủy quyền | Cần xem |
| Giấy tờ tùy thân không phải của người đại diện | Cần xem |
| Chữ ký số trên PDF không phải của người đại diện | Cần xem |
| Vốn điều lệ khác nhau giữa ĐKKD và điều lệ | Cần xem |
| Địa chỉ trụ sở khác nhau | Lưu ý |

Kết quả là gợi ý để kiểm soát viên kiểm tra, không chặn việc xác nhận.

### 5b.5. Cảnh báo truy cập bất thường
- Mỗi 5 phút hệ thống đọc nhật ký và tạo cảnh báo theo các quy tắc: xem/tải quá nhiều tài liệu trong thời gian ngắn, mở tài liệu ngoài giờ làm việc, mở hồ sơ của quá nhiều khách hàng trong ngày, xuất ZIP/Excel nhiều lần, đăng nhập sai nhiều lần. Quản trị chỉnh ngưỡng và cửa sổ thời gian của từng quy tắc.
- Kiểm soát viên xem cảnh báo của chi nhánh mình, đánh dấu **Đã xử lý** hoặc **Bỏ qua** kèm ghi chú; không ai tự đóng cảnh báo về chính mình.

### 5b.6. Đóng dấu người xem (watermark)
- Tệp PDF, JPEG, PNG khi xem hoặc tải được in mờ chéo trang: họ tên, tên đăng nhập, chi nhánh, thời điểm và địa chỉ IP người mở. Ảnh chụp màn hình hay bản in bị lộ ra ngoài vẫn truy được nguồn.
- PDF có chữ ký số được đóng dấu bằng bản cập nhật bổ sung nên chữ ký gốc vẫn kiểm tra được. Quản trị tắt đóng dấu cho từng loại tài liệu; kiểm soát viên mở được **bản gốc** khi cần đối chiếu (vẫn ghi nhật ký).

### 5b.7. Mượn quyền xem hồ sơ chi nhánh khác
- Nhân viên, kiểm soát viên nhập **mã hồ sơ** của chi nhánh khác, ghi lý do (ít nhất 10 ký tự) và số giờ (1–72).
- Kiểm soát viên chi nhánh sở hữu (hoặc quản trị) duyệt hay từ chối (bắt buộc lý do), và thu hồi được bất cứ lúc nào. Quyền tự hết hạn.
- Trong thời hạn, người được duyệt **chỉ đọc** hồ sơ và tài liệu (kể cả giấy tờ liên kết); mọi lượt xem vẫn ghi nhật ký và được đóng dấu như thường. Không xin được quyền cho hồ sơ pháp lý dùng chung.

### 5b.8. Niêm phong số khi chuyển lưu trữ
- Khi hồ sơ được chuyển **Lưu trữ**, hệ thống lập **bản kê** gồm mọi tệp (phiên bản, kích thước, SHA-256, kể cả giấy tờ liên kết) và mục nhật ký ghi việc lưu trữ, rồi tạo **biên bản niêm phong PDF** ký số bằng dấu niêm phong của hệ thống.
- Dấu niêm phong là khóa RSA và chứng thư tự cấp, tạo ở lần dùng đầu tại `<CG_STORAGE_ROOT>/seal/seal.p12`, mật khẩu suy ra từ `CG_STORAGE_KEY`. Triển khai thật nên thay bằng chứng thư của CA nội bộ hoặc HSM.
- **Kiểm tra niêm phong** đọc lại từng tệp và so mã băm, kiểm tra bản kê, chữ ký trên biên bản và mục nhật ký; chỉ ra tệp nào đã khác lúc niêm phong. Hồ sơ lưu trữ trước khi có chức năng này được kiểm soát viên niêm phong bổ sung.

### 5b.9. Quản lý hồ sơ giấy
- Kiểm soát viên khai báo **vị trí kho** của chi nhánh (mã, mô tả như "Kho tầng 2 – Tủ A – Ngăn 1", sức chứa tùy chọn).
- Nhân viên xếp bản giấy của hồ sơ vào một vị trí, ghi nhận **cho mượn** (người mượn, đơn vị, mục đích, hạn trả tối đa 90 ngày) và **nhận trả** (ghi chú tình trạng). Mỗi hồ sơ chỉ có một lượt mượn đang mở.
- Trang **Kho hồ sơ giấy** liệt kê hồ sơ đang được mượn và quá hạn; số hồ sơ quá hạn hiện ở mục Việc cần làm.

### 5b.10. Thời hạn lưu trữ và tiêu hủy
- Mỗi loại tài liệu có **thời hạn lưu trữ** tính từ ngày hồ sơ vào lưu trữ (mặc định 10 năm; hợp đồng, phụ lục, bảo lãnh 20 năm; khác 5 năm; hoặc vĩnh viễn). Đây là giá trị ví dụ, ngân hàng chỉnh theo quy định nội bộ. Hồ sơ lưu đến ngày dài nhất trong các tài liệu của nó.
- Kiểm soát viên **phong tỏa** hồ sơ (điều tra, tranh chấp, thanh tra) kèm căn cứ; hồ sơ phong tỏa không được tiêu hủy, đề xuất đang chờ bị hủy.
- Hồ sơ hết hạn: kiểm soát viên **đề xuất tiêu hủy**, một **quản trị viên khác** duyệt hoặc từ chối (bắt buộc lý do). Khi duyệt, hệ thống xóa vĩnh viễn tệp, ảnh thu nhỏ và nội dung chữ; giữ thông tin mô tả, nhật ký, niêm phong và **biên bản tiêu hủy PDF ký số** liệt kê từng tệp đã hủy. Hồ sơ chuyển trạng thái **Đã tiêu hủy**.
- Trang **Thời hạn lưu trữ** liệt kê hồ sơ đến hạn, chờ duyệt, đang phong tỏa và đã tiêu hủy.

### 5b.11. Trích thông tin bằng AI (gọi qua mạng, chỉ gợi ý)
**Nguyên tắc: AI chỉ gợi ý, không tự lưu gì.** Máy chủ gọi Gemini API của Google, mô hình `gemini-3.5-flash-lite` (đổi bằng `CG_AI_MODEL`); khóa nằm trong cấu hình máy chủ (`CG_AI_KEY`), trình duyệt không bao giờ thấy khóa.

**Dữ liệu gửi ra ngoài:** loại tài liệu và tối đa 6.000 ký tự đầu của phần chữ đọc được. Không gửi tệp gốc, tên người dùng hay dữ liệu khác trong kho; nhưng phần chữ có thể chứa tên, mã số thuế, số tiền của khách hàng. Với gói miễn phí, Google được dùng nội dung gửi lên để cải thiện sản phẩm, nên bản demo chỉ dùng giấy tờ hư cấu. Triển khai thật cần gói trả phí và ngân hàng chấp thuận việc gửi dữ liệu ra ngoài, hoặc tắt AI bằng `CG_AI_ENABLED=false`. Màn hình tải lên ghi rõ chữ của tài liệu được gửi đi.

> Đến 27/12/2026, phần này dùng Qwen 2.5 3B chạy bằng Ollama trên máy chủ, dữ liệu không ra ngoài.

- **Khi nào chạy:** sau bước đọc chữ và điền theo quy tắc (mục 5.3a), máy chủ gửi chữ của tệp cho mô hình, **chạy nền**. Người dùng vẫn nhập tiếp trong lúc chờ. Mô hình đọc từng tài liệu một; các tài liệu khác xếp hàng. Khi gọi quá nhanh so với giới hạn của gói, máy chủ tự chờ rồi gọi lại.
- **Trường được đọc** theo loại tài liệu (mô hình bắt buộc trả về JSON theo khuôn cố định):
  - Mọi loại: số hiệu, ngày ban hành, ngày hết hạn.
  - Hợp đồng: bên vay / khách hàng, số tiền, lãi suất, thời hạn, tài sản bảo đảm.
  - Giấy chứng nhận ĐKKD: mã số thuế, tên doanh nghiệp, người đại diện theo pháp luật, vốn điều lệ, địa chỉ trụ sở.
  - Giấy ủy quyền: người ủy quyền, người được ủy quyền, phạm vi ủy quyền (thời hạn là ngày hết hạn).
  - Thư bảo lãnh: số tiền, bên thụ hưởng (thời hạn là ngày hết hạn).
- **Chống AI bịa số:** mỗi giá trị phải (1) **đúng định dạng**: mã số thuế 10 hoặc 13 chữ số, ngày hợp lệ, số tiền dương, lãi suất từ 0 đến 100%, họ tên 2–7 chữ không có số; và (2) **có trong chữ gốc** của tài liệu (không phân biệt hoa thường; ngày so theo giá trị nên "ngày 05 tháng 03 năm 2026" khớp "05/03/2026"; số tiền so theo giá trị, kể cả số tiền chỉ viết bằng chữ như "ba tỷ đồng"). Giá trị không qua được bị **bỏ, để trống**, và được liệt kê kèm lý do. Với số tiền, hệ thống đọc phần "Bằng chữ" ngay sau con số; nếu hai phần khác nhau, giá trị vẫn hiện nhưng độ tin cậy bị hạ xuống thấp và ghi rõ chênh lệch.
- **Kết hợp AI với quy tắc:** AI và bộ quy tắc cùng đọc, gợi ý là kết quả chung của hai bên.
  - Hai bên khớp nhau, hoặc chỉ AI đọc được: lấy giá trị AI (đã qua kiểm tra ở trên).
  - AI bỏ trống hoặc giá trị AI bị loại: lấy giá trị quy tắc, chỉ khi trong tài liệu có nhãn chỉ rõ giá trị đó (với ngày chỉ đoán được thì vẫn để trống).
  - Hai bên khác nhau: lấy giá trị AI, trừ khi quy tắc có căn cứ rõ hơn: ngày của quy tắc có nhãn rõ hơn hẳn; vốn điều lệ; mã số thuế và số hiệu trên ĐKKD; AI chép thiếu phần cuối họ tên.
  - Ngày hết hạn không sau ngày ban hành thì bị bỏ.
- **Độ tin cậy** do hệ thống tính từ các phép kiểm tra trên, **không phải mô hình tự chấm**: khớp nguyên văn 75 điểm (chỉ khớp khi bỏ dấu: 60); định dạng chặt (ngày, tiền, tỷ lệ, mã số thuế) +5; số tiền khớp phần bằng chữ +10; khớp quy tắc cũ +15, khác quy tắc cũ −25; giá trị chỉ quy tắc đọc được tối đa 70; số tiền lệch phần bằng chữ tối đa 35. Từ 80 trở lên là **cao**, 55–79 **trung bình**, dưới 55 **thấp**.
- **Người dùng thấy gì:** số hiệu và ngày được điền vào ô còn trống, kèm nhãn "AI gợi ý" (hoặc "Quy tắc gợi ý" khi giá trị lấy từ quy tắc) và độ tin cậy; các trường riêng của loại tài liệu nằm trong khung **Thông tin chính**. Bên cạnh là **nội dung chữ của tài liệu**: bấm vào một ô thì khung chữ cuộn tới và tô sáng đoạn gốc chứa giá trị đó.
- **Khác quy tắc cũ:** nếu ô đang có giá trị (do quy tắc điền hoặc người dùng nhập) khác giá trị được gợi ý, hệ thống **hiện cả hai** để người dùng chọn "Dùng giá trị AI" (hoặc "Dùng gợi ý") hay "Giữ nguyên"; AI không ghi đè.
- **Xác nhận rồi mới lưu:** mỗi gợi ý trong Thông tin chính giữ nhãn "AI gợi ý" đến khi người dùng bấm xác nhận (hoặc "Xác nhận tất cả") hoặc tự sửa. **Chỉ ô đã xác nhận hoặc tự nhập mới được lưu** cùng tài liệu; gợi ý chưa xác nhận bị bỏ khi tải lên. Máy chủ kiểm tra lại định dạng và lưu ở dạng chuẩn (số tiền là số đồng, lãi suất dạng "7,9%/năm"). Thông tin chính sửa được bằng **Sửa thông tin** trên tài liệu; ở đó có nút **Gợi ý thông tin bằng AI** để đọc lại tài liệu đã lưu.
- **Khi AI không dùng được** (chưa có khóa, khóa sai, mất mạng, hết lượt gọi, quá 90 giây): màn hình ghi lý do và **chỉ dùng quy tắc cũ** như trước; không chức năng nào bị chặn. Tắt hẳn bằng `CG_AI_ENABLED=false`.
- **Đối chiếu chéo (mục 5b.4)** dùng thông tin chính đã xác nhận (người đại diện, vốn điều lệ, địa chỉ, người ủy quyền, người được ủy quyền) trước; chỉ khi chưa có mới đọc chữ bằng quy tắc.
- **Trang Độ chính xác AI** (quản trị): chạy nền trên mọi tài liệu có chữ, so giá trị của riêng quy tắc, riêng AI và của kết quả kết hợp (giá trị người dùng thấy) với giá trị con người đã lưu (số hiệu, các ngày, thông tin chính đã xác nhận). Trang hiện tỷ lệ đúng của từng cách theo từng trường, số giá trị AI bịa đã bị chặn, thời gian trung bình và chi tiết từng tài liệu; lượt gần nhất được lưu lại (lượt chạy trước khi có phần kết hợp chỉ hiện hai cột cũ). Bắt đầu một lượt đánh giá được ghi nhật ký `AI_EVALUATION_STARTED`.
- Bước gợi ý không lưu tệp và không ghi nhật ký (như mục 5.3a); quyền xem hồ sơ vẫn được kiểm tra.

## 5c. Làm việc cùng nhau, nhìn toàn cảnh (phiên bản 0.4)

### 5c.1. Việc của tôi
Trang mở đầu ngày làm việc, lời chào theo buổi và tên người đăng nhập, rồi các thẻ việc, mỗi thẻ là một danh sách bấm thẳng tới tài liệu hoặc hồ sơ cần xử lý (việc của chính mình xếp trước):
- **Tài liệu bị trả lại cần sửa**, kèm lý do.
- **Hồ sơ đủ giấy tờ, chờ xác nhận** và **Tài liệu chưa rà soát** (chỉ kiểm soát viên, quản trị).
- **Hồ sơ treo lâu**: đang bổ sung, hơn 7 ngày không thay đổi.
- **Tệp đọc chữ lỗi hoặc bị chặn** (không đọc được chữ, nhiễm mã độc): nên chụp, quét lại.
- **Giấy tờ sắp hết hạn (30 ngày)**.
- **Hồ sơ giấy quá hạn trả**.
- **Yêu cầu xem hồ sơ chờ duyệt** (người duyệt được).
- **Ghi chú chưa xử lý trên tài liệu** (mục 5c.4).
Thẻ không có việc thì ẩn; hết việc thì trang ghi "Mọi việc đã xong". Trang tự làm mới khi có người khác thay đổi dữ liệu (mục 5c.3).

### 5c.2. Tìm nhanh mọi thứ (Ctrl K)
Phím **Ctrl K** (hoặc nút "Tìm nhanh" trên thanh đầu trang) mở một ô tìm duy nhất cho khách hàng (theo tên, mã số thuế), hồ sơ (theo mã, tên), tài liệu (theo tên, số hiệu) và các trang, lệnh của ứng dụng. Gõ không dấu, gõ tắt (mục 5c.9) đều được; mũi tên lên xuống để chọn, Enter để mở. Kết quả chỉ gồm những gì người dùng được xem (đúng chi nhánh, đúng quyền).

### 5c.3. Cập nhật tức thời và "ai đang xem"
- Ứng dụng giữ một kết nối thường trực tới máy chủ (Server-Sent Events). Khi ai đó tải lên, sửa, rà soát, chuyển trạng thái, ghi chú…, mọi người **cùng chi nhánh** (và quản trị) thấy màn hình của mình tự làm mới trong vòng một giây, không cần bấm tải lại. Nếu người khác vừa thay đổi chính hồ sơ mình đang mở, góc màn hình hiện thông báo ngắn ai đã làm gì.
- Thanh đầu trang có chấm trạng thái: **Trực tiếp** (đang nối), **Đang nối** (mất mạng, tự thử lại), **Ngoại tuyến**.
- Trên trang hồ sơ có dãy ảnh đại diện **những người khác đang mở hồ sơ này**, và tài liệu cụ thể họ đang xem. Hai người cùng sửa một hồ sơ biết nhau trước khi giẫm lên nhau.
- Thao tác chỉ xem (mở tệp, tải xuống, đăng nhập) không phát đi để không làm phiền. Khi phiên bị đăng xuất ở nơi khác, kết nối báo cho trình duyệt để quay về trang đăng nhập.

### 5c.4. Ghi chú trên trang tài liệu
- Khi xem tệp PDF hoặc ảnh, bấm **Ghi chú** rồi kéo chuột khoanh một vùng trên trang, viết nội dung, chọn màu (vàng, đỏ, xanh dương, xanh lá) và lưu. Ghi chú gắn với **phiên bản và trang** cụ thể; vùng khoanh lưu theo tỷ lệ trang nên vẫn đúng chỗ khi phóng to, thu nhỏ.
- Danh sách ghi chú bên cạnh tệp: bấm một ghi chú để cuộn tới đúng vùng; đánh dấu **Đã xử lý** hoặc mở lại; người viết hoặc kiểm soát viên xóa được. Ghi chú của phiên bản cũ vẫn hiện khi xem phiên bản đó.
- Người khác đang mở cùng tài liệu thấy ghi chú mới hiện ngay (mục 5c.3). Đây là cách kiểm soát viên chỉ đúng chỗ cần sửa thay vì viết mô tả dài khi trả lại.
- Ghi nhật ký: `ANNOTATION_ADDED`, `ANNOTATION_RESOLVED`, `ANNOTATION_REOPENED`, `ANNOTATION_DELETED`. Hồ sơ đã tiêu hủy không ghi chú được.

### 5c.5. Cỗ máy thời gian của hồ sơ
Nút **Cỗ máy thời gian** trên trang hồ sơ mở một thanh kéo theo thời gian, dựng lại từ nhật ký: tại mỗi thời điểm hồ sơ có những tài liệu nào, mỗi tài liệu ở phiên bản mấy, kết quả rà soát ra sao, hồ sơ ở trạng thái nào. Kéo về đầu thấy hồ sơ lúc mới lập (chưa có tài liệu); nút phát chạy lại toàn bộ quá trình. Dùng để trả lời "ngày ký hợp đồng, hồ sơ đã có giấy ủy quyền chưa?" mà không phải đọc nhật ký từng dòng.

### 5c.6. Sơ đồ quan hệ
- Trang **Sơ đồ quan hệ** vẽ khách hàng, hồ sơ, tài liệu và **con người** (người đại diện theo pháp luật, người từng là đại diện, người được ủy quyền) thành một mạng lưới. Con người được lấy từ giấy chứng nhận ĐKKD và giấy ủy quyền (thông tin chính đã xác nhận, hoặc đọc từ chữ nếu chưa có); cùng một người ở hai công ty được nhận ra theo họ tên chuẩn hóa.
- **Người liên quan nhiều công ty** được tô viền vàng và có bộ lọc riêng: ví dụ giám đốc công ty A đồng thời được ủy quyền giao dịch ở công ty B, một dấu hiệu cần biết khi thẩm định.
- Đường đỏ đứt nét nối các giấy tờ **mâu thuẫn** theo kết quả đối chiếu chéo (mục 5b.4).
- Kéo để di chuyển, cuộn để phóng to, bấm một nút để xem chi tiết và đi tới khách hàng, hồ sơ, tài liệu. Trên trang khách hàng, thẻ **Toàn cảnh khách hàng** hiện sơ đồ thu gọn quanh khách hàng đó và những công ty có chung người với họ.
- Chỉ gồm dữ liệu người dùng được xem.

### 5c.7. Dòng thời gian 360° của khách hàng
Trên trang khách hàng, thẻ **Toàn cảnh khách hàng → Dòng thời gian 360°** đặt mọi sự kiện của khách hàng lên một trục thời gian chia làn: hồ sơ (lập, đủ, lưu trữ), tài liệu (tải lên, phiên bản mới, rà soát), hiệu lực giấy tờ (ngày ban hành, ngày hết hạn, kể cả ngày trong tương lai), hồ sơ giấy (mượn, trả). Có vạch **hôm nay**, các mức xem Toàn bộ / 2 năm / 1 năm / 6 tháng, cuộn để phóng to, kéo để di chuyển, bấm một chấm để xem chi tiết và mở tài liệu.

### 5c.8. Bảng luồng hồ sơ (Kanban)
- Ba cột **Đang bổ sung → Đã đủ → Lưu trữ**, mỗi thẻ là một hồ sơ (mã, tên, khách hàng). Ô lọc theo mã, tên, khách hàng.
- Kéo thẻ sang cột khác để chuyển trạng thái. Trong lúc kéo, cột được phép tô xanh, cột không được phép tô đỏ theo vai trò. **Máy chủ vẫn kiểm tra lại** quyền và điều kiện (danh mục đủ, không có tệp nhiễm virus…): nếu bị từ chối, thẻ trở về chỗ cũ và hiện lý do của máy chủ. Không có đường tắt nào vượt quy tắc ở mục 4.

### 5c.9. Từ viết tắt khi tìm
- Ô tìm hiểu các từ viết tắt quen dùng trong ngân hàng: gõ "hdtd" tìm cả "hợp đồng tín dụng", "dkkd" tìm "đăng ký kinh doanh", "guq" tìm "giấy ủy quyền"… Dưới ô tìm hiện các chip giải thích từ nào đã được mở rộng.
- Quản trị quản lý danh sách ở trang **Từ viết tắt khi tìm** (thêm, sửa, xóa; có ô thử một câu tìm). Từ khóa 2–20 chữ cái hoặc số, không dấu. Ghi nhật ký `ABBREVIATION_SAVED`, `ABBREVIATION_DELETED`.

### 5c.10. Phân tích luồng và lịch hết hạn
- **Biểu đồ luồng (Sankey):** hồ sơ chảy từ loại hồ sơ, qua kết quả rà soát (có tài liệu từng bị trả lại hay không), tới trạng thái hiện nay; kèm số ngày trung bình ở mỗi chặng. Nhìn ra loại hồ sơ nào hay bị trả lại.
- **Lịch hết hạn:** mỗi ô là một ngày, màu càng đậm càng nhiều giấy tờ hết hạn hôm đó (đỏ: đã qua, vàng: sắp tới). Bấm một ngày để xem danh sách và mở giấy tờ.

### 5c.11. Sơ đồ kho hồ sơ giấy
Trang **Kho hồ sơ giấy** có sơ đồ phòng → tủ → ngăn dựng từ mã vị trí (ví dụ `T2-A-01` là tầng 2, tủ A, ngăn 01; `K1-01` là kho 1, ngăn 01). Mỗi ngăn hiện số hồ sơ đang xếp và hồ sơ đang cho mượn. Gõ tên khách hàng hoặc mã hồ sơ, ngăn chứa nó sáng lên và màn hình ghi "Tìm thấy ở …".

### 5c.12. Chuỗi chống sửa nhật ký, xem bằng mắt
Trang **Chuỗi chống sửa nhật ký** (quản trị) tải các dòng nhật ký mới nhất cùng mã băm và **tính lại SHA-256 ngay trong trình duyệt**, không tin máy chủ: mỗi dòng là một khối, nối với khối trước bằng mã băm, khớp thì xanh. Phần **Thử sửa lén** cho sửa nội dung một dòng (chỉ trên trình duyệt, không ghi gì vào máy chủ) để thấy mắt xích đứt ngay ở dòng đó; tích "kẻ gian tính lại dấu băm" thì dòng đó khớp lại nhưng **dòng ngay sau** đứt. Đó là lý do sửa một dòng bất kỳ đều lộ (mục 6).

### 5c.13. Scan cả xấp giấy tờ, nhận ra bản scan lại
- **Tách tệp:** khi khách đưa cả xấp giấy và chuyên viên scan một lần thành một tệp, bấm **Scan cả xấp giấy tờ** (hoặc "Tệp này gồm nhiều giấy tờ?" khi tải lên một PDF). Máy chủ:
  - **bỏ trang trắng** (tờ lót, mặt sau trống);
  - **xoay** trang bị lộn ngược hoặc nằm ngang, chọn hướng mà chữ đọc rõ nhất;
  - **cắt mép bàn** quanh tờ giấy khi chụp hoặc scan có nền bàn;
  - **đoán chỗ bắt đầu giấy tờ mới** theo quốc hiệu ở đầu trang, tên văn bản ở đầu trang (hợp đồng, giấy ủy quyền, bản sao căn cước, bảng kê…) hoặc "trang 1/n".
  Màn hình hiện dải ảnh thu nhỏ của từng trang và lý do; bấm vào khe giữa hai trang để thêm hoặc bỏ chỗ cắt. Mỗi phần có loại, tên, số hiệu, ngày gợi ý sẵn từ chữ đọc được; lưu một lần thành nhiều tài liệu, mỗi tài liệu vẫn qua quét virus, OCR, kiểm tra như tải lên thường. Ghi nhật ký `DOCUMENTS_SPLIT` cùng từng `DOCUMENT_UPLOADED`.
- **Bản scan lại:** khi tải lên một tệp khác tệp cũ về byte nhưng **cùng nội dung** với một tài liệu đã có của khách hàng (chữ khớp phần lớn và các con số: ngày, số tiền, số hiệu đều khớp; nếu không có chữ thì so dấu vân tay ảnh trang đầu), màn hình báo "Có vẻ là bản scan lại của …" với mức giống, và đề nghị **Thêm làm phiên bản N** của tài liệu đó thay vì tạo bản trùng. Vẫn có thể chọn "Vẫn lưu thành tài liệu mới". Hai hợp đồng cùng mẫu nhưng khác số tiền không bị nhận nhầm.

## 6. Nhật ký (audit)

Nhật ký chỉ được thêm, **không sửa, không xóa**. Mỗi dòng gồm: thời điểm, người thực hiện, chi nhánh, hành động, đối tượng, chi tiết và địa chỉ IP.

| Nhóm | Hành động được ghi |
|---|---|
| Phiên | `LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `PASSWORD_CHANGED`, `TWO_FACTOR_ENABLED`, `TWO_FACTOR_DISABLED` |
| Khách hàng | `CUSTOMER_CREATED`, `CUSTOMER_UPDATED` |
| Hồ sơ | `DOSSIER_CREATED`, `DOSSIER_UPDATED`, `DOSSIER_STATUS`, `DOSSIER_EXPORTED` |
| Tài liệu | `DOCUMENT_UPLOADED`, `DOCUMENT_VERSION_ADDED`, `DOCUMENT_UPDATED`, `DOCUMENT_DELETED`, **`DOCUMENT_VIEWED`**, **`DOCUMENT_DOWNLOADED`**, `DOCUMENTS_EXPORTED` |
| Quản trị | `USER_CREATED`, `USER_UPDATED`, `PASSWORD_RESET`, `BRANCH_CREATED`, `BRANCH_UPDATED`, `DOCUMENT_TYPE_CREATED`, `DOCUMENT_TYPE_UPDATED`, `DOSSIER_TYPE_CREATED`, `DOSSIER_TYPE_UPDATED`, `TWO_FACTOR_RESET`, `AUDIT_EXPORTED`, `AUDIT_VERIFIED`, `ACCESS_ALERT_RULES_UPDATED`, `AI_EVALUATION_STARTED` |
| Rà soát, liên kết | `DOCUMENT_REVIEWED`, `DOCUMENT_LINKED`, `DOCUMENT_UNLINKED` |
| Truy cập | `ACCESS_REQUESTED`, `ACCESS_APPROVED`, `ACCESS_REJECTED`, `ACCESS_REVOKED`, `ACCESS_ALERT_RESOLVED` |
| Ghi chú, tách tệp, từ viết tắt | `ANNOTATION_ADDED`, `ANNOTATION_RESOLVED`, `ANNOTATION_REOPENED`, `ANNOTATION_DELETED`, `DOCUMENTS_SPLIT`, `ABBREVIATION_SAVED`, `ABBREVIATION_DELETED` |
| Lưu trữ | `DOSSIER_SEALED`, `DOSSIER_SEAL_VERIFIED`, `STORAGE_LOCATION_CREATED`, `STORAGE_LOCATION_UPDATED`, `DOSSIER_LOCATION_SET`, `DOSSIER_LENT`, `DOSSIER_RETURNED`, `DOSSIER_LEGAL_HOLD`, `DOSSIER_DISPOSAL_PROPOSED`, `DOSSIER_DISPOSAL_REJECTED`, `DOSSIER_DISPOSED` |

Việc ghi cả thao tác **xem** và **tải xuống** cho phép trả lời "ai đã mở giấy tờ của khách hàng X". Kiểm soát viên xem nhật ký chi nhánh mình, quản trị xem toàn bộ; lọc theo người dùng, hành động, đối tượng, chi nhánh (quản trị) và khoảng thời gian (theo giờ Việt Nam); xuất Excel theo bộ lọc (tối đa 10.000 dòng).

### Chống sửa nhật ký
- Mỗi dòng có **số thứ tự liên tục** và **mã băm SHA-256** tính từ nội dung của nó cộng mã băm của dòng trước, tạo thành một chuỗi. Cơ sở dữ liệu tự tính khi ghi, và **từ chối mọi lệnh sửa, xóa** trên bảng nhật ký.
- Quản trị bấm **Kiểm tra toàn vẹn** ở trang Nhật ký: hệ thống tính lại toàn bộ chuỗi và báo **toàn vẹn**, hoặc chỉ ra **dòng đầu tiên bị sai** và lý do (nội dung bị sửa, thiếu dòng ngay trước, liên kết không khớp). Cách này phát hiện cả trường hợp ai đó có quyền quản trị cơ sở dữ liệu tắt lớp bảo vệ để sửa.
- Xóa các dòng **mới nhất** không làm gãy chuỗi, nên mỗi lần kiểm tra đạt, trình duyệt ghi nhớ số và mã băm của dòng cuối (**mốc**) và gửi lại ở lần sau; nếu dòng mốc không còn như cũ, kết quả báo bị can thiệp. Có thể chép mã băm dòng cuối ra giấy hoặc biên bản để đối chiếu độc lập.
- Trang **Chuỗi chống sửa nhật ký** (mục 5c.12) cho xem từng mắt xích và thử sửa lén ngay trên trình duyệt.
- Mỗi lần kiểm tra được ghi `AUDIT_VERIFIED`. Nhật ký có sẵn trước phiên bản này được nối chuỗi theo thứ tự ghi khi nâng cấp.

## 7. Thông báo lỗi nghiệp vụ

| Mã | Khi nào | Thông báo |
|---|---|---|
| `DUPLICATE` | Trùng mã số thuế, tên đăng nhập, mã chi nhánh, mã loại | Giá trị này đã tồn tại trong hệ thống |
| `DOSSIER_LOCKED` | Thêm/sửa/xóa tài liệu khi hồ sơ không ở Đang bổ sung | Chỉ hồ sơ đang bổ sung mới được thêm, sửa hoặc xóa tài liệu |
| `DOSSIER_ARCHIVED` | Sửa hồ sơ đã lưu trữ | Hồ sơ đã lưu trữ, không thể sửa |
| `DOSSIER_EMPTY` | Xác nhận đủ hồ sơ chưa có tài liệu | Hồ sơ chưa có tài liệu nào |
| `DOSSIER_NOT_CLEAN` | Xác nhận đủ khi còn tệp đang quét/nhiễm | Còn tài liệu đang quét virus hoặc bị nhiễm mã độc |
| `INVALID_TRANSITION` | Chuyển trạng thái sai sơ đồ | Không thể chuyển hồ sơ từ … sang … |
| `FILE_SCANNING` | Mở tệp đang quét | Tệp đang được quét virus |
| `FILE_INFECTED` | Mở tệp nhiễm mã độc | Tệp bị phát hiện mã độc nên không thể mở |
| `RATE_LIMITED` | Đăng nhập sai quá 5 lần | Hãy thử lại sau 15 phút |
| `TWO_FACTOR_REQUIRED` | Mật khẩu đúng, tài khoản bật 2 lớp | Nhập mã 6 số trong ứng dụng xác thực |
| `INVALID_TWO_FACTOR_CODE` | Mã xác thực sai, hết hạn hoặc đã dùng | Mã xác thực không đúng hoặc đã hết hạn |
| 403 | Thao tác vượt vai trò | Chỉ kiểm soát viên/quản trị viên được thực hiện |
| 404 | Dữ liệu ngoài chi nhánh hoặc không tồn tại | Không tìm thấy |
| `DOSSIER_INCOMPLETE` | Xác nhận đủ khi thiếu giấy tờ bắt buộc | Hồ sơ còn thiếu giấy tờ bắt buộc: … |
| `DOSSIER_HAS_REJECTED` | Xác nhận đủ khi còn tài liệu bị trả lại | Còn N tài liệu bị trả lại chưa được sửa |
| `LEGAL_DOSSIER` | Xác nhận/lưu trữ hồ sơ pháp lý dùng chung | Hồ sơ pháp lý của khách hàng luôn mở để cập nhật |
| `ACCESS_ALREADY_REQUESTED`, `ACCESS_DECIDED` | Xin quyền trùng, duyệt yêu cầu đã xử lý | … |
| `ALERT_CLOSED` | Xử lý cảnh báo đã đóng | Cảnh báo đã được xử lý |
| `DOSSIER_ALREADY_SEALED`, `DOSSIER_NOT_ARCHIVED` | Niêm phong lại, niêm phong hồ sơ chưa lưu trữ | … |
| `NO_LOCATION`, `LOCATION_FULL`, `DOSSIER_LENT`, `LOAN_RETURNED` | Cho mượn khi chưa xếp kho, vị trí đã đầy, đang được mượn, trả hai lần | … |
| `RETENTION_NOT_ENDED`, `RETENTION_PERMANENT`, `LEGAL_HOLD`, `DISPOSAL_PENDING`, `DISPOSAL_DECIDED` | Đề xuất/duyệt tiêu hủy sai điều kiện | Hồ sơ phải lưu trữ đến hết ngày …, đang bị phong tỏa… |
| `DATABASE_UNAVAILABLE` (503) | Máy chủ không kết nối được cơ sở dữ liệu | Máy chủ tạm thời không kết nối được cơ sở dữ liệu. Hãy thử lại sau ít phút. |

Lỗi trả về dạng RFC 9457 (`application/problem+json`) có `code`, `detail` tiếng Việt và `field` để giao diện đánh dấu đúng ô nhập.

## 8. Dữ liệu demo

Khi chạy với profile `demo`: chi nhánh **B01 Hà Nội** và **B02 TP.HCM**; tài khoản `demo.staff`, `demo.supervisor` (B01), `demo.staff2`, `demo.supervisor2` (B02), `demo.admin`, mật khẩu lấy từ biến `CG_DEMO_PASSWORD` trong `.env`; 3 khách hàng và 2 hồ sơ mẫu.

## 9. Phụ lục kỹ thuật

### Cơ sở dữ liệu
21 bảng, tạo bởi các tệp `V1`–`V18` trong `apps/api/src/main/resources/db/migration`: `branches`, `users`, `sessions`, `customers`, `dossiers`, `document_types`, `documents`, `document_versions`, `audit_logs`, `saved_searches`; từ 0.3 thêm `dossier_types`, `dossier_type_requirements`, `dossier_document_links`, `access_alert_rules`, `access_alerts`, `access_grants`, `dossier_seals`, `storage_locations`, `dossier_loans`, `dossier_disposals`; từ 0.4 thêm `extraction_evaluations` và cột `documents.details` (thông tin chính đã xác nhận, dạng JSON). Chỉ mục tìm kiếm dùng `pg_trgm` và `unaccent` trên hai cột do trigger cập nhật: `documents.search_text` (mọi thứ, kể cả nội dung chữ) và `documents.search_meta` (chỉ thông tin mô tả, dùng để so gần đúng).

### Lưu trữ tệp
Mỗi phiên bản là một tệp trong `CG_STORAGE_ROOT`, mã hóa AES-256-GCM bằng `CG_STORAGE_KEY` (gắn với mã phiên bản, nên chép tệp sang tên khác sẽ không mở được). Tệp lưu trước khi có khóa vẫn đọc được và được mã hóa dần khi khởi động. **Mất khóa là mất tệp**: khóa phải được sao lưu riêng.

### Sao lưu và khôi phục
`scripts/backup.ps1` sao cơ sở dữ liệu (`pg_dump`) và toàn bộ tệp vào một thư mục theo ngày giờ, kèm `manifest.json` (số tệp, SHA-256 bản dump, dấu vân tay của khóa). `scripts/restore.ps1 -From <thư mục>` kiểm tra bản sao lưu và khóa rồi mới thay dữ liệu.

### API chính (`/api/v1`)

| Nhóm | Endpoint |
|---|---|
| Phiên | `GET /session`, `POST /session/login`, `POST /session/logout`, `POST /session/password`, `POST /session/two-factor/setup|enable|disable` |
| Quản trị | `GET/POST /users`, `PUT /users/{id}`, `POST /users/{id}/password`, `POST /users/{id}/two-factor/reset`, `GET/POST /branches`, `PUT /branches/{id}`, `GET/POST /document-types`, `PUT /document-types/{code}` |
| Khách hàng | `GET/POST /customers`, `GET/PUT /customers/{id}` |
| Hồ sơ | `GET/POST /dossiers`, `GET/PUT /dossiers/{id}`, `POST /dossiers/{id}/status`, `GET /dossiers/{id}/export.zip` |
| Tài liệu | `POST /dossiers/{id}/documents` (multipart), `POST /dossiers/{id}/documents/check` (đọc trước để điền sẵn), `GET /documents` (tra cứu), `GET/PUT/DELETE /documents/{id}`, `POST /documents/{id}/versions`, `GET /documents/{id}/versions/{n}/content`, `GET /documents/{id}/versions/{n}/text`, `GET /documents/{id}/versions/{n}/signatures`, `GET /documents/{id}/history`, `GET /documents/{id}/thumbnail`, `GET /documents/export.xlsx`, `GET /documents/recent`, `GET/POST /saved-searches`, `DELETE /saved-searches/{id}` |
| Loại hồ sơ, đối chiếu | `GET/POST /dossier-types`, `PUT /dossier-types/{code}`, `GET /dossiers/{id}/checklist`, `GET /dossiers/{id}/consistency`, `POST /documents/{id}/review` |
| Pháp lý dùng chung | `GET /customers/{id}/legal`, `GET/POST /dossiers/{id}/links`, `DELETE /dossiers/{id}/links/{documentId}`, `GET /documents/{id}/usages` |
| Truy cập | `GET /access-alerts`, `POST /access-alerts/{id}/resolve`, `POST /access-alerts/scan`, `GET /access-alert-rules`, `PUT /access-alert-rules/{code}`, `GET/POST /access-requests`, `POST /access-requests/{id}/decide`, `POST /access-requests/{id}/revoke` |
| Niêm phong | `GET/POST /dossiers/{id}/seal`, `POST /dossiers/{id}/seal/verify`, `GET /dossiers/{id}/seal/record.pdf` |
| Hồ sơ giấy | `GET/POST /storage-locations`, `PUT /storage-locations/{id}`, `GET /dossiers/{id}/paper`, `PUT /dossiers/{id}/location`, `POST /dossiers/{id}/loans`, `POST /loans/{id}/return`, `GET /loans?status=open|overdue` |
| Lưu trữ, tiêu hủy | `GET /retention?view=due|proposed|held|disposed|all`, `GET /dossiers/{id}/retention`, `PUT /dossiers/{id}/legal-hold`, `POST /dossiers/{id}/disposal`, `POST /disposals/{id}/decide`, `GET /disposals/{id}/record.pdf` |
| Trích thông tin bằng AI | `GET /extraction/status`, `GET /extraction/fields`, `POST /dossiers/{id}/documents/ai-extract` (chữ đã đọc và loại tài liệu), `POST /documents/{id}/ai-extract`, `GET /extraction/evaluations/latest`, `POST /extraction/evaluations`, `POST /extraction/evaluations/{id}/cancel` |
| Báo cáo | `GET /dashboard`, `GET /audit-logs`, `GET /audit-logs/export.xlsx`, `GET /audit-logs/verify`, `GET /audit-logs/chain`, `GET /reports/flow`, `GET /reports/expiry-calendar`, `GET /storage-map`, `GET /my-work` |
| Toàn cảnh | `GET /graph?customerId=`, `GET /customers/{id}/timeline`, `GET /dossiers/{id}/replay` |
| Trực tiếp, ghi chú | `GET /live` (Server-Sent Events: `hello`, `change`, `presence`, `signed-out`), `GET/POST /live/presence`, `GET/POST /documents/{id}/annotations`, `POST /annotations/{id}/resolve`, `DELETE /annotations/{id}` |
| Tìm nhanh, viết tắt | `GET /quick-search?q=`, `GET /abbreviations`, `GET /abbreviations/expand?q=`, `POST /abbreviations`, `PUT/DELETE /abbreviations/{key}` |
| Scan cả xấp | `POST /dossiers/{id}/documents/analyze-scan` (multipart: trả các trang, chỗ cắt, tệp đã làm sạch), `POST /dossiers/{id}/documents/split` (multipart: tệp đã làm sạch + các phần); `POST /dossiers/{id}/documents/check` trả thêm `nearDuplicates` |

Đăng nhập dùng cookie `da-session` (HttpOnly) và header `X-CSRF-Token` cho mọi thao tác ghi.
