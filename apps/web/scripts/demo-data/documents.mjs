// Templates for the demo documents: realistic Vietnamese business and banking paperwork, rendered to PDF or to a
// "photographed" image by seed.mjs. Every company, person, number and certificate here is made up for the demo.

export const BANK = {
  name: 'Ngân hàng TMCP Hưng Thịnh',
  short: 'HTBank',
  swift: 'HTBKVNVX',
  hotline: '1900 6868',
};

const pad = (n) => String(n).padStart(2, '0');
export const dmy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const words = (d) => `ngày ${pad(d.getDate())} tháng ${pad(d.getMonth() + 1)} năm ${d.getFullYear()}`;
export const money = (n) => Math.round(n).toLocaleString('de-DE');

const CSS = `
  @page { size: A4; margin: 18mm 18mm 20mm 25mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 13pt; line-height: 1.42; color: #111; margin: 0; }
  p { margin: 0 0 6pt; text-align: justify; }
  h1 { font-size: 15pt; text-align: center; text-transform: uppercase; margin: 14pt 0 4pt; }
  h2 { font-size: 13pt; margin: 10pt 0 4pt; text-transform: uppercase; }
  h3 { font-size: 13pt; margin: 8pt 0 3pt; }
  .sub { text-align: center; font-style: italic; margin-bottom: 10pt; }
  .center { text-align: center; } .right { text-align: right; } .b { font-weight: bold; } .i { font-style: italic; }
  .head { display: grid; grid-template-columns: 42% 58%; text-align: center; font-size: 12.5pt; }
  .head .l b, .head .r b { display: block; }
  .head .r u { text-decoration: none; border-bottom: 1px solid #111; font-weight: bold; }
  .head .date { font-style: italic; margin-top: 6pt; }
  table { border-collapse: collapse; width: 100%; margin: 4pt 0 8pt; font-size: 12pt; }
  td, th { border: 1px solid #333; padding: 3pt 5pt; vertical-align: top; }
  th { background: #eee; }
  table.plain td { border: none; padding: 1pt 4pt 1pt 0; }
  td.n { text-align: right; white-space: nowrap; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; text-align: center; margin-top: 16pt; page-break-inside: avoid; }
  .sign .name { margin-top: 62pt; font-weight: bold; }
  .box { border: 1px solid #333; padding: 6pt 8pt; margin: 8pt 0; page-break-inside: avoid; }
  .stamp { display: inline-block; border: 2px solid #b22; color: #b22; padding: 2pt 8pt; transform: rotate(-6deg); font-weight: bold; }
  .break { page-break-before: always; }
  .check::before { content: '☒ '; } .uncheck::before { content: '☐ '; }
  ol, ul { margin: 0 0 6pt; padding-left: 22pt; } li { margin-bottom: 2pt; text-align: justify; }
`;

export function page(body, extraCss = '') {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>${CSS}${extraCss}</style></head><body>${body}</body></html>`;
}

/** Issuer on the left, national motto on the right, number and date under them. */
function header(issuer, number, place, date) {
  return `<div class="head">
    <div class="l">${issuer.map((l, i) => (i === issuer.length - 1 ? `<b>${l}</b>` : l + '<br>')).join('')}
      ${number ? `<div style="margin-top:6pt">Số: ${number}</div>` : ''}</div>
    <div class="r"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><u>Độc lập - Tự do - Hạnh phúc</u>
      <div class="date">${place}, ${words(date)}</div></div>
  </div>`;
}

function motto(place, date) {
  return `<div class="center"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b><u style="text-decoration:none;border-bottom:1px solid #111">Độc lập - Tự do - Hạnh phúc</u></b></div>
    ${date ? `<p class="right i" style="margin-top:6pt">${place}, ${words(date)}</p>` : ''}`;
}

function signs(left, right) {
  const col = (s) => s ? `<div><b>${s.title}</b><br><span class="i">${s.note ?? '(Ký, ghi rõ họ tên, đóng dấu)'}</span><div class="name">${s.name}</div></div>` : '<div></div>';
  return `<div class="sign">${col(left)}${col(right)}</div>`;
}

const companyRows = (c) => `
  <tr><td style="width:34%">Tên doanh nghiệp</td><td><b>${c.name.toUpperCase()}</b></td></tr>
  <tr><td>Tên giao dịch quốc tế</td><td>${c.english}</td></tr>
  <tr><td>Mã số doanh nghiệp / Mã số thuế</td><td>${c.taxCode}</td></tr>
  <tr><td>Địa chỉ trụ sở chính</td><td>${c.address}</td></tr>
  <tr><td>Điện thoại / Email</td><td>${c.phone} / ${c.email}</td></tr>
  <tr><td>Ngành nghề kinh doanh chính</td><td>${c.business}</td></tr>
  <tr><td>Vốn điều lệ</td><td>${money(c.capital)} đồng (${c.capitalText})</td></tr>`;

// ---------------------------------------------------------------- Account opening and company papers

export function accountOpening({ c, branch, date, staff, supervisor, accountNo }) {
  return page(`
    ${header([BANK.name.toUpperCase(), branch.name], null, branch.city, date)}
    <h1>Giấy đề nghị mở tài khoản thanh toán<br>kiêm đăng ký dịch vụ ngân hàng điện tử</h1>
    <p class="sub">(Dành cho khách hàng tổ chức)</p>
    <p>Kính gửi: <b>${BANK.name} – ${branch.name}</b></p>
    <h2>I. Thông tin khách hàng</h2>
    <table>${companyRows(c)}
      <tr><td>Giấy chứng nhận đăng ký doanh nghiệp</td><td>Cấp lần đầu ngày ${dmy(c.founded)} tại ${c.registry}</td></tr></table>
    <h2>II. Người đại diện theo pháp luật</h2>
    <table>
      <tr><td style="width:34%">Họ và tên</td><td><b>${c.rep.name}</b></td></tr>
      <tr><td>Chức vụ</td><td>${c.rep.title}</td></tr>
      <tr><td>Số định danh cá nhân</td><td>${c.rep.id}, cấp ngày ${dmy(c.rep.idIssued)} bởi Cục Cảnh sát QLHC về TTXH</td></tr>
      <tr><td>Địa chỉ liên hệ / Điện thoại</td><td>${c.rep.home} / ${c.rep.phone}</td></tr></table>
    <h2>III. Kế toán trưởng / người phụ trách kế toán</h2>
    <table>
      <tr><td style="width:34%">Họ và tên</td><td><b>${c.accountant.name}</b></td></tr>
      <tr><td>Số định danh cá nhân</td><td>${c.accountant.id}</td></tr>
      <tr><td>Quyết định bổ nhiệm</td><td>Số ${c.accountant.decision} ngày ${dmy(c.accountant.appointed)}</td></tr></table>
    <h2>IV. Đề nghị mở tài khoản</h2>
    <p class="check">Tài khoản thanh toán bằng đồng Việt Nam (VND)</p>
    <p class="${c.usd ? 'check' : 'uncheck'}">Tài khoản thanh toán bằng ngoại tệ (USD)</p>
    <p>Mục đích sử dụng: thu tiền bán hàng, thanh toán cho nhà cung cấp, nộp thuế và chi lương cho người lao động.</p>
    <h2>V. Đăng ký dịch vụ ngân hàng điện tử</h2>
    <table>
      <tr><th>Dịch vụ</th><th>Người tạo lệnh</th><th>Người duyệt lệnh</th><th>Hạn mức/ngày (đồng)</th></tr>
      <tr><td>Internet Banking doanh nghiệp</td><td>${c.accountant.name}</td><td>${c.rep.name}</td><td class="n">${money(c.capital / 5)}</td></tr>
      <tr><td>Nộp thuế điện tử</td><td>${c.accountant.name}</td><td>${c.rep.name}</td><td class="n">Theo số thuế phải nộp</td></tr>
      <tr><td>Thông báo biến động số dư qua SMS/email</td><td colspan="3">${c.phone}; ${c.email}</td></tr></table>
    <p>Phương thức xác thực: thiết bị Smart OTP cài trên điện thoại của người duyệt lệnh.</p>
    <h2>VI. Cam kết của khách hàng</h2>
    <ol>
      <li>Các thông tin kê khai trên đây là đầy đủ, trung thực và chính xác; chúng tôi chịu trách nhiệm trước pháp luật về các thông tin này.</li>
      <li>Đã đọc, hiểu và đồng ý với Điều khoản, điều kiện mở và sử dụng tài khoản thanh toán và dịch vụ ngân hàng điện tử của ${BANK.name} được niêm yết tại quầy giao dịch và trên trang thông tin điện tử của Ngân hàng.</li>
      <li>Thông báo kịp thời cho Ngân hàng khi có thay đổi về người đại diện, kế toán trưởng, địa chỉ, mẫu dấu hoặc mẫu chữ ký.</li>
      <li>Không sử dụng tài khoản để thực hiện các giao dịch nhằm rửa tiền, tài trợ khủng bố, lừa đảo hoặc các hành vi vi phạm pháp luật khác.</li>
    </ol>
    ${signs({ title: 'KẾ TOÁN TRƯỞNG', name: c.accountant.name, note: '(Ký, ghi rõ họ tên)' }, { title: 'NGƯỜI ĐẠI DIỆN THEO PHÁP LUẬT', name: c.rep.name })}
    <div class="box break-avoid" style="margin-top:18pt">
      <p class="b">PHẦN DÀNH CHO NGÂN HÀNG</p>
      <table class="plain">
        <tr><td>Số tài khoản VND đã mở:</td><td><b>${accountNo}</b></td></tr>
        <tr><td>Ngày mở tài khoản:</td><td>${dmy(date)}</td></tr>
        <tr><td>Đã đối chiếu giấy tờ gốc, xác minh người đại diện trực tiếp tại quầy:</td><td>Có</td></tr>
        <tr><td>Giao dịch viên:</td><td>${staff}</td></tr>
        <tr><td>Kiểm soát viên:</td><td>${supervisor}</td></tr></table>
    </div>`);
}

export function businessRegistration({ c, changeNo, changeDate, changes = [] }) {
  const members = c.members.map((m, i) => `<tr><td class="center">${i + 1}</td><td>${m.name}</td><td>${m.home}</td><td class="n">${money(m.amount)}</td><td class="n">${m.share}%</td><td>${m.id}</td></tr>`).join('');
  return page(`
    <div class="head">
      <div class="l">${c.registryUpper}<br><b>PHÒNG ĐĂNG KÝ KINH DOANH</b></div>
      <div class="r"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><u>Độc lập - Tự do - Hạnh phúc</u></div>
    </div>
    <h1 style="margin-top:22pt">Giấy chứng nhận đăng ký doanh nghiệp</h1>
    <p class="center b">${c.kindUpper}</p>
    <p class="center" style="font-size:14pt">Mã số doanh nghiệp: <b>${c.taxCode}</b></p>
    <p class="center i">Đăng ký lần đầu: ${words(c.founded)}${changeNo ? `<br>Đăng ký thay đổi lần thứ: ${changeNo}, ${words(changeDate)}` : ''}</p>
    <h3>1. Tên công ty</h3>
    <p>Tên công ty viết bằng tiếng Việt: <b>${c.name.toUpperCase()}</b></p>
    <p>Tên công ty viết bằng tiếng nước ngoài: ${c.english.toUpperCase()}</p>
    <p>Tên công ty viết tắt: ${c.abbr}</p>
    <h3>2. Địa chỉ trụ sở chính</h3>
    <p>${c.address}<br>Điện thoại: ${c.phone} &nbsp; Email: ${c.email}</p>
    <h3>3. Vốn điều lệ</h3>
    <p>Vốn điều lệ: ${money(c.capital)} đồng. Bằng chữ: ${c.capitalText}.${c.kind === 'cp' ? ` Mệnh giá cổ phần: 10.000 đồng; tổng số cổ phần: ${money(c.capital / 10000)}.` : ''}</p>
    <h3>4. ${c.kind === 'cp' ? 'Danh sách cổ đông sáng lập' : 'Danh sách thành viên góp vốn'}</h3>
    <table><tr><th>STT</th><th>Tên thành viên</th><th>Địa chỉ liên lạc</th><th>Giá trị góp (đồng)</th><th>Tỷ lệ</th><th>Số định danh</th></tr>${members}</table>
    <h3>5. Người đại diện theo pháp luật của công ty</h3>
    <table class="plain">
      <tr><td>Họ và tên:</td><td><b>${c.rep.name.toUpperCase()}</b> &nbsp; Giới tính: ${c.rep.gender}</td></tr>
      <tr><td>Chức danh:</td><td>${c.rep.title}</td></tr>
      <tr><td>Sinh ngày:</td><td>${dmy(c.rep.born)} &nbsp; Dân tộc: Kinh &nbsp; Quốc tịch: Việt Nam</td></tr>
      <tr><td>Số định danh cá nhân:</td><td>${c.rep.id}</td></tr>
      <tr><td>Địa chỉ liên lạc:</td><td>${c.rep.home}</td></tr></table>
    ${changes.length ? `<h3>6. Nội dung đăng ký thay đổi lần này</h3><ul>${changes.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
    <div class="sign"><div></div><div><b>TRƯỞNG PHÒNG</b><br><span class="i">(Đã ký và đóng dấu)</span><div class="name">${c.registrar}</div></div></div>
    <p class="i" style="margin-top:14pt;font-size:11pt">Bản sao y từ sổ gốc. Doanh nghiệp tra cứu thông tin đăng ký tại Cổng thông tin quốc gia về đăng ký doanh nghiệp.</p>`);
}

export function charter({ c, date }) {
  const lines = c.lines.map((l) => `<li>${l}</li>`).join('');
  const members = c.members.map((m) => `<li>${m.name}: góp ${money(m.amount)} đồng, chiếm ${m.share}% vốn điều lệ, bằng tiền mặt, hoàn thành trong 90 ngày kể từ ngày được cấp Giấy chứng nhận đăng ký doanh nghiệp.</li>`).join('');
  const organ = c.kind === 'cp' ? 'Đại hội đồng cổ đông, Hội đồng quản trị, Tổng Giám đốc và Ban kiểm soát' : 'Hội đồng thành viên, Chủ tịch Hội đồng thành viên và Giám đốc';
  const owners = c.kind === 'cp' ? 'cổ đông' : 'thành viên';
  return page(`
    ${motto(c.city, null)}
    <h1 style="margin-top:20pt">Điều lệ</h1>
    <p class="center b">${c.name.toUpperCase()}</p>
    <p class="sub">(Sửa đổi, bổ sung lần thứ ${c.charterRevision}, thông qua ${words(date)})</p>
    <h2>Chương I. Những quy định chung</h2>
    <h3>Điều 1. Tên, hình thức pháp lý và trụ sở</h3>
    <p>1. Tên công ty: ${c.name}. Tên viết tắt: ${c.abbr}.</p>
    <p>2. Công ty là ${c.kindText}, có tư cách pháp nhân kể từ ngày được cấp Giấy chứng nhận đăng ký doanh nghiệp, hoạt động theo Luật Doanh nghiệp số 59/2020/QH14 và Điều lệ này.</p>
    <p>3. Trụ sở chính: ${c.address}. Công ty có thể lập chi nhánh, văn phòng đại diện, địa điểm kinh doanh theo quyết định của ${c.kind === 'cp' ? 'Hội đồng quản trị' : 'Hội đồng thành viên'}.</p>
    <h3>Điều 2. Ngành, nghề kinh doanh</h3>
    <ol>${lines}</ol>
    <h3>Điều 3. Thời hạn hoạt động và người đại diện theo pháp luật</h3>
    <p>1. Thời hạn hoạt động của Công ty là 50 năm kể từ ngày được cấp Giấy chứng nhận đăng ký doanh nghiệp lần đầu.</p>
    <p>2. Công ty có một người đại diện theo pháp luật là ${c.rep.title}. Người đại diện theo pháp luật đại diện cho Công ty ký kết hợp đồng tín dụng, hợp đồng bảo đảm, mở và sử dụng tài khoản tại tổ chức tín dụng trong phạm vi được ${c.kind === 'cp' ? 'Hội đồng quản trị' : 'Hội đồng thành viên'} phê duyệt.</p>
    <h2>Chương II. Vốn điều lệ, ${owners}</h2>
    <h3>Điều 4. Vốn điều lệ</h3>
    <p>Vốn điều lệ của Công ty là ${money(c.capital)} đồng (${c.capitalText}), được góp như sau:</p>
    <ol>${members}</ol>
    <h3>Điều 5. Chuyển nhượng phần vốn góp</h3>
    <p>${c.kind === 'cp' ? 'Cổ phần được tự do chuyển nhượng, trừ cổ phần của cổ đông sáng lập trong 03 năm đầu chỉ được chuyển nhượng cho cổ đông sáng lập khác hoặc khi được Đại hội đồng cổ đông chấp thuận.' : 'Thành viên muốn chuyển nhượng phần vốn góp phải chào bán cho các thành viên còn lại theo tỷ lệ tương ứng với phần vốn góp của họ, cùng điều kiện chào bán. Chỉ được chuyển nhượng cho người không phải là thành viên nếu các thành viên còn lại không mua hoặc không mua hết trong 30 ngày kể từ ngày chào bán.'}</p>
    <h3>Điều 6. Quyền và nghĩa vụ của ${owners}</h3>
    <p>1. Tham dự họp, thảo luận, biểu quyết các vấn đề thuộc thẩm quyền; được chia lợi nhuận tương ứng với phần vốn góp sau khi Công ty đã nộp đủ thuế và hoàn thành các nghĩa vụ tài chính khác.</p>
    <p>2. Góp đủ, đúng hạn số vốn đã cam kết; chịu trách nhiệm về các khoản nợ và nghĩa vụ tài sản khác của Công ty trong phạm vi số vốn đã góp.</p>
    <p>3. Được xem, tra cứu, sao chép sổ đăng ký ${owners}, sổ biên bản họp, báo cáo tài chính hằng năm của Công ty.</p>
    <h2>Chương III. Cơ cấu tổ chức quản lý</h2>
    <h3>Điều 7. Cơ cấu tổ chức</h3>
    <p>Cơ cấu tổ chức quản lý của Công ty gồm ${organ}.</p>
    <h3>Điều 8. Thẩm quyền quyết định vay vốn và bảo đảm</h3>
    <p>1. ${c.kind === 'cp' ? 'Hội đồng quản trị' : 'Hội đồng thành viên'} quyết định các hợp đồng vay, cho vay, bảo lãnh, thế chấp có giá trị từ 35% tổng giá trị tài sản ghi trong báo cáo tài chính gần nhất trở lên.</p>
    <p>2. ${c.rep.title} quyết định các hợp đồng có giá trị dưới mức quy định tại khoản 1 Điều này và báo cáo tại cuộc họp gần nhất.</p>
    <p>3. Việc thế chấp toàn bộ hoặc phần lớn tài sản cố định của Công ty phải được ${c.kind === 'cp' ? 'Đại hội đồng cổ đông' : 'Hội đồng thành viên'} thông qua với tỷ lệ tán thành từ 65% tổng số ${c.kind === 'cp' ? 'phiếu biểu quyết của cổ đông dự họp' : 'vốn góp của các thành viên dự họp'}.</p>
    <h3>Điều 9. Triệu tập họp và điều kiện tiến hành họp</h3>
    <p>Cuộc họp được tiến hành khi có số ${owners} dự họp sở hữu từ 65% vốn điều lệ trở lên. Thông báo mời họp được gửi ít nhất 07 ngày làm việc trước ngày họp bằng thư điện tử hoặc thư bảo đảm.</p>
    <h2>Chương IV. Tài chính, kế toán</h2>
    <h3>Điều 10. Năm tài chính và báo cáo tài chính</h3>
    <p>Năm tài chính bắt đầu từ ngày 01 tháng 01 và kết thúc vào ngày 31 tháng 12 hằng năm. Báo cáo tài chính năm được lập theo Chuẩn mực kế toán Việt Nam và nộp cho cơ quan thuế trong thời hạn 90 ngày kể từ ngày kết thúc năm tài chính.</p>
    <h3>Điều 11. Phân chia lợi nhuận</h3>
    <p>Lợi nhuận sau thuế được trích lập quỹ đầu tư phát triển 10%, quỹ khen thưởng phúc lợi 5%; phần còn lại chia cho ${owners} theo tỷ lệ vốn góp theo quyết định của ${c.kind === 'cp' ? 'Đại hội đồng cổ đông' : 'Hội đồng thành viên'}.</p>
    <h2>Chương V. Điều khoản thi hành</h2>
    <h3>Điều 12. Hiệu lực</h3>
    <p>Điều lệ này gồm 05 chương, 12 điều, được các ${owners} nhất trí thông qua và có hiệu lực kể từ ${words(date)}. Điều lệ được lập thành 05 bản có giá trị như nhau: 01 bản nộp Phòng Đăng ký kinh doanh, 04 bản lưu tại Công ty.</p>
    <p class="b" style="margin-top:12pt">CHỮ KÝ CỦA CÁC ${owners.toUpperCase()}</p>
    <div class="sign">${c.members.slice(0, 2).map((m) => `<div><span class="i">(Ký, ghi rõ họ tên)</span><div class="name">${m.name}</div></div>`).join('')}</div>`);
}

export function idCopy({ person, city, certifiedOn, certNo, ward }) {
  return page(`
    <div style="border:1px solid #999;padding:14pt 16pt;margin:10pt 0">
      <p class="center b" style="font-size:14pt">BẢN SAO CĂN CƯỚC</p>
      <table class="plain" style="font-size:13pt">
        <tr><td style="width:40%">Số định danh cá nhân:</td><td><b>${person.id}</b></td></tr>
        <tr><td>Họ, chữ đệm và tên:</td><td><b>${person.name.toUpperCase()}</b></td></tr>
        <tr><td>Ngày, tháng, năm sinh:</td><td>${dmy(person.born)}</td></tr>
        <tr><td>Giới tính:</td><td>${person.gender} &nbsp;&nbsp; Quốc tịch: Việt Nam</td></tr>
        <tr><td>Nơi cư trú:</td><td>${person.home}</td></tr>
        <tr><td>Ngày cấp:</td><td>${dmy(person.idIssued)}</td></tr>
        <tr><td>Có giá trị đến:</td><td><b>${dmy(person.idExpires)}</b></td></tr>
        <tr><td>Nơi cấp:</td><td>Bộ Công an</td></tr></table>
    </div>
    <div style="margin-top:16pt">
      <p class="b">CHỨNG THỰC BẢN SAO ĐÚNG VỚI BẢN CHÍNH</p>
      <p>Số chứng thực: ${certNo}, Quyển số 01/${certifiedOn.getFullYear()}-SCT/BS</p>
      <p>${city}, ${words(certifiedOn)}</p>
      <p>Người thực hiện chứng thực: Công chức tư pháp – hộ tịch, ${ward}</p>
      <p style="margin-top:10pt"><span class="stamp">ĐÃ CHỨNG THỰC</span></p>
    </div>`, 'body{font-size:14pt}');
}

export function accountantAppointment({ c, date, number }) {
  return page(`
    ${header([c.name.toUpperCase()], number, c.city, date)}
    <h1>Quyết định</h1>
    <p class="center b">Về việc bổ nhiệm Kế toán trưởng</p>
    <p class="center b" style="margin-top:8pt">${c.rep.title.toUpperCase()} ${c.name.toUpperCase()}</p>
    <p><i>Căn cứ Luật Kế toán số 88/2015/QH13 và Nghị định số 174/2016/NĐ-CP hướng dẫn Luật Kế toán;</i></p>
    <p><i>Căn cứ Điều lệ tổ chức và hoạt động của ${c.name};</i></p>
    <p><i>Xét năng lực, trình độ chuyên môn và đề nghị của Phòng Hành chính – Nhân sự,</i></p>
    <p class="center b" style="margin:10pt 0">QUYẾT ĐỊNH:</p>
    <p><b>Điều 1.</b> Bổ nhiệm Bà/Ông <b>${c.accountant.name}</b>, sinh ngày ${dmy(c.accountant.born)}, số định danh cá nhân ${c.accountant.id}, trình độ Cử nhân Kế toán, Chứng chỉ bồi dưỡng Kế toán trưởng số ${c.accountant.cert}, giữ chức vụ Kế toán trưởng ${c.name} kể từ ${words(date)}.</p>
    <p><b>Điều 2.</b> Kế toán trưởng có trách nhiệm tổ chức bộ máy kế toán, lập báo cáo tài chính, kiểm soát các khoản thu chi, ký các chứng từ kế toán và giao dịch với ngân hàng theo quy định của pháp luật và Quy chế tài chính của Công ty. Mức lương và phụ cấp thực hiện theo Quy chế lương hiện hành.</p>
    <p><b>Điều 3.</b> Quyết định có hiệu lực kể từ ngày ký. Phòng Hành chính – Nhân sự, Phòng Tài chính – Kế toán và Bà/Ông có tên tại Điều 1 chịu trách nhiệm thi hành Quyết định này.</p>
    <p style="margin-top:10pt"><i>Nơi nhận:</i><br>- Như Điều 3;<br>- Ngân hàng nơi Công ty mở tài khoản;<br>- Lưu: VT, HCNS.</p>
    ${signs(null, { title: c.rep.title.toUpperCase(), name: c.rep.name, note: '(Ký tên, đóng dấu)' })}`);
}

export function powerOfAttorney({ c, number, date, to, scope, until, place }) {
  return page(`
    ${header([c.name.toUpperCase()], number, place ?? c.city, date)}
    <h1>Giấy ủy quyền</h1>
    <p><i>Căn cứ Bộ luật Dân sự số 91/2015/QH13; Căn cứ Điều lệ ${c.name};</i></p>
    <h3>BÊN ỦY QUYỀN</h3>
    <table class="plain">
      <tr><td style="width:30%">Ông/Bà:</td><td><b>${c.rep.name}</b> – Chức vụ: ${c.rep.title}</td></tr>
      <tr><td>Đại diện cho:</td><td>${c.name}, mã số doanh nghiệp ${c.taxCode}</td></tr>
      <tr><td>Địa chỉ:</td><td>${c.address}</td></tr></table>
    <h3>BÊN ĐƯỢC ỦY QUYỀN</h3>
    <table class="plain">
      <tr><td style="width:30%">Ông/Bà:</td><td><b>${to.name}</b> – Chức vụ: ${to.title}</td></tr>
      <tr><td>Số định danh cá nhân:</td><td>${to.id}</td></tr>
      <tr><td>Địa chỉ:</td><td>${to.home}</td></tr></table>
    <h3>NỘI DUNG ỦY QUYỀN</h3>
    <p>Bên được ủy quyền được nhân danh ${c.name} thực hiện các công việc sau đây tại ${BANK.name}:</p>
    <ol>${scope.map((s) => `<li>${s}</li>`).join('')}</ol>
    <p>Bên được ủy quyền không được ủy quyền lại cho người khác. Bên ủy quyền chịu trách nhiệm về các giao dịch do Bên được ủy quyền thực hiện trong phạm vi ủy quyền.</p>
    <h3>THỜI HẠN ỦY QUYỀN</h3>
    <p>Giấy ủy quyền này có hiệu lực kể từ ngày ký và có giá trị đến hết ngày ${dmy(until)}, trừ trường hợp Bên ủy quyền thông báo chấm dứt trước thời hạn bằng văn bản gửi Ngân hàng.</p>
    ${signs({ title: 'BÊN ĐƯỢC ỦY QUYỀN', name: to.name, note: '(Ký, ghi rõ họ tên)' }, { title: 'BÊN ỦY QUYỀN', name: c.rep.name })}
    <p class="i" style="margin-top:12pt;font-size:11.5pt">Mẫu chữ ký của Bên được ủy quyền đã được đăng ký tại Ngân hàng.</p>`);
}

// ---------------------------------------------------------------- Credit

export function loanRequest({ c, branch, number, date, amount, amountText, purpose, term, collateral }) {
  return page(`
    ${header([c.name.toUpperCase()], number, c.city, date)}
    <h1>Giấy đề nghị cấp tín dụng</h1>
    <p>Kính gửi: <b>${BANK.name} – ${branch.name}</b></p>
    <table>${companyRows(c)}
      <tr><td>Người đại diện</td><td>${c.rep.name} – ${c.rep.title}</td></tr>
      <tr><td>Tài khoản thanh toán tại Ngân hàng</td><td>${c.account}</td></tr></table>
    <h3>1. Nội dung đề nghị</h3>
    <table class="plain">
      <tr><td style="width:36%">Số tiền đề nghị:</td><td><b>${money(amount)} đồng</b> (${amountText})</td></tr>
      <tr><td>Mục đích sử dụng vốn:</td><td>${purpose}</td></tr>
      <tr><td>Thời hạn:</td><td>${term}</td></tr>
      <tr><td>Phương thức cho vay:</td><td>Cho vay theo hạn mức, giải ngân theo từng khế ước nhận nợ</td></tr>
      <tr><td>Tài sản bảo đảm:</td><td>${collateral}</td></tr>
      <tr><td>Nguồn trả nợ:</td><td>Doanh thu từ hoạt động sản xuất kinh doanh của Công ty</td></tr></table>
    <h3>2. Tình hình quan hệ tín dụng hiện tại</h3>
    <table><tr><th>Tổ chức tín dụng</th><th>Loại dư nợ</th><th>Dư nợ (đồng)</th><th>Nhóm nợ</th></tr>
      <tr><td>${BANK.name}</td><td>Ngắn hạn</td><td class="n">${money(amount * 0.42)}</td><td class="center">1</td></tr>
      <tr><td>Ngân hàng khác</td><td>Trung hạn</td><td class="n">${money(amount * 0.18)}</td><td class="center">1</td></tr></table>
    <h3>3. Hồ sơ gửi kèm</h3>
    <ul><li>Báo cáo tài chính năm 2025 đã nộp cơ quan thuế và báo cáo tài chính quý III/2026;</li>
      <li>Phương án sản xuất kinh doanh và nhu cầu vốn năm 2027;</li>
      <li>Biên bản họp và quyết định của ${c.kind === 'cp' ? 'Hội đồng quản trị' : 'Hội đồng thành viên'} về việc vay vốn;</li>
      <li>Giấy tờ về tài sản bảo đảm.</li></ul>
    <p>Công ty cam kết sử dụng vốn vay đúng mục đích, trả nợ gốc và lãi đầy đủ, đúng hạn và cung cấp thông tin trung thực theo yêu cầu của Ngân hàng.</p>
    ${signs({ title: 'KẾ TOÁN TRƯỞNG', name: c.accountant.name, note: '(Ký, ghi rõ họ tên)' }, { title: c.rep.title.toUpperCase(), name: c.rep.name })}`);
}

/** Balance sheet and income statement, two years side by side, scaled from the company's size. */
export function financialStatements({ c, year, scale }) {
  const k = (n) => money(n * scale);
  const rev = 100, rev0 = 86;
  const op = rev - 0.6 - 82.1 + 0.3 - 2.1 - 5.4 - 4.1, op0 = rev0 - 0.5 - 71.3 + 0.2 - 1.9 - 4.8 - 3.7;
  const rows = [
    ['A. TÀI SẢN NGẮN HẠN', '100', 62, 55, true], ['I. Tiền và các khoản tương đương tiền', '110', 7.4, 5.9],
    ['II. Các khoản phải thu ngắn hạn', '130', 24.6, 21.2], ['III. Hàng tồn kho', '140', 27.8, 25.1],
    ['IV. Tài sản ngắn hạn khác', '150', 2.2, 2.8], ['B. TÀI SẢN DÀI HẠN', '200', 31, 29.5, true],
    ['I. Tài sản cố định', '220', 24.3, 23.1], ['II. Tài sản dở dang dài hạn', '240', 3.1, 2.6], ['III. Tài sản dài hạn khác', '260', 3.6, 3.8],
    ['TỔNG CỘNG TÀI SẢN', '270', 93, 84.5, true], ['C. NỢ PHẢI TRẢ', '300', 52.6, 47.9, true],
    ['I. Nợ ngắn hạn', '310', 41.2, 36.5], ['1. Phải trả người bán ngắn hạn', '311', 15.7, 13.2],
    ['2. Vay và nợ thuê tài chính ngắn hạn', '320', 21.9, 19.8], ['3. Thuế và các khoản phải nộp Nhà nước', '313', 1.6, 1.4], ['4. Phải trả ngắn hạn khác', '319', 2.0, 2.1],
    ['II. Nợ dài hạn', '330', 11.4, 11.4], ['D. VỐN CHỦ SỞ HỮU', '400', 40.4, 36.6, true],
    ['1. Vốn góp của chủ sở hữu', '411', c.capital / scale, c.capital / scale], ['2. Lợi nhuận sau thuế chưa phân phối', '421', 40.4 - c.capital / scale, 36.6 - c.capital / scale],
    ['TỔNG CỘNG NGUỒN VỐN', '440', 93, 84.5, true],
  ];
  const pl = [
    ['1. Doanh thu bán hàng và cung cấp dịch vụ', '01', rev, rev0], ['2. Các khoản giảm trừ doanh thu', '02', 0.6, 0.5],
    ['3. Doanh thu thuần', '10', rev - 0.6, rev0 - 0.5], ['4. Giá vốn hàng bán', '11', 82.1, 71.3],
    ['5. Lợi nhuận gộp', '20', rev - 0.6 - 82.1, rev0 - 0.5 - 71.3], ['6. Doanh thu hoạt động tài chính', '21', 0.3, 0.2],
    ['7. Chi phí tài chính (trong đó chi phí lãi vay)', '22', 2.1, 1.9], ['8. Chi phí bán hàng', '25', 5.4, 4.8],
    ['9. Chi phí quản lý doanh nghiệp', '26', 4.1, 3.7],
    ['10. Lợi nhuận thuần từ hoạt động kinh doanh', '30', op, op0],
    ['11. Tổng lợi nhuận kế toán trước thuế', '50', op, op0],
    ['12. Chi phí thuế TNDN hiện hành (20%)', '51', op * 0.2, op0 * 0.2],
    ['13. Lợi nhuận sau thuế thu nhập doanh nghiệp', '60', op * 0.8, op0 * 0.8],
  ];
  const tr = (r) => `<tr${r[4] ? ' class="b"' : ''}><td>${r[0]}</td><td class="center">${r[1]}</td><td class="n">${k(r[2])}</td><td class="n">${k(r[3])}</td></tr>`;
  return page(`
    <table class="plain"><tr><td><b>${c.name.toUpperCase()}</b><br>Mã số thuế: ${c.taxCode}<br>Địa chỉ: ${c.address}</td>
      <td class="right" style="width:36%">Mẫu số B01-DN, B02-DN<br><i>(Ban hành theo Thông tư số 200/2014/TT-BTC)</i></td></tr></table>
    <h1>Báo cáo tài chính năm ${year}</h1>
    <p class="sub">Cho năm tài chính kết thúc ngày 31/12/${year} – Đơn vị tính: đồng</p>
    <h2>Bảng cân đối kế toán</h2>
    <table><tr><th>Chỉ tiêu</th><th>Mã số</th><th>31/12/${year}</th><th>31/12/${year - 1}</th></tr>${rows.map(tr).join('')}</table>
    <h2 class="break">Báo cáo kết quả hoạt động kinh doanh</h2>
    <table><tr><th>Chỉ tiêu</th><th>Mã số</th><th>Năm ${year}</th><th>Năm ${year - 1}</th></tr>${pl.map(tr).join('')}</table>
    <h2>Thuyết minh tóm tắt</h2>
    <p>1. Doanh thu năm ${year} tăng ${Math.round((rev / rev0 - 1) * 100)}% so với năm ${year - 1}, chủ yếu nhờ mở rộng khách hàng ${c.market}. Vòng quay hàng tồn kho đạt ${(82.1 / 26.45).toFixed(1).replace('.', ',')} vòng/năm; kỳ thu tiền bình quân ${Math.round(22.9 / rev * 365)} ngày.</p>
    <p>2. Vay ngắn hạn tại ${BANK.name} và các ngân hàng khác để bổ sung vốn lưu động, lãi suất bình quân 6,8%/năm; không có khoản nợ quá hạn.</p>
    <p>3. Công ty áp dụng chế độ kế toán doanh nghiệp theo Thông tư 200/2014/TT-BTC, hình thức kế toán trên máy vi tính; hàng tồn kho tính theo phương pháp bình quân gia quyền.</p>
    ${signs({ title: 'NGƯỜI LẬP BIỂU / KẾ TOÁN TRƯỞNG', name: c.accountant.name, note: '(Ký, họ tên)' }, { title: c.rep.title.toUpperCase(), name: c.rep.name, note: `Lập ngày 25/03/${year + 1}<br>(Ký, họ tên, đóng dấu)` })}`);
}

export function businessPlan({ c, date, year, revenue, need, loan, loanText }) {
  const q = [0.21, 0.24, 0.25, 0.30].map((r) => revenue * r);
  return page(`
    ${header([c.name.toUpperCase()], null, c.city, date)}
    <h1>Phương án sản xuất kinh doanh năm ${year}</h1>
    <p class="sub">và nhu cầu vốn lưu động đề nghị ${BANK.name} cấp hạn mức tín dụng</p>
    <h2>1. Giới thiệu doanh nghiệp</h2>
    <p>${c.name} được thành lập ngày ${dmy(c.founded)}, hoạt động chính trong lĩnh vực ${c.business.toLowerCase()}. Sau ${year - c.founded.getFullYear()} năm hoạt động, Công ty có ${c.staff} lao động, hệ thống khách hàng ${c.market} và quan hệ tín dụng tốt với các ngân hàng, không phát sinh nợ quá hạn.</p>
    <h2>2. Thị trường và kế hoạch kinh doanh</h2>
    <p>${c.planText}</p>
    <table><tr><th>Chỉ tiêu (triệu đồng)</th><th>Quý I</th><th>Quý II</th><th>Quý III</th><th>Quý IV</th><th>Cả năm</th></tr>
      <tr><td>Doanh thu dự kiến</td>${q.map((v) => `<td class="n">${money(v / 1e6)}</td>`).join('')}<td class="n b">${money(revenue / 1e6)}</td></tr>
      <tr><td>Giá vốn hàng bán (82%)</td>${q.map((v) => `<td class="n">${money(v * 0.82 / 1e6)}</td>`).join('')}<td class="n">${money(revenue * 0.82 / 1e6)}</td></tr>
      <tr><td>Lợi nhuận trước thuế (5,5%)</td>${q.map((v) => `<td class="n">${money(v * 0.055 / 1e6)}</td>`).join('')}<td class="n">${money(revenue * 0.055 / 1e6)}</td></tr></table>
    <h2>3. Xác định nhu cầu vốn lưu động</h2>
    <table class="plain">
      <tr><td style="width:62%">Giá vốn hàng bán và chi phí hoạt động cả năm</td><td class="n">${money(revenue * 0.9)} đồng</td></tr>
      <tr><td>Vòng quay vốn lưu động kế hoạch</td><td class="n">${(revenue * 0.9 / need).toFixed(2).replace('.', ',')} vòng</td></tr>
      <tr><td><b>Nhu cầu vốn lưu động</b></td><td class="n"><b>${money(need)} đồng</b></td></tr>
      <tr><td>Vốn chủ sở hữu và vốn chiếm dụng tham gia</td><td class="n">${money(need - loan)} đồng</td></tr>
      <tr><td><b>Hạn mức đề nghị Ngân hàng cấp</b></td><td class="n"><b>${money(loan)} đồng</b></td></tr></table>
    <p>Bằng chữ: ${loanText}.</p>
    <h2>4. Nguồn trả nợ và biện pháp bảo đảm</h2>
    <p>Nguồn trả nợ là toàn bộ doanh thu bán hàng chuyển về tài khoản của Công ty tại ${BANK.name}; Công ty cam kết doanh số luân chuyển qua tài khoản tối thiểu bằng 80% doanh thu thuần. Khoản vay được bảo đảm bằng ${c.collateral}.</p>
    <h2>5. Rủi ro và biện pháp phòng ngừa</h2>
    <ul><li>Rủi ro giá đầu vào tăng: ký hợp đồng khung giá cố định 6 tháng với nhà cung cấp chính.</li>
      <li>Rủi ro thu hồi công nợ: áp dụng hạn mức công nợ theo từng khách hàng, mua bảo hiểm tín dụng thương mại cho khách hàng lớn.</li>
      <li>Rủi ro tỷ giá (nếu có nhập khẩu): mua kỳ hạn ngoại tệ tại Ngân hàng cho các hợp đồng có giá trị lớn.</li></ul>
    ${signs(null, { title: c.rep.title.toUpperCase(), name: c.rep.name })}`);
}

/**
 * Credit or guarantee contract. `variant` changes the clauses that negotiation usually changes, so the versions of
 * one contract differ in a realistic way: 1 = draft, 2 = revised rate and repayment, 3 = signed copy.
 */
export function creditContract({ c, branch, number, date, amount, amountText, until, purpose, variant = 3, banker, collateral, kind = 'hạn mức' }) {
  const rateText = {
    1: 'Lãi suất cho vay trong hạn bằng lãi suất cơ sở kỳ hạn 12 tháng của Ngân hàng cộng biên độ 3,2%/năm, điều chỉnh 03 tháng một lần vào các ngày 01/01, 01/04, 01/07 và 01/10.',
    2: 'Lãi suất cho vay trong hạn bằng lãi suất cơ sở kỳ hạn 12 tháng của Ngân hàng cộng biên độ 2,6%/năm, điều chỉnh 06 tháng một lần vào các ngày 01/01 và 01/07. Lãi suất áp dụng cho kỳ đầu tiên là 7,9%/năm.',
    3: 'Lãi suất cho vay trong hạn bằng lãi suất cơ sở kỳ hạn 12 tháng của Ngân hàng cộng biên độ 2,6%/năm, điều chỉnh 06 tháng một lần vào các ngày 01/01 và 01/07. Lãi suất áp dụng cho kỳ đầu tiên là 7,9%/năm.',
  }[variant];
  const repay = variant === 1
    ? 'Nợ gốc trả hằng tháng, mỗi kỳ bằng nhau; lãi trả hằng tháng vào ngày 25.'
    : 'Nợ gốc trả hằng quý theo Phụ lục 01 – Lịch trả nợ, kỳ đầu tiên sau 06 tháng ân hạn; lãi trả hằng tháng vào ngày 25.';
  return page(`
    ${header([BANK.name.toUpperCase(), branch.name], number, branch.city, date)}
    <h1>Hợp đồng tín dụng ${kind}</h1>
    ${variant === 1 ? '<p class="center"><span class="stamp" style="color:#555;border-color:#555">DỰ THẢO – ĐỂ TRAO ĐỔI</span></p>' : ''}
    <p><i>Căn cứ Bộ luật Dân sự số 91/2015/QH13; Luật Các tổ chức tín dụng số 32/2024/QH15; Thông tư số 39/2016/TT-NHNN quy định về hoạt động cho vay của tổ chức tín dụng và các văn bản sửa đổi, bổ sung; Căn cứ Giấy đề nghị cấp tín dụng của Bên vay và kết quả thẩm định của Ngân hàng,</i></p>
    <p>Hôm nay, ${words(date)}, tại trụ sở ${branch.name}, chúng tôi gồm:</p>
    <h3>BÊN CHO VAY (Ngân hàng): ${BANK.name.toUpperCase()} – ${branch.name.toUpperCase()}</h3>
    <table class="plain"><tr><td style="width:28%">Địa chỉ:</td><td>${branch.address}</td></tr>
      <tr><td>Người đại diện:</td><td>Ông/Bà ${banker.name} – Chức vụ: ${banker.title} (theo Giấy ủy quyền số ${banker.poa})</td></tr></table>
    <h3>BÊN VAY: ${c.name.toUpperCase()}</h3>
    <table class="plain"><tr><td style="width:28%">Mã số doanh nghiệp:</td><td>${c.taxCode}</td></tr>
      <tr><td>Địa chỉ:</td><td>${c.address}</td></tr>
      <tr><td>Tài khoản thanh toán:</td><td>${c.account} tại ${BANK.name}</td></tr>
      <tr><td>Người đại diện:</td><td>Ông/Bà ${c.rep.name} – Chức vụ: ${c.rep.title}</td></tr></table>
    <p>Hai bên thống nhất ký kết Hợp đồng tín dụng với các điều khoản sau:</p>
    <h3>Điều 1. Số tiền cho vay, mục đích</h3>
    <p>1. Ngân hàng cấp cho Bên vay ${kind === 'hạn mức' ? 'hạn mức tín dụng' : 'khoản vay'} tối đa <b>${money(amount)} đồng</b> (Bằng chữ: ${amountText}).</p>
    <p>2. Mục đích: ${purpose}. Bên vay không được sử dụng vốn vay để đầu tư kinh doanh bất động sản, chứng khoán, góp vốn hoặc trả nợ khoản vay tại tổ chức tín dụng khác.</p>
    <h3>Điều 2. Thời hạn</h3>
    <p>1. Thời hạn duy trì ${kind === 'hạn mức' ? 'hạn mức' : 'cho vay'}: kể từ ngày ký Hợp đồng đến hết ngày ${dmy(until)}.</p>
    <p>2. Thời hạn cho vay của từng khế ước nhận nợ ${kind === 'hạn mức' ? 'không quá 06 tháng và không vượt quá chu kỳ sản xuất kinh doanh của Bên vay' : 'được quy định tại Phụ lục 01 – Lịch trả nợ'}.</p>
    <h3>Điều 3. Lãi suất</h3>
    <p>1. ${rateText}</p>
    <p>2. Lãi suất áp dụng đối với dư nợ gốc bị quá hạn bằng 150% lãi suất cho vay trong hạn. Lãi suất đối với lãi chậm trả không vượt quá 10%/năm tính trên số dư lãi chậm trả.</p>
    <p>3. Phí trả nợ trước hạn: ${variant === 1 ? '2% số tiền trả trước hạn' : '1% số tiền trả trước hạn trong 12 tháng đầu, miễn phí từ tháng thứ 13'}.</p>
    <h3>Điều 4. Giải ngân và trả nợ</h3>
    <p>1. Ngân hàng giải ngân bằng chuyển khoản trực tiếp cho bên thụ hưởng theo hợp đồng mua bán, hóa đơn hợp lệ do Bên vay cung cấp; trường hợp giải ngân bằng tiền mặt phải phù hợp với quy định của Ngân hàng Nhà nước.</p>
    <p>2. ${repay}</p>
    <p>3. Bên vay ủy quyền cho Ngân hàng tự động trích tiền từ tài khoản thanh toán của Bên vay để thu nợ gốc, lãi và phí đến hạn.</p>
    <h3>Điều 5. Bảo đảm tiền vay</h3>
    <p>Nghĩa vụ trả nợ của Bên vay được bảo đảm bằng ${collateral}, theo hợp đồng bảo đảm ký riêng giữa các bên. Tỷ lệ cấp tín dụng tối đa bằng 70% giá trị tài sản bảo đảm do Ngân hàng định giá.</p>
    <h3>Điều 6. Quyền và nghĩa vụ của Bên vay</h3>
    <ol><li>Được giải ngân khi đáp ứng đủ điều kiện; được trả nợ trước hạn.</li>
      <li>Sử dụng vốn vay đúng mục đích; cung cấp báo cáo tài chính năm trong 120 ngày và báo cáo quý trong 30 ngày kể từ ngày kết thúc kỳ.</li>
      <li>Duy trì doanh số luân chuyển qua tài khoản tại Ngân hàng tối thiểu ${variant === 1 ? '90%' : '80%'} doanh thu thuần.</li>
      <li>Thông báo cho Ngân hàng trong 05 ngày làm việc khi thay đổi người đại diện, địa chỉ, vốn điều lệ hoặc khi có tranh chấp, khởi kiện liên quan đến tài sản.</li></ol>
    <h3>Điều 7. Quyền và nghĩa vụ của Ngân hàng</h3>
    <ol><li>Kiểm tra, giám sát việc sử dụng vốn vay và tài sản bảo đảm; yêu cầu Bên vay cung cấp tài liệu liên quan.</li>
      <li>Chấm dứt giải ngân, thu hồi nợ trước hạn khi Bên vay vi phạm nghĩa vụ theo Hợp đồng.</li>
      <li>Giải ngân đầy đủ, đúng hạn khi Bên vay đáp ứng đủ điều kiện; bảo mật thông tin của Bên vay theo quy định.</li></ol>
    <h3>Điều 8. Xử lý vi phạm</h3>
    <p>Khi Bên vay không trả nợ đúng hạn và không được gia hạn, Ngân hàng chuyển toàn bộ dư nợ sang nợ quá hạn, áp dụng lãi suất quá hạn và xử lý tài sản bảo đảm để thu hồi nợ theo quy định của pháp luật.</p>
    <h3>Điều 9. Giải quyết tranh chấp</h3>
    <p>Tranh chấp phát sinh được giải quyết trên cơ sở thương lượng; nếu không thương lượng được trong 30 ngày, một bên có quyền khởi kiện tại Tòa án nhân dân có thẩm quyền nơi Ngân hàng đặt trụ sở.</p>
    <h3>Điều 10. Hiệu lực</h3>
    <p>Hợp đồng có hiệu lực kể từ ngày ký và có hiệu lực đến ngày ${dmy(until)} hoặc đến khi Bên vay hoàn thành toàn bộ nghĩa vụ trả nợ, tùy thời điểm nào đến sau. Hợp đồng được lập thành 04 bản có giá trị pháp lý như nhau, mỗi bên giữ 02 bản.</p>
    ${signs({ title: 'ĐẠI DIỆN BÊN VAY', name: c.rep.name }, { title: 'ĐẠI DIỆN NGÂN HÀNG', name: banker.name })}`);
}

export function repaymentSchedule({ c, number, contractNo, date, amount, start, quarters }) {
  const per = amount / quarters;
  let rows = '', left = amount;
  for (let i = 1; i <= quarters; i++) {
    const due = new Date(start.getFullYear(), start.getMonth() + 3 * (i - 1), 25);
    left -= per;
    rows += `<tr><td class="center">${i}</td><td class="center">${dmy(due)}</td><td class="n">${money(per)}</td><td class="n">${money(Math.max(0, left))}</td></tr>`;
  }
  return page(`
    ${header([BANK.name.toUpperCase()], number, c.city, date)}
    <h1>Phụ lục 01 – Lịch trả nợ</h1>
    <p class="sub">Kèm theo Hợp đồng tín dụng số ${contractNo}</p>
    <p>Bên vay: <b>${c.name}</b> – Mã số doanh nghiệp: ${c.taxCode}</p>
    <p>Số tiền vay: ${money(amount)} đồng. Thời gian ân hạn nợ gốc: 06 tháng kể từ ngày giải ngân đầu tiên. Lãi trả hằng tháng vào ngày 25.</p>
    <table><tr><th>Kỳ</th><th>Ngày trả nợ gốc</th><th>Số tiền gốc phải trả (đồng)</th><th>Dư nợ còn lại (đồng)</th></tr>${rows}</table>
    <p>Trường hợp ngày trả nợ trùng ngày nghỉ, ngày lễ, Bên vay trả nợ vào ngày làm việc tiếp theo. Phụ lục này là bộ phận không tách rời của Hợp đồng tín dụng, có hiệu lực đến hết ngày ${dmy(new Date(start.getFullYear(), start.getMonth() + 3 * (quarters - 1), 25))}.</p>
    ${signs({ title: 'ĐẠI DIỆN BÊN VAY', name: c.rep.name }, { title: 'ĐẠI DIỆN NGÂN HÀNG', name: 'Lương Đức Mạnh' })}`);
}

export function mortgageContract({ c, branch, number, date, assets, until }) {
  const total = assets.reduce((s, a) => s + a.value, 0);
  return page(`
    ${header([BANK.name.toUpperCase(), branch.name], number, branch.city, date)}
    <h1>Hợp đồng thế chấp máy móc, thiết bị</h1>
    <p>Hôm nay, ${words(date)}, tại ${branch.name}, Bên thế chấp là <b>${c.name}</b> (mã số doanh nghiệp ${c.taxCode}, đại diện: ${c.rep.name} – ${c.rep.title}) và Bên nhận thế chấp là <b>${BANK.name} – ${branch.name}</b> thỏa thuận như sau:</p>
    <h3>Điều 1. Tài sản thế chấp</h3>
    <table><tr><th>STT</th><th>Tên tài sản</th><th>Số khung / số máy</th><th>Năm SX</th><th>Giá trị định giá (đồng)</th></tr>
      ${assets.map((a, i) => `<tr><td class="center">${i + 1}</td><td>${a.name}</td><td>${a.serial}</td><td class="center">${a.year}</td><td class="n">${money(a.value)}</td></tr>`).join('')}
      <tr class="b"><td colspan="4">Tổng giá trị tài sản thế chấp</td><td class="n">${money(total)}</td></tr></table>
    <h3>Điều 2. Nghĩa vụ được bảo đảm</h3>
    <p>Tài sản thế chấp bảo đảm cho toàn bộ nghĩa vụ trả nợ gốc, lãi, phí và tiền phạt (nếu có) của Bên thế chấp theo Hợp đồng tín dụng số ${number.replace('HĐTC', 'HĐTD')} và các khế ước nhận nợ kèm theo.</p>
    <h3>Điều 3. Giữ, sử dụng và bảo hiểm tài sản</h3>
    <p>Bên thế chấp được tiếp tục khai thác, sử dụng tài sản tại công trường; không được bán, cho thuê, chuyển nhượng hoặc dùng tài sản để bảo đảm cho nghĩa vụ khác. Bên thế chấp mua bảo hiểm vật chất cho tài sản trong suốt thời hạn thế chấp, người thụ hưởng là Ngân hàng. Định kỳ 06 tháng, Ngân hàng kiểm tra hiện trạng tài sản.</p>
    <h3>Điều 4. Đăng ký biện pháp bảo đảm</h3>
    <p>Hai bên thống nhất đăng ký biện pháp bảo đảm tại Trung tâm Đăng ký giao dịch, tài sản tại Hà Nội trong 05 ngày làm việc kể từ ngày ký; chi phí đăng ký do Bên thế chấp chịu.</p>
    <h3>Điều 5. Xử lý tài sản thế chấp</h3>
    <p>Khi Bên thế chấp không thực hiện nghĩa vụ trả nợ đúng hạn, Ngân hàng có quyền thu giữ và bán tài sản theo phương thức bán đấu giá hoặc tự bán để thu hồi nợ.</p>
    <h3>Điều 6. Hiệu lực</h3>
    <p>Hợp đồng có hiệu lực từ ngày ký đến ngày ${dmy(until)} hoặc đến khi nghĩa vụ được bảo đảm chấm dứt.</p>
    ${signs({ title: 'BÊN THẾ CHẤP', name: c.rep.name }, { title: 'BÊN NHẬN THẾ CHẤP', name: 'Lương Đức Mạnh' })}`);
}

export function valuationReport({ c, date, assets, appraiser }) {
  return page(`
    <p class="center b" style="font-size:14pt">BIÊN BẢN ĐỊNH GIÁ TÀI SẢN BẢO ĐẢM</p>
    <p class="center i">Số: ĐG-${date.getFullYear()}/${c.abbr}-07 &nbsp; – &nbsp; Ngày ${dmy(date)}</p>
    <p>Khách hàng: <b>${c.name}</b>. Mã số thuế: ${c.taxCode}</p>
    <p>Địa điểm kiểm tra: Bãi tập kết thiết bị của khách hàng, Km 12 Đại lộ Thăng Long, Hà Nội</p>
    <p>Thành phần: ${appraiser} – Chuyên viên thẩm định tài sản; Đỗ Thị Hồng – Kế toán trưởng, đại diện khách hàng.</p>
    <table style="font-size:13pt"><tr><th>Tài sản</th><th>Hiện trạng</th><th>Giá thị trường</th><th>Giá định giá</th></tr>
      ${assets.map((a) => `<tr><td>${a.name}</td><td>${a.state}</td><td class="n">${money(a.value * 1.18)}</td><td class="n">${money(a.value)}</td></tr>`).join('')}</table>
    <p>Phương pháp định giá: so sánh với giá chào bán thiết bị cùng loại, đã qua sử dụng trên thị trường, khấu trừ hao mòn theo số giờ vận hành thực tế.</p>
    <p>Kết luận: Tài sản hoạt động bình thường, có đầy đủ hóa đơn, tờ khai hải quan và giấy chứng nhận kiểm định an toàn còn hiệu lực. Đủ điều kiện nhận làm tài sản bảo đảm.</p>
    <table class="plain" style="margin-top:14pt"><tr><td class="center b">ĐẠI DIỆN KHÁCH HÀNG<br><br><br>Đỗ Thị Hồng</td><td class="center b">CHUYÊN VIÊN THẨM ĐỊNH<br><br><br>${appraiser}</td></tr></table>`, 'body{font-size:14pt}');
}

export function guarantee({ c, branch, number, date, amount, amountText, until, project, beneficiary }) {
  return page(`
    ${header([BANK.name.toUpperCase(), branch.name], number, branch.city, date)}
    <h1>Thư bảo lãnh thực hiện hợp đồng</h1>
    <p>Kính gửi: <b>${beneficiary.name}</b><br>Địa chỉ: ${beneficiary.address}</p>
    <p>Chúng tôi được biết <b>${c.name}</b> (mã số doanh nghiệp ${c.taxCode}, sau đây gọi là "Nhà thầu") đã ký Hợp đồng thi công số ${project.contract} ngày ${dmy(project.signed)} với Quý cơ quan để thực hiện gói thầu <b>${project.name}</b> (sau đây gọi là "Hợp đồng").</p>
    <p>Theo quy định của Hợp đồng, Nhà thầu phải nộp cho Chủ đầu tư bảo lãnh thực hiện hợp đồng với giá trị bằng 10% giá trị Hợp đồng.</p>
    <p>Theo đề nghị của Nhà thầu, ${BANK.name} – ${branch.name}, địa chỉ ${branch.address}, cam kết không hủy ngang bảo lãnh cho Nhà thầu với số tiền tối đa là <b>${money(amount)} đồng</b> (Bằng chữ: ${amountText}).</p>
    <p>Chúng tôi cam kết thanh toán vô điều kiện cho Chủ đầu tư bất kỳ khoản tiền nào trong giới hạn nêu trên trong vòng 05 ngày làm việc kể từ ngày nhận được văn bản yêu cầu thanh toán hợp lệ của Chủ đầu tư, nêu rõ Nhà thầu đã vi phạm nghĩa vụ theo Hợp đồng, mà không cần Chủ đầu tư phải chứng minh.</p>
    <p>Bảo lãnh này có hiệu lực kể từ ngày phát hành và có giá trị đến hết ngày <b>${dmy(until)}</b>. Sau thời hạn này, mọi yêu cầu thanh toán sẽ không được chấp nhận, dù bản gốc thư bảo lãnh có được trả lại hay không.</p>
    <p>Bảo lãnh này chịu sự điều chỉnh của pháp luật Việt Nam và Thông tư số 11/2022/TT-NHNN quy định về bảo lãnh ngân hàng.</p>
    ${signs(null, { title: `ĐẠI DIỆN ${BANK.name.toUpperCase()}`, name: 'Lương Đức Mạnh', note: 'Phó Giám đốc chi nhánh<br>(Ký, đóng dấu)' })}`);
}

export function constructionContract({ c, project, beneficiary, value, valueText }) {
  return page(`
    ${motto('Hà Nội', project.signed)}
    <h1>Hợp đồng thi công xây dựng</h1>
    <p class="center b">Số: ${project.contract}</p>
    <p class="center">Gói thầu: ${project.name}<br>Dự án: ${project.project}</p>
    <h3>BÊN GIAO THẦU (Chủ đầu tư): ${beneficiary.name.toUpperCase()}</h3>
    <p>Địa chỉ: ${beneficiary.address}. Đại diện: Ông ${beneficiary.head} – Giám đốc.</p>
    <h3>BÊN NHẬN THẦU: ${c.name.toUpperCase()}</h3>
    <p>Địa chỉ: ${c.address}. Mã số doanh nghiệp: ${c.taxCode}. Đại diện: Ông ${c.rep.name} – ${c.rep.title}.</p>
    <h3>Điều 1. Nội dung công việc</h3>
    <p>Bên nhận thầu thực hiện thi công xây dựng phần cầu chính, đường dẫn hai đầu cầu, hệ thống thoát nước và an toàn giao thông theo hồ sơ thiết kế bản vẽ thi công được phê duyệt.</p>
    <h3>Điều 2. Giá hợp đồng và hình thức</h3>
    <p>Giá hợp đồng: <b>${money(value)} đồng</b> (${valueText}), đã bao gồm thuế giá trị gia tăng. Loại hợp đồng: trọn gói.</p>
    <h3>Điều 3. Thời gian thực hiện</h3>
    <p>540 ngày kể từ ngày khởi công. Bên nhận thầu chịu phạt 0,1% giá trị phần việc chậm tiến độ cho mỗi ngày chậm, tối đa 12% giá trị hợp đồng.</p>
    <h3>Điều 4. Tạm ứng, thanh toán và bảo lãnh</h3>
    <p>Tạm ứng 15% giá hợp đồng sau khi Bên nhận thầu nộp bảo lãnh tạm ứng. Thanh toán theo khối lượng hoàn thành hằng tháng, giữ lại 5% chờ quyết toán. Bên nhận thầu nộp bảo lãnh thực hiện hợp đồng bằng 10% giá hợp đồng do ngân hàng hoạt động hợp pháp tại Việt Nam phát hành, có hiệu lực đến khi công trình được nghiệm thu, bàn giao.</p>
    <h3>Điều 5. Bảo hành</h3>
    <p>Thời gian bảo hành công trình 24 tháng kể từ ngày nghiệm thu đưa vào sử dụng; bảo đảm bảo hành bằng 3% giá hợp đồng.</p>
    ${signs({ title: 'ĐẠI DIỆN BÊN GIAO THẦU', name: beneficiary.head }, { title: 'ĐẠI DIỆN BÊN NHẬN THẦU', name: c.rep.name })}`);
}

// ---------------------------------------------------------------- Meetings

export function meetingMinutes({ c, number, date, kind, attendees, agenda, decisions, place }) {
  return page(`
    ${header([c.name.toUpperCase()], number, c.city, date)}
    <h1>Biên bản họp ${kind}</h1>
    <p>Hôm nay, vào lúc 09 giờ 00, ${words(date)}, tại ${place ?? 'phòng họp tầng 3, trụ sở Công ty'}, ${kind} ${c.name} tiến hành họp với thành phần như sau:</p>
    <table><tr><th>STT</th><th>Họ và tên</th><th>Chức vụ / tư cách</th><th>Tỷ lệ biểu quyết</th></tr>
      ${attendees.map((a, i) => `<tr><td class="center">${i + 1}</td><td>${a.name}</td><td>${a.role}</td><td class="n">${a.share ?? ''}</td></tr>`).join('')}</table>
    <p>Số ${kind.includes('cổ đông') ? 'cổ đông' : 'thành viên'} dự họp đại diện ${attendees.reduce((s, a) => s + (parseFloat(a.share) || 0), 0)}% tổng số phiếu biểu quyết, đủ điều kiện tiến hành họp theo Điều lệ Công ty. Chủ tọa: ${attendees[0].name}. Thư ký: ${c.accountant.name}.</p>
    <h3>NỘI DUNG CUỘC HỌP</h3>
    ${agenda.map((a, i) => `<p><b>${i + 1}. ${a.title}</b></p><p>${a.text}</p>`).join('')}
    <h3>KẾT QUẢ BIỂU QUYẾT VÀ NỘI DUNG ĐƯỢC THÔNG QUA</h3>
    <p>Tán thành: 100% số phiếu biểu quyết của ${kind.includes('cổ đông') ? 'cổ đông' : 'thành viên'} dự họp. Không tán thành: 0%. Không có ý kiến: 0%.</p>
    <ol>${decisions.map((d) => `<li>${d}</li>`).join('')}</ol>
    <p>Cuộc họp kết thúc lúc 11 giờ 15 cùng ngày. Biên bản đã được đọc lại cho các thành viên dự họp và được nhất trí thông qua.</p>
    ${signs({ title: 'THƯ KÝ', name: c.accountant.name, note: '(Ký, ghi rõ họ tên)' }, { title: 'CHỦ TỌA', name: attendees[0].name, note: '(Ký, ghi rõ họ tên)' })}`);
}

// ---------------------------------------------------------------- Services and trade

export function collectionContract({ c, branch, number, date, until, fee, points, staff }) {
  return page(`
    ${header([BANK.name.toUpperCase(), branch.name], number, branch.city, date)}
    <h1>Hợp đồng cung cấp dịch vụ thu hộ</h1>
    <p>Hôm nay, ${words(date)}, tại ${branch.name}, chúng tôi gồm: Bên A – <b>${BANK.name} – ${branch.name}</b>, địa chỉ ${branch.address}; Bên B – <b>${c.name}</b>, mã số thuế ${c.taxCode}, tài khoản thanh toán ${c.account}, đại diện Ông/Bà ${c.rep.name} – ${c.rep.title}.</p>
    <h3>Điều 1. Phạm vi dịch vụ</h3>
    <p>Bên A thu hộ tiền bán hàng của Bên B tại ${points} cửa hàng trong chuỗi bằng hình thức: (i) nhận nộp tiền mặt tại quầy và qua dịch vụ thu tiền tận nơi; (ii) thu qua mã QR động in trên hóa đơn bán lẻ; (iii) thu qua tài khoản định danh riêng cho từng cửa hàng. Tiền thu được ghi có vào tài khoản của Bên B trong ngày làm việc.</p>
    <h3>Điều 2. Đối soát</h3>
    <p>Hằng ngày trước 09 giờ 00, Bên A gửi bảng đối soát giao dịch của ngày làm việc liền trước qua email ${c.email} và trên Internet Banking. Bên B phản hồi sai lệch (nếu có) trong 02 ngày làm việc; quá thời hạn này coi như Bên B đã xác nhận số liệu.</p>
    <h3>Điều 3. Phí dịch vụ</h3>
    <table><tr><th>Hình thức thu</th><th>Mức phí</th></tr>
      <tr><td>Thu tiền mặt tại cửa hàng (tận nơi)</td><td>${fee.cash}</td></tr>
      <tr><td>Thu qua mã QR / tài khoản định danh</td><td>${fee.qr}</td></tr>
      <tr><td>Bảng đối soát, Internet Banking</td><td>Miễn phí</td></tr></table>
    <p>Phí được tính theo tháng và trích tự động từ tài khoản của Bên B vào ngày làm việc đầu tiên của tháng kế tiếp.</p>
    <h3>Điều 4. Trách nhiệm của các bên</h3>
    <p>Bên A bảo đảm an toàn tiền mặt từ khi nhận bàn giao tại cửa hàng; chịu trách nhiệm bồi hoàn nếu thất thoát do lỗi của Bên A. Bên B cung cấp danh sách cửa hàng, người phụ trách nộp tiền và thông báo khi có thay đổi ít nhất 03 ngày làm việc.</p>
    <h3>Điều 5. Hiệu lực</h3>
    <p>Hợp đồng có hiệu lực đến ngày ${dmy(until)} và tự động gia hạn từng kỳ 12 tháng nếu không bên nào thông báo chấm dứt trước 30 ngày.</p>
    ${signs({ title: 'ĐẠI DIỆN BÊN B', name: c.rep.name }, { title: 'ĐẠI DIỆN BÊN A', name: staff })}`);
}

export function storeList({ c, date, stores }) {
  return page(`
    <p class="center b" style="font-size:14pt">DANH SÁCH CỬA HÀNG ĐĂNG KÝ THU HỘ</p>
    <p class="center">${c.name} – MST ${c.taxCode}</p>
    <p class="center i">Kèm theo hợp đồng thu hộ – cập nhật ngày ${dmy(date)}</p>
    <table class="plain" style="font-size:13pt;margin-top:10pt"><tr class="b"><td>Mã</td><td>Cửa hàng</td><td>Địa chỉ</td><td>Người nộp tiền</td></tr>
      ${stores.map((s) => `<tr><td>${s[0]}</td><td>${s[1]}</td><td>${s[2]}</td><td>${s[3]}</td></tr>`).join('')}</table>
    <p>Ghi chú: Thời gian thu tiền tận nơi từ 20 giờ 30 đến 21 giờ 30 hằng ngày, kể cả thứ Bảy, Chủ nhật.</p>
    <p class="right b" style="margin-top:12pt">Người lập: ${c.accountant.name}</p>`, 'body{font-size:14pt}');
}

export function salesContract({ c, number, date, seller, goods, total, currency, incoterm, payment, shipment }) {
  return page(`
    <p class="center b" style="font-size:15pt">HỢP ĐỒNG MUA BÁN HÀNG HÓA / SALES CONTRACT</p>
    <p class="center">Số / No.: ${number} – Ngày / Date: ${dmy(date)}</p>
    <h3>BÊN BÁN / THE SELLER: ${seller.name}</h3>
    <p>Địa chỉ / Address: ${seller.address}<br>Đại diện / Represented by: ${seller.head}</p>
    <h3>BÊN MUA / THE BUYER: ${c.name.toUpperCase()}</h3>
    <p>Địa chỉ / Address: ${c.address}<br>Mã số thuế / Tax code: ${c.taxCode}<br>Đại diện / Represented by: ${c.rep.name} – ${c.rep.title}</p>
    <h3>Điều 1. Hàng hóa, số lượng, giá / Commodity, quantity, price</h3>
    <table><tr><th>Mô tả hàng hóa</th><th>Số lượng</th><th>Đơn giá</th><th>Thành tiền</th></tr>
      ${goods.map((g) => `<tr><td>${g.name}</td><td class="n">${g.qty}</td><td class="n">${g.price}</td><td class="n">${g.amount}</td></tr>`).join('')}
      <tr class="b"><td colspan="3">Tổng cộng / Total (${incoterm})</td><td class="n">${total} ${currency}</td></tr></table>
    <h3>Điều 2. Giao hàng / Shipment</h3>
    <p>${shipment}</p>
    <h3>Điều 3. Thanh toán / Payment</h3>
    <p>${payment}</p>
    <h3>Điều 4. Chứng từ / Documents required</h3>
    <ul><li>Hóa đơn thương mại đã ký / Signed commercial invoice: 03 bản gốc;</li>
      <li>Bộ đầy đủ vận đơn đường biển sạch đã xếp hàng, ghi "Freight prepaid", theo lệnh ${BANK.name};</li>
      <li>Phiếu đóng gói, Giấy chứng nhận xuất xứ form E, Giấy chứng nhận chất lượng và số lượng do nhà sản xuất cấp.</li></ul>
    <h3>Điều 5. Bảo hành, khiếu nại, trọng tài / Warranty, claim, arbitration</h3>
    <p>Bảo hành 12 tháng kể từ ngày lắp đặt. Khiếu nại về chất lượng trong 30 ngày kể từ ngày hàng đến cảng đích. Tranh chấp được giải quyết tại Trung tâm Trọng tài Quốc tế Việt Nam (VIAC) theo Quy tắc tố tụng trọng tài của Trung tâm này.</p>
    ${signs({ title: 'BÊN BÁN / THE SELLER', name: seller.head }, { title: 'BÊN MUA / THE BUYER', name: c.rep.name })}`);
}

export function lcApplication({ c, branch, number, date, amount, seller, contractNo, expiry, latestShipment }) {
  return page(`
    ${header([c.name.toUpperCase()], number, c.city, date)}
    <h1>Đơn đề nghị phát hành thư tín dụng</h1>
    <p class="sub">Application for irrevocable documentary credit</p>
    <p>Kính gửi: ${BANK.name} – ${branch.name}</p>
    <table>
      <tr><td style="width:38%">Loại thư tín dụng</td><td>Không hủy ngang, trả chậm 90 ngày kể từ ngày vận đơn</td></tr>
      <tr><td>Người yêu cầu (Applicant)</td><td>${c.name}, ${c.address}</td></tr>
      <tr><td>Người thụ hưởng (Beneficiary)</td><td>${seller.name}, ${seller.address}</td></tr>
      <tr><td>Ngân hàng thông báo</td><td>${seller.bank}</td></tr>
      <tr><td>Số tiền (Amount)</td><td><b>USD ${amount}</b>, dung sai +/- 5%</td></tr>
      <tr><td>Hợp đồng cơ sở</td><td>Số ${contractNo}</td></tr>
      <tr><td>Giao hàng từng phần / chuyển tải</td><td>Không cho phép / Cho phép</td></tr>
      <tr><td>Cảng xếp hàng / Cảng dỡ hàng</td><td>Shanghai, China / Cát Lái, TP. Hồ Chí Minh, Việt Nam</td></tr>
      <tr><td>Ngày giao hàng chậm nhất</td><td>${dmy(latestShipment)}</td></tr>
      <tr><td>Ngày và nơi hết hiệu lực</td><td>${dmy(expiry)} tại quầy ngân hàng thông báo</td></tr>
      <tr><td>Phí ngoài Việt Nam</td><td>Do người thụ hưởng chịu</td></tr></table>
    <p>Chúng tôi đề nghị Ngân hàng ký quỹ 20% trị giá thư tín dụng từ tài khoản ${c.account}; phần còn lại sử dụng hạn mức tài trợ thương mại đã được cấp. Chúng tôi cam kết thanh toán đầy đủ khi bộ chứng từ phù hợp được xuất trình, chấp nhận UCP 600 và ISBP 821 của Phòng Thương mại Quốc tế.</p>
    ${signs({ title: 'KẾ TOÁN TRƯỞNG', name: c.accountant.name, note: '(Ký, ghi rõ họ tên)' }, { title: c.rep.title.toUpperCase(), name: c.rep.name })}`);
}

export function purchaseContract({ c, number, date, supplier, tons, price, until }) {
  return page(`
    ${motto(c.city, date)}
    <h1>Hợp đồng nguyên tắc mua bán cá tra nguyên liệu</h1>
    <p class="center b">Số: ${number}</p>
    <p><b>Bên A (Bên mua): ${c.name}</b>, mã số doanh nghiệp ${c.taxCode}, địa chỉ ${c.address}, đại diện Ông ${c.rep.name} – ${c.rep.title}.</p>
    <p><b>Bên B (Bên bán): ${supplier.name}</b>, địa chỉ ${supplier.address}, đại diện ${supplier.head}.</p>
    <h3>Điều 1. Hàng hóa</h3>
    <p>Cá tra nguyên liệu nuôi theo tiêu chuẩn ASC/BAP, cỡ 700–900 gram/con, thịt trắng, không tồn dư kháng sinh cấm; dự kiến ${money(tons)} tấn trong thời hạn hợp đồng, giao theo từng đơn đặt hàng.</p>
    <h3>Điều 2. Giá và thanh toán</h3>
    <p>Giá tham chiếu ${money(price)} đồng/kg tại bờ ao, điều chỉnh theo giá thị trường từng tuần. Bên A thanh toán bằng chuyển khoản qua ${BANK.name} trong 07 ngày kể từ ngày nhận đủ hàng và hóa đơn giá trị gia tăng.</p>
    <h3>Điều 3. Kiểm tra chất lượng</h3>
    <p>Mỗi ao được lấy mẫu kiểm tra kháng sinh tại phòng thí nghiệm được công nhận trước thu hoạch 07 ngày; lô không đạt bị từ chối, Bên B chịu chi phí kiểm nghiệm.</p>
    <h3>Điều 4. Hiệu lực</h3>
    <p>Hợp đồng có hiệu lực đến ngày ${dmy(until)}.</p>
    ${signs({ title: 'ĐẠI DIỆN BÊN A', name: c.rep.name }, { title: 'ĐẠI DIỆN BÊN B', name: supplier.head })}`);
}

export function cardContract({ c, branch, number, date, until, cards }) {
  return page(`
    ${header([BANK.name.toUpperCase(), branch.name], number, branch.city, date)}
    <h1>Hợp đồng phát hành và sử dụng thẻ tín dụng doanh nghiệp</h1>
    <p>Bên phát hành: ${BANK.name} – ${branch.name}. Chủ thẻ chính: <b>${c.name}</b>, mã số thuế ${c.taxCode}, đại diện ${c.rep.name} – ${c.rep.title}.</p>
    <h3>Điều 1. Thẻ phát hành</h3>
    <table><tr><th>Người sử dụng thẻ</th><th>Chức vụ</th><th>Hạn mức (đồng)</th></tr>
      ${cards.map((x) => `<tr><td>${x.name}</td><td>${x.role}</td><td class="n">${money(x.limit)}</td></tr>`).join('')}</table>
    <p>Tổng hạn mức tín dụng của Chủ thẻ chính: ${money(cards.reduce((s, x) => s + x.limit, 0))} đồng, bảo đảm bằng tiền gửi có kỳ hạn tại Ngân hàng.</p>
    <h3>Điều 2. Sao kê và thanh toán</h3>
    <p>Ngày lập sao kê: ngày 20 hằng tháng. Hạn thanh toán: 15 ngày kể từ ngày sao kê. Chủ thẻ chính ủy quyền trích nợ tự động 100% dư nợ sao kê từ tài khoản ${c.account}.</p>
    <h3>Điều 3. Phí và lãi</h3>
    <p>Phí thường niên 300.000 đồng/thẻ; miễn phí năm đầu. Lãi suất áp dụng cho dư nợ không thanh toán đúng hạn 24%/năm. Phí giao dịch ngoại tệ 2,5% giá trị giao dịch.</p>
    <h3>Điều 4. An toàn sử dụng thẻ</h3>
    <p>Chủ thẻ đăng ký nhận thông báo giao dịch qua ứng dụng, xác thực giao dịch trực tuyến bằng mã OTP; thông báo ngay cho Ngân hàng qua tổng đài ${BANK.hotline} khi mất thẻ hoặc phát hiện giao dịch bất thường.</p>
    <h3>Điều 5. Hiệu lực</h3>
    <p>Hợp đồng có hiệu lực đến ngày ${dmy(until)}.</p>
    ${signs({ title: 'CHỦ THẺ CHÍNH', name: c.rep.name }, { title: 'ĐẠI DIỆN NGÂN HÀNG', name: 'Phạm Ngọc Lan' })}`);
}

export function confirmation({ issuer, taxCode, date, about }) {
  return page(`
    ${header([issuer.toUpperCase()], `${date.getFullYear()}/XN`, 'Hà Nội', date)}
    <h1>Giấy xác nhận</h1>
    <p>${issuer}, mã số thuế: ${taxCode}, xác nhận: ${about}</p>
    <p>Giấy xác nhận được cấp theo đề nghị của khách hàng để bổ sung hồ sơ tại ngân hàng.</p>
    ${signs(null, { title: 'GIÁM ĐỐC', name: 'Trần Văn Lực' })}`);
}

export function transferList({ c, date, rows }) {
  return page(`
    <p class="b">${c.name.toUpperCase()}</p>
    <h1>Bảng kê chứng từ thanh toán gửi ngân hàng</h1>
    <p class="sub">Ngày ${dmy(date)}</p>
    <table><tr><th>STT</th><th>Số hóa đơn</th><th>Người thụ hưởng</th><th>Số tiền (đồng)</th></tr>
      ${rows.map((r, i) => `<tr><td class="center">${i + 1}</td><td>${r[0]}</td><td>${r[1]}</td><td class="n">${money(r[2])}</td></tr>`).join('')}</table>`);
}
