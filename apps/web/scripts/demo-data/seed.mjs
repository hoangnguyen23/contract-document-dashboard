// Fills a freshly reset demo with 12 realistic dossiers, each showing a different situation, through the real API
// (so files are scanned, encrypted, OCR'd and logged exactly as in use). Run by scripts/reset-demo-data.ps1.
// Usage: CG_DEMO_PASSWORD=... JAVA_HOME=... node apps/web/scripts/demo-data/seed.mjs [folder for the try-it-yourself files]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import * as T from './documents.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const API = process.env.CG_API_ORIGIN ?? 'http://127.0.0.1:8081';
const PASSWORD = process.env.CG_DEMO_PASSWORD;
const PREVIEW = process.argv[2] === '--preview' ? process.argv[3] : null;
const TRY_DIR = PREVIEW ? null : process.argv[2] ?? join(ROOT, 'var', 'demo-files');
if (!PASSWORD && !PREVIEW) throw new Error('Set CG_DEMO_PASSWORD to the demo password.');

// ---------------------------------------------------------------- Dates relative to today, so "expires in 12 days" stays true

const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);
const days = (n) => new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() + n);
const months = (n, day) => new Date(TODAY.getFullYear(), TODAY.getMonth() + n, day ?? TODAY.getDate());
const date = (y, m, d) => new Date(y, m - 1, d);
const YEAR = TODAY.getFullYear();

// ---------------------------------------------------------------- API client (cookie + CSRF, like the browser)

async function signIn(username) {
  let cookie = '', csrf = '';
  async function call(method, path, body) {
    const headers = { cookie };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrf;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const response = await fetch(API + path, { method, headers, body: payload });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const type = response.headers.get('content-type') ?? '';
    const data = type.includes('json') ? await response.json() : await response.arrayBuffer();
    if (data && typeof data.csrfToken === 'string') csrf = data.csrfToken;
    if (!response.ok) throw new Error(`${username}: ${method} ${path} → ${response.status} ${JSON.stringify(data).slice(0, 300)}`);
    return data;
  }
  await call('GET', '/api/v1/session');
  await call('POST', '/api/v1/session/login', { username, password: PASSWORD });
  return call;
}

// ---------------------------------------------------------------- Rendering

let browser;
async function render(html, kind) {
  const page = await browser.newPage(kind === 'pdf' ? {} : { viewport: { width: 860, height: 300 }, deviceScaleFactor: 2 });
  try {
    if (kind === 'pdf') {
      await page.setContent(html, { waitUntil: 'load' });
      return Buffer.from(await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true }));
    }
    // A sheet of paper photographed on a desk: off-white, slightly turned, uneven light.
    const photo = `<style>
      html { background: radial-gradient(circle at 30% 20%, #9b968c, #6f6a61); padding: 28px 0 40px; }
      body { width: 760px; margin: 0 auto; padding: 46px 52px 60px; background: linear-gradient(170deg, #fbf8ef, #ece7da 70%, #e2dccd);
             transform: rotate(${kind === 'photo' ? '-0.8deg' : '0.3deg'}); box-shadow: 0 8px 24px rgba(0,0,0,.45);
             filter: contrast(1.04) ${kind === 'photo' ? 'brightness(.96) saturate(.85)' : 'grayscale(1)'}; }
    </style>`;
    await page.setContent(html.replace('</head>', `${photo}</head>`), { waitUntil: 'load' });
    return Buffer.from(await page.screenshot({ fullPage: true, type: 'jpeg', quality: 80 }));
  } finally {
    await page.close();
  }
}

let classpath;
function sign(pdf, signer, reason, location) {
  if (!classpath) {
    const out = join(ROOT, 'var', 'demo-signer-classpath.txt');
    const mvnw = join(ROOT, 'apps', 'api', process.platform === 'win32' ? 'mvnw.cmd' : 'mvnw');
    const args = ['-q', '-o', 'dependency:build-classpath', `-Dmdep.outputFile=${out}`];
    // A .cmd file runs through cmd.exe on Windows.
    if (process.platform === 'win32') execFileSync('cmd.exe', ['/c', mvnw, ...args], { cwd: join(ROOT, 'apps', 'api'), stdio: 'inherit' });
    else execFileSync(mvnw, args, { cwd: join(ROOT, 'apps', 'api'), stdio: 'inherit' });
    classpath = readFileSync(out, 'utf8').trim();
  }
  const dir = join(tmpdir(), 'archive-demo-sign');
  mkdirSync(dir, { recursive: true });
  const input = join(dir, 'in.pdf'), output = join(dir, 'out.pdf');
  writeFileSync(input, pdf);
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  // Java reads its arguments in the system's encoding and loses the Vietnamese letters where that is plain ASCII, as in
  // a bare Linux container, so the texts go percent-encoded.
  execFileSync(java, ['-cp', classpath, join(HERE, 'SignPdf.java'), input, output, ...[signer, reason, location].map(encodeURIComponent)], { stdio: 'inherit' });
  return readFileSync(output);
}

// ---------------------------------------------------------------- People and companies (all made up)

const person = (name, gender, born, id, home, extra = {}) => ({
  name, gender, born, id, home, idIssued: date(2021, 4, 12), idExpires: date(born.getFullYear() + 60, born.getMonth() + 1, born.getDate()), ...extra,
});

const BRANCHES = {
  B01: { name: 'Chi nhánh Hà Nội', city: 'Hà Nội', address: '25 Lý Thường Kiệt, phường Cửa Nam, Hà Nội' },
  B02: { name: 'Chi nhánh TP. Hồ Chí Minh', city: 'TP. Hồ Chí Minh', address: '72 Lê Thánh Tôn, phường Sài Gòn, TP. Hồ Chí Minh' },
};
const HN = { registryUpper: 'SỞ TÀI CHÍNH THÀNH PHỐ HÀ NỘI', registry: 'Phòng Đăng ký kinh doanh – Sở Tài chính Hà Nội', city: 'Hà Nội', registrar: 'Nguyễn Thị Lan Phương' };
const SG = { registryUpper: 'SỞ TÀI CHÍNH THÀNH PHỐ HỒ CHÍ MINH', registry: 'Phòng Đăng ký kinh doanh – Sở Tài chính TP. Hồ Chí Minh', city: 'TP. Hồ Chí Minh', registrar: 'Lê Hoàng Phúc' };
const CT = { registryUpper: 'SỞ TÀI CHÍNH THÀNH PHỐ CẦN THƠ', registry: 'Phòng Đăng ký kinh doanh – Sở Tài chính Cần Thơ', city: 'Cần Thơ', registrar: 'Trương Minh Khoa' };
const TNHH = { kind: 'tnhh', kindUpper: 'CÔNG TY TRÁCH NHIỆM HỮU HẠN HAI THÀNH VIÊN TRỞ LÊN', kindText: 'công ty trách nhiệm hữu hạn hai thành viên trở lên' };
const CP = { kind: 'cp', kindUpper: 'CÔNG TY CỔ PHẦN', kindText: 'công ty cổ phần' };

const minhAnhRep = person('Nguyễn Văn An', 'Nam', date(1978, 3, 14), '001078012345', 'Số 6 ngõ 120 Hoàng Quốc Việt, phường Nghĩa Đô, Hà Nội', { title: 'Giám đốc', phone: '0912 345 678' });
const C = {
  minhAnh: {
    ...TNHH, ...HN, branch: 'B01', name: 'Công ty TNHH Thương mại Minh Anh', english: 'Minh Anh Trading Company Limited', abbr: 'MINH ANH CO., LTD',
    taxCode: '0101234567', address: 'Số 12 Trần Hưng Đạo, phường Hoàn Kiếm, Hà Nội', phone: '024 3825 6789', email: 'ketoan@minhanh.example',
    business: 'Bán buôn thiết bị điện, dây cáp điện và vật liệu điện dân dụng', capital: 15e9, capitalText: 'Mười lăm tỷ đồng',
    founded: date(2012, 8, 20), staff: 64, market: 'là 230 đại lý và nhà thầu cơ điện tại Hà Nội và các tỉnh phía Bắc', account: '1020 0458 7712',
    rep: minhAnhRep, contactName: 'Phạm Thị Hương', charterRevision: 3,
    accountant: person('Phạm Thị Hương', 'Nữ', date(1986, 11, 2), '001186034567', 'Phường Cầu Giấy, Hà Nội', { decision: '05/2025/QĐ-MA', appointed: date(2025, 1, 2), cert: 'KTT-2019-04412' }),
    members: [{ name: 'Nguyễn Văn An', home: 'Phường Nghĩa Đô, Hà Nội', amount: 9e9, share: 60, id: '001078012345' },
      { name: 'Lê Thị Mai', home: 'Phường Ba Đình, Hà Nội', amount: 6e9, share: 40, id: '001182056789' }],
    lines: ['Bán buôn thiết bị và linh kiện điện, dây cáp điện (mã ngành 4659)', 'Bán buôn vật liệu, thiết bị lắp đặt khác trong xây dựng (4663)', 'Lắp đặt hệ thống điện (4321)', 'Kho bãi và lưu giữ hàng hóa (5210)'],
    planText: 'Năm tới Công ty tập trung vào dòng sản phẩm tủ điện và cáp hạ thế cho các dự án nhà ở xã hội tại Hà Nội, Bắc Ninh, Hưng Yên; đã ký hợp đồng nguyên tắc với 3 nhà thầu cơ điện lớn với tổng giá trị dự kiến 46 tỷ đồng.',
    collateral: 'quyền đòi nợ phát sinh từ các hợp đồng bán hàng và hàng tồn kho luân chuyển trị giá tối thiểu 12 tỷ đồng',
  },
  hongHa: {
    ...CP, ...HN, branch: 'B01', name: 'Công ty Cổ phần Xây dựng Hồng Hà', english: 'Hong Ha Construction Joint Stock Company', abbr: 'HONG HA CONS',
    taxCode: '0107654321', address: '88 Nguyễn Trãi, phường Thanh Xuân, Hà Nội', phone: '024 3557 2468', email: 'hongha@xaydung.example',
    business: 'Xây dựng công trình đường bộ, cầu và công trình kỹ thuật dân dụng', capital: 80e9, capitalText: 'Tám mươi tỷ đồng',
    founded: date(2009, 5, 11), staff: 310, market: 'là các chủ đầu tư dự án giao thông của thành phố và các tỉnh đồng bằng sông Hồng', account: '1020 0733 1904',
    rep: person('Đỗ Văn Hùng', 'Nam', date(1969, 9, 5), '001069008812', 'Phường Thanh Xuân, Hà Nội', { title: 'Tổng Giám đốc', phone: '0903 221 456' }),
    deputy: person('Trịnh Quốc Bảo', 'Nam', date(1981, 2, 17), '036081004521', 'Phường Hà Đông, Hà Nội', { title: 'Phó Tổng Giám đốc' }),
    accountant: person('Đỗ Thị Hồng', 'Nữ', date(1984, 6, 30), '001184011223', 'Phường Thanh Xuân, Hà Nội', { decision: '12/2021/QĐ-HH', appointed: date(2021, 3, 1), cert: 'KTT-2016-01877' }),
    contactName: 'Đỗ Thị Hồng', charterRevision: 4, members: [], lines: [],
  },
  anPhat: {
    ...TNHH, ...HN, branch: 'B01', name: 'Công ty TNHH Thực phẩm An Phát', english: 'An Phat Foods Company Limited', abbr: 'AN PHAT FOODS',
    taxCode: '0108899001', address: 'Lô C4 Khu công nghiệp Quang Minh, xã Quang Minh, Hà Nội', phone: '024 3886 1122', email: 'taichinh@anphatfoods.example',
    business: 'Sản xuất và bán lẻ thực phẩm chế biến sẵn qua chuỗi cửa hàng', capital: 8e9, capitalText: 'Tám tỷ đồng', founded: date(2017, 2, 9),
    staff: 140, market: 'bán lẻ qua 9 cửa hàng tại nội thành Hà Nội', account: '1020 1199 0087',
    rep: person('Hoàng Minh Phát', 'Nam', date(1985, 12, 1), '001085029934', 'Phường Long Biên, Hà Nội', { title: 'Giám đốc', phone: '0988 112 233' }),
    accountant: person('Kiều Thị Ngọc', 'Nữ', date(1990, 7, 21), '001190044556', 'Phường Bồ Đề, Hà Nội', { decision: '01/2023/QĐ-AP', appointed: date(2023, 1, 3), cert: 'KTT-2021-07720' }),
    contactName: 'Kiều Thị Ngọc', members: [], lines: [],
  },
  thanhDo: {
    ...CP, ...HN, branch: 'B01', name: 'Công ty Cổ phần Dược phẩm Thành Đô', english: 'Thanh Do Pharmaceutical Joint Stock Company', abbr: 'THANH DO PHARMA',
    taxCode: '0105566778', address: 'Số 45 phố Láng Hạ, phường Giảng Võ, Hà Nội', phone: '024 3514 7788', email: 'phaply@thanhdopharma.example',
    business: 'Sản xuất thuốc, hóa dược và dược liệu; bán buôn dược phẩm', capital: 120e9, capitalText: 'Một trăm hai mươi tỷ đồng', founded: date(2006, 10, 3),
    staff: 420, market: 'là 1.800 nhà thuốc và 60 bệnh viện', account: '1020 0042 5560',
    rep: person('Ngô Thị Thu Trang', 'Nữ', date(1979, 4, 8), '001179017755', 'Phường Tây Hồ, Hà Nội', { title: 'Tổng Giám đốc', phone: '0913 778 899' }),
    oldRep: person('Vũ Đức Thành', 'Nam', date(1958, 1, 22), '001058002211', 'Phường Đống Đa, Hà Nội', { title: 'Tổng Giám đốc' }),
    accountant: person('Lã Văn Quyết', 'Nam', date(1983, 10, 10), '001083031199', 'Phường Đống Đa, Hà Nội', { decision: '07/2020/QĐ-TĐ', appointed: date(2020, 6, 1), cert: 'KTT-2015-00931' }),
    contactName: 'Lã Văn Quyết', members: [], lines: [], charterRevision: 6,
  },
  goViet: {
    ...TNHH, ...HN, branch: 'B01', name: 'Công ty TNHH Nội thất Gỗ Việt', english: 'Go Viet Furniture Company Limited', abbr: 'GO VIET FURNITURE',
    taxCode: '0109988776', address: 'Cụm công nghiệp Liên Hà, xã Đan Phượng, Hà Nội', phone: '024 3363 9900', email: 'nhansu@goviet.example',
    business: 'Sản xuất đồ gỗ nội thất xuất khẩu', capital: 12e9, capitalText: 'Mười hai tỷ đồng', founded: date(2019, 6, 18), staff: 186,
    market: 'xuất khẩu sang Nhật Bản và Hàn Quốc', account: '1020 2210 4433',
    rep: person('Bùi Văn Tâm', 'Nam', date(1982, 8, 25), '001082040011', 'Xã Đan Phượng, Hà Nội', { title: 'Giám đốc', phone: '0977 445 566' }),
    accountant: person('Nguyễn Thị Yến', 'Nữ', date(1992, 3, 3), '001192055667', 'Xã Đan Phượng, Hà Nội', { decision: '02/2024/QĐ-GV', appointed: date(2024, 2, 1), cert: 'KTT-2022-08814' }),
    contactName: 'Nguyễn Thị Yến', members: [{ name: 'Bùi Văn Tâm', home: 'Xã Đan Phượng, Hà Nội', amount: 7.2e9, share: 60, id: '001082040011' }, { name: 'Bùi Thị Hạnh', home: 'Xã Đan Phượng, Hà Nội', amount: 4.8e9, share: 40, id: '001187062233' }], lines: [],
  },
  phuongNam: {
    ...TNHH, ...SG, branch: 'B02', name: 'Công ty TNHH Logistics Phương Nam', english: 'Phuong Nam Logistics Company Limited', abbr: 'PHUONG NAM LOGISTICS',
    taxCode: '0312345678', address: '45 Nguyễn Huệ, phường Sài Gòn, TP. Hồ Chí Minh', phone: '028 3822 4567', email: 'tuan.vo@phuongnam.example',
    business: 'Dịch vụ logistics, kho bãi và nhập khẩu thiết bị kho vận', capital: 25e9, capitalText: 'Hai mươi lăm tỷ đồng', founded: date(2014, 3, 27),
    staff: 95, market: 'là các nhà sản xuất hàng tiêu dùng tại khu vực phía Nam', account: '2050 0311 8890', usd: true,
    rep: person('Võ Minh Tuấn', 'Nam', date(1980, 5, 19), '079080013579', 'Phường Bến Thành, TP. Hồ Chí Minh', { title: 'Giám đốc', phone: '0901 234 567' }),
    accountant: person('Trần Thị Kim Ngân', 'Nữ', date(1988, 9, 9), '079188024680', 'Phường Bình Thạnh, TP. Hồ Chí Minh', { title: 'Kế toán trưởng', decision: '03/2022/QĐ-PN', appointed: date(2022, 4, 1), cert: 'KTT-2018-05531' }),
    contactName: 'Võ Minh Tuấn', charterRevision: 2,
    members: [{ name: 'Võ Minh Tuấn', home: 'Phường Bến Thành, TP. Hồ Chí Minh', amount: 15e9, share: 60, id: '079080013579' }, { name: 'Đinh Thị Lệ Thu', home: 'Phường Thủ Đức, TP. Hồ Chí Minh', amount: 10e9, share: 40, id: '079183011246' }],
    lines: ['Kho bãi và lưu giữ hàng hóa (5210)', 'Hoạt động dịch vụ hỗ trợ khác liên quan đến vận tải (5229)', 'Vận tải hàng hóa bằng đường bộ (4933)', 'Bán buôn máy móc, thiết bị và phụ tùng máy khác (4659)'],
  },
  mekong: {
    ...CP, ...CT, branch: 'B02', name: 'Công ty Cổ phần Thủy sản Mekong Xanh', english: 'Mekong Xanh Seafood Joint Stock Company', abbr: 'MEKONG XANH SEAFOOD',
    taxCode: '1801234567', address: 'Khu công nghiệp Trà Nóc 2, phường Thới An Đông, Cần Thơ', phone: '0292 384 1188', email: 'finance@mekongxanh.example',
    business: 'Chế biến và xuất khẩu cá tra phi lê đông lạnh', capital: 150e9, capitalText: 'Một trăm năm mươi tỷ đồng', founded: date(2011, 7, 1),
    staff: 1250, market: 'xuất khẩu sang 18 thị trường, lớn nhất là Hoa Kỳ, EU và Trung Đông', account: '2050 0905 6612', usd: true,
    rep: person('Huỳnh Văn Lợi', 'Nam', date(1972, 11, 30), '092072006677', 'Phường Ninh Kiều, Cần Thơ', { title: 'Tổng Giám đốc', phone: '0939 118 822' }),
    accountant: person('Lâm Ngọc Diễm', 'Nữ', date(1987, 1, 15), '092187019988', 'Phường Bình Thủy, Cần Thơ', { decision: '09/2019/QĐ-MX', appointed: date(2019, 9, 1), cert: 'KTT-2017-02219' }),
    contactName: 'Lâm Ngọc Diễm', members: [], lines: [], charterRevision: 5,
    planText: 'Vụ thu hoạch chính từ tháng 3 đến tháng 8; Công ty đã ký đơn hàng xuất khẩu 6.800 tấn phi lê cho các nhà nhập khẩu tại Hoa Kỳ và Ả Rập Xê Út, giá bình quân 2,95 USD/kg, cần vốn mua cá nguyên liệu từ 42 hộ nuôi liên kết.',
    collateral: 'quyền sử dụng đất và nhà xưởng tại Khu công nghiệp Trà Nóc 2 cùng các khoản phải thu xuất khẩu',
  },
  saiGonXanh: {
    ...TNHH, ...SG, branch: 'B02', name: 'Công ty TNHH Thương mại Dịch vụ Sài Gòn Xanh', english: 'Sai Gon Xanh Trading and Services Company Limited', abbr: 'SAI GON XANH CO.',
    taxCode: '0315556677', address: '210 Võ Văn Tần, phường Bàn Cờ, TP. Hồ Chí Minh', phone: '028 3930 5566', email: 'admin@saigonxanh.example',
    business: 'Tổ chức sự kiện, hội nghị và du lịch doanh nghiệp', capital: 5e9, capitalText: 'Năm tỷ đồng', founded: date(2018, 11, 6),
    staff: 38, market: 'là doanh nghiệp FDI tại TP. Hồ Chí Minh và Bình Dương', account: '2050 1477 2301',
    rep: person('Đặng Thị Thanh Thảo', 'Nữ', date(1987, 2, 14), '079187030451', 'Phường Bàn Cờ, TP. Hồ Chí Minh', { title: 'Giám đốc', phone: '0908 556 677' }),
    accountant: person('Phan Quốc Huy', 'Nam', date(1991, 8, 8), '079091040562', 'Phường Gia Định, TP. Hồ Chí Minh', { title: 'Kế toán trưởng', decision: '01/2019/QĐ-SGX', appointed: date(2019, 1, 2), cert: 'KTT-2018-06607' }),
    contactName: 'Đặng Thị Thanh Thảo', members: [], lines: [],
  },
};

// ---------------------------------------------------------------- The scenarios

const STAFF = { B01: 'demo.staff', B02: 'demo.staff2' };
const SUPERVISOR = { B01: 'demo.supervisor', B02: 'demo.supervisor2' };
const BANKER = { B01: { name: 'Lương Đức Mạnh', title: 'Phó Giám đốc chi nhánh', poa: '118/2026/UQ-HTB' }, B02: { name: 'Phạm Ngọc Lan', title: 'Trưởng phòng Khách hàng doanh nghiệp', poa: '204/2026/UQ-HTB' } };
const STAFF_NAME = { B01: 'Nguyễn Thu Hà', B02: 'Lê Hoàng Nam' };
const SUPERVISOR_NAME = { B01: 'Trần Minh Quân', B02: 'Phạm Ngọc Lan' };

const pdf = (html, extra = {}) => ({ kind: 'pdf', html, ...extra });
const photo = (html) => ({ kind: 'photo', html });
const scan = (html) => ({ kind: 'scan', html });

// The true details of the documents the AI reads (see the accuracy page): what a person would confirm on upload.
const truth = {
  creditContract: (a) => ({ borrower: a.c.name, amount: String(a.amount), ...(a.variant === 1 ? {} : { interestRate: '7,9%/năm' }),
    term: `kể từ ngày ký Hợp đồng đến hết ngày ${T.dmy(a.until)}`, collateral: a.collateral }),
  businessRegistration: (a) => ({ taxCode: a.c.taxCode, companyName: a.c.name, representative: a.c.rep.name, charterCapital: String(a.c.capital), address: a.c.address }),
  powerOfAttorney: (a) => ({ grantor: a.c.rep.name, grantee: a.to.name, scope: a.scope.map((s) => s.replace(/[;.]$/, '')).join('; ') }),
  guarantee: (a) => ({ amount: String(a.amount), beneficiary: a.beneficiary.name }),
};
const withTruth = (name) => (args, extra) => ({ file: pdf(T[name](args), extra), details: truth[name](args) });
const credit = withTruth('creditContract'), registration = withTruth('businessRegistration'), poa = withTruth('powerOfAttorney'), guaranteeDoc = withTruth('guarantee');

const machines = [
  { name: 'Máy xúc đào bánh xích Komatsu PC210-10M0', serial: 'KMTPC210V52G4811', year: 2022, value: 2.15e9, state: 'Hoạt động tốt, 3.150 giờ máy' },
  { name: 'Cần trục bánh lốp Tadano GR-500EX', serial: 'FA4410-55127', year: 2021, value: 4.6e9, state: 'Hoạt động tốt, đã kiểm định 06/2026' },
  { name: 'Trạm trộn bê tông 60 m³/h', serial: 'TTBT60-2023-018', year: 2023, value: 3.25e9, state: 'Đang lắp đặt tại công trường Đông Trù' },
];
const project = { name: 'XL-03: Thi công cầu và đường dẫn', project: 'Cầu Đông Trù mở rộng, thành phố Hà Nội', contract: '27/2026/HĐXL-BQLDA', signed: months(-2, 8) };
const investor = { name: 'Ban Quản lý dự án đầu tư xây dựng công trình giao thông Hà Nội', address: 'Số 16 Cát Linh, phường Đống Đa, Hà Nội', head: 'Cao Văn Thắng' };
const seller = { name: 'SHANGHAI HUAXIN WAREHOUSE EQUIPMENT CO., LTD', address: 'No. 1888 Huaxu Road, Qingpu District, Shanghai, China', head: 'Mr. Zhang Wei – General Manager', bank: 'Bank of China, Shanghai Branch – SWIFT BKCHCNBJ300' };

/** Each dossier: who owns it, what it shows, its documents, and what state it ends in. */
function scenarios() {
  const c = C;
  return [
    {
      customer: c.minhAnh, title: 'Hồ sơ mở tài khoản thanh toán và Internet Banking', end: 'ARCHIVED', typeCode: 'MO_TAI_KHOAN', linkLegal: true,
      note: 'Mở tài khoản VND, đăng ký Internet Banking 2 cấp duyệt. Đã đối chiếu bản gốc tại quầy.',
      situation: 'Hồ sơ đầy đủ, đã xác nhận và chuyển lưu trữ: chỉ xem, không sửa được nữa',
      docs: [
        { type: 'DE_NGHI_DICH_VU', title: 'Giấy đề nghị mở tài khoản kiêm đăng ký Internet Banking', issued: date(YEAR, 3, 4), tags: 'bản gốc', file: pdf(T.accountOpening({ c: c.minhAnh, branch: BRANCHES.B01, date: date(YEAR, 3, 4), staff: STAFF_NAME.B01, supervisor: SUPERVISOR_NAME.B01, accountNo: c.minhAnh.account })) },
        { type: 'DKKD', legal: true, title: 'Giấy chứng nhận đăng ký doanh nghiệp (thay đổi lần 4)', number: '0101234567', issued: date(YEAR - 1, 9, 16), tags: 'bản sao chứng thực', save: 'gcn-minh-anh', ...registration({ c: c.minhAnh, changeNo: 4, changeDate: date(YEAR - 1, 9, 16) }) },
        { type: 'DIEU_LE', legal: true, title: 'Điều lệ công ty sửa đổi lần 3', issued: date(YEAR - 1, 9, 2), file: pdf(T.charter({ c: c.minhAnh, date: date(YEAR - 1, 9, 2) })) },
        { type: 'GIAY_TO_NDD', legal: true, title: 'Căn cước giám đốc Nguyễn Văn An', number: c.minhAnh.rep.id, issued: c.minhAnh.rep.idIssued, expires: c.minhAnh.rep.idExpires, tags: 'bản sao chứng thực', file: scan(T.idCopy({ person: c.minhAnh.rep, city: 'Hà Nội', certifiedOn: date(YEAR, 2, 26), certNo: '1842', ward: 'UBND phường Hoàn Kiếm' })) },
        { type: 'KHAC', title: 'Quyết định bổ nhiệm kế toán trưởng', number: '05/2025/QĐ-MA', issued: date(2025, 1, 2), file: pdf(T.accountantAppointment({ c: c.minhAnh, date: date(2025, 1, 2), number: '05/2025/QĐ-MA' })) },
      ],
    },
    {
      customer: c.minhAnh, title: 'Hồ sơ cấp hạn mức tín dụng ngắn hạn 2027', end: 'COMPLETE', typeCode: 'VAY_VON', linkLegal: true,
      note: 'Hạn mức 12 tỷ bổ sung vốn lưu động; đã được Hội đồng tín dụng chi nhánh phê duyệt.',
      situation: 'Hồ sơ vay đã đủ, chờ chuyển lưu trữ; hợp đồng tín dụng có 2 chữ ký số: bên vay ký trước, ngân hàng ký sau (chữ ký đầu báo "tệp được bổ sung sau khi ký" vì có thêm chữ ký thứ hai, đúng như thực tế)',
      docs: [
        { type: 'DE_NGHI_DICH_VU', title: 'Giấy đề nghị cấp hạn mức tín dụng', number: '41/2026/CV-MA', issued: months(-1, 3), file: pdf(T.loanRequest({ c: c.minhAnh, branch: BRANCHES.B01, number: '41/2026/CV-MA', date: months(-1, 3), amount: 12e9, amountText: 'Mười hai tỷ đồng', purpose: 'Bổ sung vốn lưu động phục vụ kinh doanh thiết bị điện', term: '12 tháng; mỗi khế ước nhận nợ tối đa 6 tháng', collateral: c.minhAnh.collateral })) },
        { type: 'BAO_CAO_TAI_CHINH', title: `Báo cáo tài chính năm ${YEAR - 1}`, issued: date(YEAR, 3, 25), tags: 'báo cáo tài chính', file: pdf(T.financialStatements({ c: c.minhAnh, year: YEAR - 1, scale: 0.92e9 })) },
        { type: 'PHUONG_AN_KD', title: `Phương án kinh doanh năm ${YEAR + 1}`, issued: months(-1, 1), file: pdf(T.businessPlan({ c: c.minhAnh, date: months(-1, 1), year: YEAR + 1, revenue: 104e9, need: 18.6e9, loan: 12e9, loanText: 'Mười hai tỷ đồng' })) },
        { type: 'BIEN_BAN', title: 'Biên bản họp Hội đồng thành viên về việc vay vốn', number: '03/2026/BB-HĐTV', issued: months(-1, 2), file: pdf(T.meetingMinutes({ c: c.minhAnh, number: '03/2026/BB-HĐTV', date: months(-1, 2), kind: 'Hội đồng thành viên', attendees: [{ name: 'Nguyễn Văn An', role: 'Chủ tịch HĐTV kiêm Giám đốc', share: '60' }, { name: 'Lê Thị Mai', role: 'Thành viên', share: '40' }], agenda: [{ title: 'Kết quả kinh doanh và nhu cầu vốn năm tới', text: `Giám đốc báo cáo doanh thu năm ${YEAR - 1} đạt 92 tỷ đồng, dự kiến năm ${YEAR + 1} đạt 104 tỷ đồng; nhu cầu vốn lưu động 18,6 tỷ đồng.` }, { title: 'Vay vốn tại ' + T.BANK.name, text: 'Thống nhất đề nghị cấp hạn mức tín dụng 12 tỷ đồng, thời hạn 12 tháng, bảo đảm bằng quyền đòi nợ và hàng tồn kho luân chuyển.' }], decisions: ['Thông qua việc vay vốn hạn mức 12.000.000.000 đồng tại ' + T.BANK.name + ' – Chi nhánh Hà Nội.', 'Giao Giám đốc Nguyễn Văn An ký hợp đồng tín dụng, hợp đồng bảo đảm và các khế ước nhận nợ.'] })) },
        { type: 'HOP_DONG', title: 'Hợp đồng tín dụng hạn mức (ký số)', number: '118/2026/HĐTD-HTB.HN', issued: days(-6), expires: months(12), tags: 'ký số, bản gốc', ...credit({ c: c.minhAnh, branch: BRANCHES.B01, number: '118/2026/HĐTD-HTB.HN', date: days(-6), amount: 12e9, amountText: 'Mười hai tỷ đồng', until: months(12), purpose: 'Bổ sung vốn lưu động kinh doanh thiết bị điện', banker: BANKER.B01, collateral: c.minhAnh.collateral }, { signatures: [['CN=NGUYEN VAN AN, O=Cong ty TNHH Thuong mai Minh Anh, C=VN', 'Bên vay ký hợp đồng', 'Hà Nội'], ['CN=LUONG DUC MANH, O=Ngan hang TMCP Hung Thinh, C=VN', 'Ngân hàng ký hợp đồng', 'Hà Nội']] }) },
      ],
    },
    {
      customer: c.hongHa, title: 'Hồ sơ bảo lãnh thực hiện hợp đồng – Gói thầu XL-03 cầu Đông Trù', end: 'IN_PROGRESS', typeCode: 'BAO_LANH',
      note: 'Bảo lãnh 10% giá trị hợp đồng thi công. Cần gia hạn bảo lãnh và cập nhật giấy ủy quyền mới của Phó TGĐ.',
      situation: 'Giấy tờ đã hết hạn và sắp hết hạn: giấy ủy quyền quá hạn, thư bảo lãnh còn 12 ngày (hiện trên Tổng quan và bộ lọc "Sắp hết hạn")',
      docs: [
        { type: 'HOP_DONG', review: ['ACCEPTED'], title: 'Hợp đồng thi công gói thầu XL-03 với Chủ đầu tư', number: project.contract, issued: project.signed, expires: months(16, 28), file: pdf(T.constructionContract({ c: c.hongHa, project, beneficiary: investor, value: 186.5e9, valueText: 'Một trăm tám mươi sáu tỷ năm trăm triệu đồng' })) },
        { type: 'BAO_LANH', title: 'Thư bảo lãnh thực hiện hợp đồng', number: '0921/2026/BL-HTB.HN', issued: project.signed, expires: days(12), tags: 'bảo lãnh, cần gia hạn', ...guaranteeDoc({ c: c.hongHa, branch: BRANCHES.B01, number: '0921/2026/BL-HTB.HN', date: project.signed, amount: 18.65e9, amountText: 'Mười tám tỷ sáu trăm năm mươi triệu đồng', until: days(12), project, beneficiary: investor }) },
        { type: 'UY_QUYEN', review: ['REJECTED', 'Giấy ủy quyền đã hết hạn. Đề nghị khách hàng cung cấp giấy ủy quyền mới cho Phó Tổng Giám đốc.'], title: 'Giấy ủy quyền cho Phó Tổng Giám đốc Trịnh Quốc Bảo', number: '15/2025/GUQ-HH', issued: date(YEAR - 1, 12, 1), expires: days(-18), tags: 'hết hạn', ...poa({ c: c.hongHa, number: '15/2025/GUQ-HH', date: date(YEAR - 1, 12, 1), to: c.hongHa.deputy, until: days(-18), scope: ['Ký đơn đề nghị phát hành, sửa đổi, gia hạn bảo lãnh và các văn bản liên quan;', 'Ký khế ước nhận nợ, giấy đề nghị giải ngân trong phạm vi hạn mức đã được cấp;', 'Nhận bản gốc thư bảo lãnh và chứng từ giao dịch tại quầy.'] }) },
        { type: 'GIAY_TO_NDD', title: 'Căn cước Tổng Giám đốc Đỗ Văn Hùng', number: c.hongHa.rep.id, issued: c.hongHa.rep.idIssued, expires: c.hongHa.rep.idExpires, file: scan(T.idCopy({ person: c.hongHa.rep, city: 'Hà Nội', certifiedOn: months(-2, 3), certNo: '3307', ward: 'UBND phường Thanh Xuân' })) },
      ],
    },
    {
      customer: c.hongHa, title: 'Hồ sơ vay trung hạn mua máy móc thiết bị thi công', end: 'IN_PROGRESS', typeCode: 'VAY_VON',
      note: 'Vay 7 tỷ, 48 tháng. Hợp đồng đã sửa 2 lần theo góp ý của khách hàng; đang chờ đăng ký thế chấp.',
      situation: 'Một hợp đồng có 3 phiên bản (dự thảo → sửa lãi suất, lịch trả nợ → bản ký): mở "So sánh phiên bản" để thấy chỗ đổi; biên bản định giá là ảnh chụp, tìm được nhờ OCR',
      docs: [
        { type: 'HOP_DONG', title: 'Hợp đồng tín dụng trung hạn mua thiết bị', number: '131/2026/HĐTD-HTB.HN', issued: days(-9), expires: months(48), tags: 'trung hạn', ...credit({ c: c.hongHa, branch: BRANCHES.B01, number: '131/2026/HĐTD-HTB.HN', date: days(-9), amount: 7e9, amountText: 'Bảy tỷ đồng', until: months(48), purpose: 'Thanh toán tiền mua máy xúc, cần trục và trạm trộn bê tông phục vụ thi công', banker: BANKER.B01, collateral: 'chính các máy móc, thiết bị hình thành từ vốn vay', kind: 'trung hạn', variant: 1 }),
          versions: [2, 3].map((variant) => pdf(T.creditContract({ c: c.hongHa, branch: BRANCHES.B01, number: '131/2026/HĐTD-HTB.HN', date: days(-9), amount: 7e9, amountText: 'Bảy tỷ đồng', until: months(48), purpose: 'Thanh toán tiền mua máy xúc, cần trục và trạm trộn bê tông phục vụ thi công', banker: BANKER.B01, collateral: 'chính các máy móc, thiết bị hình thành từ vốn vay', kind: 'trung hạn', variant }))) },
        { type: 'PHU_LUC', title: 'Phụ lục 01 – Lịch trả nợ', number: '131/2026/PL01', issued: days(-9), expires: months(48, 25), file: pdf(T.repaymentSchedule({ c: c.hongHa, number: '131/2026/PL01', contractNo: '131/2026/HĐTD-HTB.HN', date: days(-9), amount: 7e9, start: months(6, 25), quarters: 14 })) },
        { type: 'HOP_DONG', title: 'Hợp đồng thế chấp máy móc, thiết bị', number: '131/2026/HĐTC-HTB.HN', issued: days(-9), expires: months(48), tags: 'thế chấp, chờ đăng ký', file: pdf(T.mortgageContract({ c: c.hongHa, branch: BRANCHES.B01, number: '131/2026/HĐTC-HTB.HN', date: days(-9), assets: machines, until: months(48) })) },
        { type: 'BIEN_BAN', title: 'Biên bản định giá tài sản bảo đảm (ảnh chụp)', issued: days(-14), tags: 'ảnh chụp', file: photo(T.valuationReport({ c: c.hongHa, date: days(-14), assets: machines, appraiser: 'Vương Thị Minh Châu' })) },
      ],
    },
    {
      customer: c.anPhat, title: 'Hồ sơ dịch vụ thu hộ tiền bán hàng chuỗi cửa hàng', end: 'IN_PROGRESS',
      note: 'Thu hộ tiền mặt tận nơi và QR tại 9 cửa hàng. Khách gửi danh sách cửa hàng bằng ảnh chụp điện thoại.',
      situation: 'Giấy tờ là ảnh chụp bằng điện thoại: chữ được OCR, tìm theo nội dung trong ảnh; có 1 tài liệu tải nhầm đã xóa (xem trong Lịch sử/Nhật ký). Người được ủy quyền giao dịch là ông Nguyễn Văn An, giám đốc Minh Anh: Sơ đồ quan hệ hiện ông là người liên quan 2 công ty',
      docs: [
        { type: 'HOP_DONG', title: 'Hợp đồng cung cấp dịch vụ thu hộ', number: '57/2026/HĐTH-HTB.HN', issued: days(-20), expires: months(12, 1), file: pdf(T.collectionContract({ c: c.anPhat, branch: BRANCHES.B01, number: '57/2026/HĐTH-HTB.HN', date: days(-20), until: months(12, 1), points: 9, fee: { cash: '0,05% số tiền thu, tối thiểu 30.000 đồng/lần', qr: 'Miễn phí' }, staff: 'Lương Đức Mạnh' })) },
        { type: 'KHAC', title: 'Danh sách cửa hàng đăng ký thu hộ (ảnh chụp)', issued: days(-21), tags: 'ảnh chụp', file: photo(T.storeList({ c: c.anPhat, date: days(-21), stores: [['AP01', 'An Phát Kim Mã', '268 Kim Mã, Ba Đình', 'Trần Thu Trang'], ['AP02', 'An Phát Trung Hòa', '34 Trung Hòa, Cầu Giấy', 'Lê Văn Đức'], ['AP03', 'An Phát Hoàng Mai', '112 Tam Trinh, Hoàng Mai', 'Ngô Thị Hà'], ['AP04', 'An Phát Long Biên', '5 Nguyễn Văn Cừ, Long Biên', 'Phạm Quang Huy'], ['AP05', 'An Phát Tây Hồ', '86 Xuân Diệu, Tây Hồ', 'Đinh Thu Hiền'], ['AP06', 'An Phát Hà Đông', '20 Quang Trung, Hà Đông', 'Vũ Minh Tú'], ['AP07', 'An Phát Thanh Xuân', '191 Nguyễn Tuân, Thanh Xuân', 'Bùi Lan Anh'], ['AP08', 'An Phát Mỹ Đình', '18 Lê Đức Thọ, Nam Từ Liêm', 'Hà Văn Kiên'], ['AP09', 'An Phát Times City', '458 Minh Khai, Hai Bà Trưng', 'Lý Thu Phương']] })) },
        { type: 'UY_QUYEN', title: 'Giấy ủy quyền giao dịch tài khoản thu hộ', number: '02/2026/GUQ-AP', issued: days(-19), expires: months(11),
          ...poa({ c: c.anPhat, number: '02/2026/GUQ-AP', date: days(-19), to: { ...minhAnhRep, title: 'Giám đốc Công ty TNHH Thương mại Minh Anh' }, until: months(11),
            scope: ['Ký bảng kê thu hộ và đối chiếu số tiền thu hộ hằng ngày với Ngân hàng;', 'Nhận sao kê tài khoản chuyên thu của Công ty.'] }) },
        { type: 'GIAY_TO_NDD', title: 'Căn cước giám đốc Hoàng Minh Phát (ảnh chụp)', number: c.anPhat.rep.id, issued: c.anPhat.rep.idIssued, expires: c.anPhat.rep.idExpires, tags: 'ảnh chụp', file: photo(T.idCopy({ person: c.anPhat.rep, city: 'Hà Nội', certifiedOn: days(-25), certNo: '0954', ward: 'UBND phường Long Biên' })) },
        { type: 'KHAC', title: 'Ảnh chụp nhầm (bảng giá nội bộ)', deleteAfter: true, file: photo(T.transferList({ c: c.anPhat, date: days(-21), rows: [['Bảng giá', 'Nội bộ', 0]] })) },
      ],
    },
    {
      customer: c.thanhDo, title: 'Hồ sơ thay đổi người đại diện theo pháp luật', end: 'IN_PROGRESS', typeCode: 'THAY_DOI_THONG_TIN',
      note: 'Bà Ngô Thị Thu Trang thay ông Vũ Đức Thành làm Tổng Giám đốc. Cần cập nhật mẫu chữ ký và hợp đồng.',
      situation: 'Kiểm tra chữ ký số: 1 tệp hợp lệ, 1 tệp bị bổ sung sau khi ký, 1 tệp bị sửa nội dung sau khi ký (chữ ký không còn khớp); đối chiếu chéo phát hiện giấy ủy quyền cũ do Tổng Giám đốc tiền nhiệm ký',
      docs: [
        { type: 'BIEN_BAN', title: 'Biên bản họp Hội đồng quản trị về thay đổi Tổng Giám đốc', number: '08/2026/BB-HĐQT', issued: months(-1, 10), file: pdf(T.meetingMinutes({ c: c.thanhDo, number: '08/2026/BB-HĐQT', date: months(-1, 10), kind: 'Hội đồng quản trị', attendees: [{ name: 'Vũ Đức Thành', role: 'Chủ tịch HĐQT', share: '40' }, { name: 'Ngô Thị Thu Trang', role: 'Thành viên HĐQT', share: '20' }, { name: 'Đào Quang Vinh', role: 'Thành viên HĐQT', share: '20' }, { name: 'Mai Thị Lụa', role: 'Thành viên HĐQT độc lập', share: '20' }], agenda: [{ title: 'Đơn xin thôi giữ chức Tổng Giám đốc', text: 'Ông Vũ Đức Thành đề nghị thôi kiêm nhiệm chức vụ Tổng Giám đốc để tập trung vào vai trò Chủ tịch Hội đồng quản trị.' }, { title: 'Bổ nhiệm Tổng Giám đốc mới', text: 'Hội đồng quản trị xem xét hồ sơ bà Ngô Thị Thu Trang, Phó Tổng Giám đốc phụ trách sản xuất, 18 năm kinh nghiệm trong ngành dược.' }], decisions: ['Miễn nhiệm chức vụ Tổng Giám đốc đối với ông Vũ Đức Thành.', 'Bổ nhiệm bà Ngô Thị Thu Trang giữ chức Tổng Giám đốc, là người đại diện theo pháp luật của Công ty.', 'Giao Tổng Giám đốc thông báo thay đổi đến các ngân hàng, đối tác và cơ quan đăng ký kinh doanh.'] }), { signatures: [['CN=VU DUC THANH, O=Cong ty Co phan Duoc pham Thanh Do, C=VN', 'Chủ tọa ký biên bản', 'Hà Nội']] }) },
        { type: 'DKKD', title: 'Giấy chứng nhận đăng ký doanh nghiệp (thay đổi lần 9)', number: '0105566778', issued: days(-24), ...registration({ c: { ...c.thanhDo, members: [{ name: 'Vũ Đức Thành', home: 'Phường Đống Đa, Hà Nội', amount: 48e9, share: 40, id: '001058002211' }, { name: 'Công ty TNHH Đầu tư Đào Gia', home: 'Phường Ba Đình, Hà Nội', amount: 36e9, share: 30, id: 'MSDN 0104455667' }, { name: 'Ngô Thị Thu Trang', home: 'Phường Tây Hồ, Hà Nội', amount: 12e9, share: 10, id: '001179017755' }] }, changeNo: 9, changeDate: days(-24), changes: ['Thay đổi người đại diện theo pháp luật: từ ông Vũ Đức Thành sang bà Ngô Thị Thu Trang, chức danh Tổng Giám đốc.'] }, { signatures: [['CN=NGO THI THU TRANG, O=Cong ty Co phan Duoc pham Thanh Do, C=VN', 'Doanh nghiệp ký xác nhận bản sao', 'Hà Nội']], tamper: 'append' }) },
        { type: 'HOP_DONG', title: 'Phụ lục sửa đổi hợp đồng tín dụng – thay người ký (bản gửi qua email)', number: '76/2025/HĐTD-HTB.HN/PL03', issued: days(-5), expires: months(7), tags: 'cần đối chiếu bản gốc', ...credit({ c: { ...c.thanhDo, rep: { ...c.thanhDo.rep } }, branch: BRANCHES.B01, number: '76/2025/HĐTD-HTB.HN/PL03', date: days(-5), amount: 35e9, amountText: 'Ba mươi lăm tỷ đồng', until: months(7), purpose: 'Bổ sung vốn lưu động sản xuất thuốc và mua nguyên liệu dược', banker: BANKER.B01, collateral: 'quyền sử dụng đất và nhà xưởng GMP tại Khu công nghiệp Quang Minh' }, { signatures: [['CN=NGO THI THU TRANG, O=Cong ty Co phan Duoc pham Thanh Do, C=VN', 'Ký phụ lục hợp đồng', 'Hà Nội']], tamper: 'modify' }) },
        { type: 'UY_QUYEN', title: 'Giấy ủy quyền cho Kế toán trưởng giao dịch tài khoản (bản cũ)', number: '03/2025/GUQ-TĐ', issued: date(YEAR - 1, 3, 1), expires: months(5),
          ...poa({ c: { ...c.thanhDo, rep: c.thanhDo.oldRep }, number: '03/2025/GUQ-TĐ', date: date(YEAR - 1, 3, 1), to: { ...c.thanhDo.accountant, title: 'Kế toán trưởng' }, until: months(5),
            scope: ['Ký séc, ủy nhiệm chi và các chứng từ thanh toán trên tài khoản của Công ty;', 'Nhận sổ phụ, sao kê tài khoản và chứng từ giao dịch tại quầy.'] }) },
        { type: 'GIAY_TO_NDD', title: 'Căn cước Tổng Giám đốc mới Ngô Thị Thu Trang', number: c.thanhDo.rep.id, issued: c.thanhDo.rep.idIssued, expires: c.thanhDo.rep.idExpires, file: scan(T.idCopy({ person: c.thanhDo.rep, city: 'Hà Nội', certifiedOn: days(-23), certNo: '2271', ward: 'UBND phường Tây Hồ' })) },
      ],
    },
    {
      customer: c.goViet, title: 'Hồ sơ dịch vụ chi lương qua tài khoản', end: 'IN_PROGRESS',
      note: 'Khách hàng mới, 186 công nhân. Hồ sơ vừa lập, chưa có tài liệu: dùng để thử tải lên.',
      situation: 'Hồ sơ trống để tự thử tải lên: dùng các tệp mẫu trong thư mục demo-files (tự điền, cảnh báo lệch MST, trùng tệp, hết hạn)',
      docs: [],
    },
    {
      customer: c.phuongNam, title: 'Hồ sơ pháp lý doanh nghiệp', end: 'COMPLETE',
      note: 'Bộ hồ sơ pháp lý dùng chung cho các sản phẩm. Đã đối chiếu bản gốc.',
      situation: 'Hồ sơ pháp lý đủ, đã xác nhận (chi nhánh TP. HCM; người chi nhánh Hà Nội không thấy được)',
      docs: [
        { type: 'DKKD', title: 'Giấy chứng nhận đăng ký doanh nghiệp (thay đổi lần 3)', number: '0312345678', issued: date(YEAR - 1, 6, 12), tags: 'bản sao chứng thực', ...registration({ c: c.phuongNam, changeNo: 3, changeDate: date(YEAR - 1, 6, 12) }) },
        { type: 'DIEU_LE', title: 'Điều lệ công ty sửa đổi lần 2', issued: date(YEAR - 1, 6, 1), file: pdf(T.charter({ c: c.phuongNam, date: date(YEAR - 1, 6, 1) })) },
        { type: 'GIAY_TO_NDD', title: 'Căn cước giám đốc Võ Minh Tuấn', number: c.phuongNam.rep.id, issued: c.phuongNam.rep.idIssued, expires: c.phuongNam.rep.idExpires, file: scan(T.idCopy({ person: c.phuongNam.rep, city: 'TP. Hồ Chí Minh', certifiedOn: months(-3, 6), certNo: '5120', ward: 'UBND phường Bến Thành' })) },
        { type: 'UY_QUYEN', title: 'Giấy ủy quyền cho Kế toán trưởng giao dịch tài khoản', number: '02/2026/GUQ-PN', issued: date(YEAR, 1, 5), expires: date(YEAR + 1, 12, 31), ...poa({ c: c.phuongNam, number: '02/2026/GUQ-PN', date: date(YEAR, 1, 5), to: c.phuongNam.accountant, until: date(YEAR + 1, 12, 31), scope: ['Ký séc, ủy nhiệm chi, giấy rút tiền từ tài khoản thanh toán của Công ty;', 'Nhận sổ phụ, sao kê tài khoản và chứng từ giao dịch;', 'Đăng ký, thay đổi thông tin dịch vụ ngân hàng điện tử.'] }) },
      ],
    },
    {
      customer: c.phuongNam, title: 'Hồ sơ tài trợ nhập khẩu – L/C trả chậm 90 ngày', end: 'IN_PROGRESS',
      note: 'L/C nhập khẩu hệ thống kệ kho tự động. Hạn mức tài trợ thương mại sắp hết hạn, cần tái cấp.',
      situation: 'Hồ sơ tài trợ thương mại song ngữ Việt–Anh, nhiều thẻ để lọc; hợp đồng hạn mức sắp hết hạn trong 25 ngày',
      docs: [
        { type: 'KHAC', title: 'Hợp đồng ngoại thương nhập khẩu kệ kho tự động', number: 'HX-PN-2026-118', issued: days(-35), tags: 'nhập khẩu, L/C', file: pdf(T.salesContract({ c: c.phuongNam, number: 'HX-PN-2026-118', date: days(-35), seller, currency: 'USD', incoterm: 'CIF Cát Lái', total: '486,400.00', goods: [{ name: 'Hệ thống kệ chứa hàng tự động ASRS, cao 18 m', qty: '1 bộ', price: '412,000.00', amount: '412,000.00' }, { name: 'Xe con thoi (shuttle) 1.500 kg', qty: '6 chiếc', price: '9,800.00', amount: '58,800.00' }, { name: 'Phần mềm quản lý kho WMS và lắp đặt', qty: '1 gói', price: '15,600.00', amount: '15,600.00' }], shipment: 'Giao hàng chậm nhất 75 ngày kể từ ngày phát hành L/C; cảng xếp Shanghai, cảng dỡ Cát Lái; không cho giao hàng từng phần.', payment: `100% giá trị bằng thư tín dụng không hủy ngang trả chậm 90 ngày kể từ ngày vận đơn, do ${T.BANK.name} phát hành, thông báo qua Bank of China, Shanghai Branch.` })) },
        { type: 'DE_NGHI_DICH_VU', title: 'Đơn đề nghị phát hành L/C', number: '17/2026/LC-PN', issued: days(-30), tags: 'L/C', file: pdf(T.lcApplication({ c: c.phuongNam, branch: BRANCHES.B02, number: '17/2026/LC-PN', date: days(-30), amount: '486,400.00', seller, contractNo: 'HX-PN-2026-118', expiry: days(75), latestShipment: days(45) })) },
        { type: 'HOP_DONG', title: 'Hợp đồng cấp hạn mức tài trợ thương mại', number: '62/2025/HĐTTTM-HTB.HCM', issued: date(YEAR - 1, TODAY.getMonth() + 1, 10), expires: days(25), tags: 'tài trợ thương mại, cần tái cấp', ...credit({ c: c.phuongNam, branch: BRANCHES.B02, number: '62/2025/HĐTTTM-HTB.HCM', date: date(YEAR - 1, TODAY.getMonth() + 1, 10), amount: 15e9, amountText: 'Mười lăm tỷ đồng', until: days(25), purpose: 'Phát hành thư tín dụng, chiết khấu bộ chứng từ và cho vay thanh toán L/C nhập khẩu thiết bị kho vận', banker: BANKER.B02, collateral: 'tiền ký quỹ 20% và quyền đòi nợ từ hợp đồng dịch vụ kho bãi' }) },
      ],
    },
    {
      customer: c.mekong, title: 'Hồ sơ vay vốn lưu động mùa vụ', end: 'IN_PROGRESS',
      note: 'Hạn mức 60 tỷ mua cá nguyên liệu. Khách gửi bảng kê chứng từ qua email: tệp bị nhiễm virus, đã yêu cầu gửi lại.',
      situation: 'Một tệp bị máy quét phát hiện nhiễm virus (mẫu thử EICAR): không mở được, không vào ZIP, không xác nhận đủ hồ sơ được',
      docs: [
        { type: 'BAO_CAO_TAI_CHINH', title: `Báo cáo tài chính hợp nhất năm ${YEAR - 1}`, issued: date(YEAR, 3, 28), tags: 'báo cáo tài chính', file: pdf(T.financialStatements({ c: c.mekong, year: YEAR - 1, scale: 11.6e9 })) },
        { type: 'PHUONG_AN_KD', title: `Phương án sản xuất kinh doanh mùa vụ ${YEAR + 1}`, issued: days(-15), file: pdf(T.businessPlan({ c: c.mekong, date: days(-15), year: YEAR + 1, revenue: 520e9, need: 96e9, loan: 60e9, loanText: 'Sáu mươi tỷ đồng' })) },
        { type: 'HOP_DONG', title: 'Hợp đồng nguyên tắc mua cá tra nguyên liệu', number: '04/2026/HĐNT-MX', issued: days(-40), expires: months(9, 30), file: pdf(T.purchaseContract({ c: c.mekong, number: '04/2026/HĐNT-MX', date: days(-40), supplier: { name: 'Hợp tác xã Thủy sản Thới Lai', address: 'Xã Thới Lai, Cần Thơ', head: 'Ông Nguyễn Văn Tư – Giám đốc' }, tons: 9200, price: 28500, until: months(9, 30) })) },
        { type: 'KHAC', title: 'Bảng kê chứng từ thanh toán (gửi qua email)', infected: true, tags: 'gửi lại' },
      ],
    },
    {
      customer: c.mekong, title: 'Hồ sơ mở tài khoản ngoại tệ và dịch vụ ngân hàng điện tử', end: 'ARCHIVED', typeCode: 'MO_TAI_KHOAN',
      note: 'Tài khoản USD nhận tiền xuất khẩu.',
      situation: 'Hồ sơ cũ đã lưu trữ ở chi nhánh TP. HCM',
      docs: [
        { type: 'DE_NGHI_DICH_VU', title: 'Giấy đề nghị mở tài khoản USD kiêm Internet Banking', issued: date(YEAR - 1, 4, 8), file: pdf(T.accountOpening({ c: c.mekong, branch: BRANCHES.B02, date: date(YEAR - 1, 4, 8), staff: STAFF_NAME.B02, supervisor: SUPERVISOR_NAME.B02, accountNo: c.mekong.account })) },
        { type: 'DKKD', title: 'Giấy chứng nhận đăng ký doanh nghiệp (thay đổi lần 7)', number: '1801234567', issued: date(YEAR - 2, 8, 19), ...registration({ c: { ...c.mekong, members: [{ name: 'Huỳnh Văn Lợi', home: 'Phường Ninh Kiều, Cần Thơ', amount: 45e9, share: 30, id: '092072006677' }, { name: 'Công ty TNHH Đầu tư Cửu Long', home: 'Phường Cái Khế, Cần Thơ', amount: 60e9, share: 40, id: 'MSDN 1800998877' }, { name: 'Trần Thị Mỹ Linh', home: 'Phường Bình Thủy, Cần Thơ', amount: 15e9, share: 10, id: '092180031122' }] }, changeNo: 7, changeDate: date(YEAR - 2, 8, 19) }) },
        { type: 'GIAY_TO_NDD', title: 'Căn cước Tổng Giám đốc Huỳnh Văn Lợi', number: c.mekong.rep.id, issued: c.mekong.rep.idIssued, expires: c.mekong.rep.idExpires, file: scan(T.idCopy({ person: c.mekong.rep, city: 'Cần Thơ', certifiedOn: date(YEAR - 1, 4, 2), certNo: '0711', ward: 'UBND phường Ninh Kiều' })) },
      ],
    },
    {
      customer: c.saiGonXanh, title: 'Hồ sơ phát hành thẻ tín dụng doanh nghiệp', end: 'COMPLETE',
      note: '3 thẻ cho ban giám đốc, bảo đảm bằng tiền gửi 500 triệu.',
      situation: 'Hồ sơ nhỏ đã đủ; giấy ủy quyền hết hạn trong khoảng 40 ngày (hiện ở biểu đồ "sắp hết hạn theo tháng")',
      docs: [
        { type: 'HOP_DONG', title: 'Hợp đồng phát hành thẻ tín dụng doanh nghiệp', number: '233/2026/HĐT-HTB.HCM', issued: days(-50), expires: months(36), file: pdf(T.cardContract({ c: c.saiGonXanh, branch: BRANCHES.B02, number: '233/2026/HĐT-HTB.HCM', date: days(-50), until: months(36), cards: [{ name: 'Đặng Thị Thanh Thảo', role: 'Giám đốc', limit: 200e6 }, { name: 'Phan Quốc Huy', role: 'Kế toán trưởng', limit: 100e6 }, { name: 'Nguyễn Hữu Phước', role: 'Trưởng phòng sự kiện', limit: 150e6 }] })) },
        { type: 'GIAY_TO_NDD', title: 'Căn cước giám đốc Đặng Thị Thanh Thảo', number: c.saiGonXanh.rep.id, issued: c.saiGonXanh.rep.idIssued, expires: c.saiGonXanh.rep.idExpires, file: scan(T.idCopy({ person: c.saiGonXanh.rep, city: 'TP. Hồ Chí Minh', certifiedOn: days(-55), certNo: '6644', ward: 'UBND phường Bàn Cờ' })) },
        { type: 'UY_QUYEN', title: 'Giấy ủy quyền nhận thẻ và mã PIN', number: '05/2026/GUQ-SGX', issued: days(-52), expires: days(40), ...poa({ c: c.saiGonXanh, number: '05/2026/GUQ-SGX', date: days(-52), to: c.saiGonXanh.accountant, until: days(40), scope: ['Nhận thẻ tín dụng và phong bì mã PIN của các chủ thẻ phụ;', 'Ký biên bản bàn giao thẻ;', 'Đề nghị khóa, mở khóa thẻ khi cần.'] }) },
      ],
    },
  ];
}

// ---------------------------------------------------------------- Running it

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

function infectedPdf() {
  // The EICAR test string as the whole of one stream, so the scanner sees it unbroken: harmless, flagged by every scanner.
  const body = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n3 0 obj << /Length ${EICAR.length} >>\nstream\n${EICAR}\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF`;
  return Buffer.from(body, 'latin1');
}

async function waitScanned(call, id) {
  for (let i = 0; i < 90; i++) {
    const doc = await call('GET', `/api/v1/documents/${id}`);
    const v = doc.versions[0];
    if (v.scanStatus === 'INFECTED') return v.scanStatus; // never read for text
    if (v.scanStatus !== 'PENDING' && (v.ocrStatus ?? 'DONE') !== 'PENDING') return v.scanStatus;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Document ${id} is still waiting for the scanner or OCR.`);
}

async function fileOf(spec) {
  let bytes = await render(spec.html, spec.kind);
  for (const [signer, reason, location] of spec.signatures ?? []) bytes = sign(bytes, signer, reason, location);
  if (spec.tamper === 'append') bytes = Buffer.concat([bytes, Buffer.from('\n% ghi chu\n')]);
  if (spec.tamper === 'modify') {
    // Someone edited the file after it was signed: change one byte inside the signed range.
    const at = bytes.indexOf(Buffer.from('/Producer'));
    bytes = Buffer.from(bytes);
    bytes[at > 0 ? at + 3 : 12] ^= 0x01;
  }
  return bytes;
}

const fileName = (title, kind) => `${title.normalize('NFC').replace(/[\\/:*?"<>|]/g, '-')}.${kind === 'pdf' ? 'pdf' : 'jpg'}`;
const blob = (bytes, kind) => new Blob([bytes], { type: kind === 'pdf' ? 'application/pdf' : 'image/jpeg' });

async function main() {
  browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined) });
  if (PREVIEW) return preview();
  const users = {};
  for (const u of ['demo.staff', 'demo.supervisor', 'demo.staff2', 'demo.supervisor2']) users[u] = await signIn(u);
  const saved = {};
  const report = [];

  const customers = {};
  for (const [key, c] of Object.entries(C)) {
    const call = users[STAFF[c.branch]];
    const existing = (await call('GET', `/api/v1/customers?q=${c.taxCode}`)).items.find((x) => x.taxCode === c.taxCode);
    const body = { name: c.name, taxCode: c.taxCode, address: c.address, contactName: c.contactName, contactPhone: c.rep.phone ?? c.phone, contactEmail: c.email,
      note: `${c.business}. ${c.staff ? `${c.staff} lao động. ` : ''}Tài khoản thanh toán ${c.account}.` };
    customers[key] = existing ? await call('PUT', `/api/v1/customers/${existing.id}`, body) : await call('POST', '/api/v1/customers', body);
  }
  console.log(`✓ ${Object.keys(customers).length} khách hàng`);

  const created = [];
  for (const s of scenarios()) {
    const branch = s.customer.branch;
    const staff = users[STAFF[branch]], supervisor = users[SUPERVISOR[branch]];
    const key = Object.keys(C).find((k) => C[k] === s.customer);
    const dossier = await staff('POST', '/api/v1/dossiers', { customerId: customers[key].id, title: s.title, note: s.note, typeCode: s.typeCode ?? '' });
    // The customer's shared legal papers (registration, charter, representative's ID) live in its legal dossier.
    const legal = s.docs.some((d) => d.legal) || s.linkLegal ? await staff('GET', `/api/v1/customers/${customers[key].id}/legal`) : null;
    const ids = [];
    for (const d of s.docs) {
      const kind = d.file?.kind ?? 'pdf';
      const bytes = d.infected ? infectedPdf() : await fileOf(d.file);
      if (d.save) saved[d.save] = bytes;
      const form = new FormData();
      form.append('file', blob(bytes, kind), fileName(d.title, kind));
      form.append('typeCode', d.type);
      form.append('title', d.title);
      if (d.number) form.append('documentNumber', d.number);
      if (d.issued) form.append('issuedOn', T.iso(d.issued));
      if (d.expires) form.append('expiresOn', T.iso(d.expires));
      if (d.tags) form.append('tags', d.tags);
      if (d.details) form.append('details', JSON.stringify(d.details));
      const created = (await staff('POST', `/api/v1/dossiers/${d.legal ? legal.id : dossier.id}/documents`, form)).document;
      for (const v of d.versions ?? []) {
        await waitScanned(staff, created.id);
        const next = new FormData();
        next.append('file', blob(await fileOf(v), 'pdf'), fileName(d.title, 'pdf'));
        await staff('POST', `/api/v1/documents/${created.id}/versions`, next);
      }
      ids.push({ id: created.id, d });
    }
    for (const { id, d } of ids) {
      const status = await waitScanned(staff, id);
      if (d.deleteAfter) await staff('DELETE', `/api/v1/documents/${id}`);
      else if (!d.infected && status !== 'CLEAN' && status !== 'SKIPPED') throw new Error(`${d.title}: scan ${status}`);
      if (d.infected && status !== 'INFECTED') console.warn(`! ${d.title}: máy quét trả ${status} (cần ClamAV đang chạy để thấy INFECTED)`);
    }
    if (s.linkLegal) {
      const legalDocs = (await staff('GET', `/api/v1/documents?dossierId=${legal.id}&size=50`)).items;
      for (const doc of legalDocs) await staff('POST', `/api/v1/dossiers/${dossier.id}/links`, { documentId: doc.id });
    }
    for (const { id, d } of ids) if (d.review) await supervisor('POST', `/api/v1/documents/${id}/review`, { status: d.review[0], note: d.review[1] ?? '' });
    // Opening a few files, as people do, fills "recently opened" and the monthly views chart.
    for (const { id, d } of ids.slice(0, 3)) if (!d.infected && !d.deleteAfter) await staff('GET', `/api/v1/documents/${id}/versions/1/content`);
    if (s.end !== 'IN_PROGRESS') await supervisor('POST', `/api/v1/dossiers/${dossier.id}/status`, { status: 'COMPLETE' });
    if (s.end === 'ARCHIVED') await supervisor('POST', `/api/v1/dossiers/${dossier.id}/status`, { status: 'ARCHIVED' });
    created.push({ s, dossier, ids });
    report.push({ code: dossier.code, branch, customer: s.customer.name, title: s.title, status: s.end, documents: ids.filter((x) => !x.d.deleteAfter).length, situation: s.situation });
    console.log(`✓ ${dossier.code} ${s.title} (${ids.length} tài liệu, ${s.end})`);
  }

  await users['demo.supervisor']('POST', '/api/v1/saved-searches', { name: 'Giấy tờ sắp hết hạn', query: new URLSearchParams({ expiry: 'EXPIRING' }).toString() });
  await users['demo.staff']('POST', '/api/v1/saved-searches', { name: 'Hợp đồng tín dụng', query: new URLSearchParams({ q: 'hợp đồng tín dụng', typeCode: 'HOP_DONG' }).toString() });

  await highlights(users, created);
  await writeTryFiles(saved);
  writeFileSync(join(ROOT, 'var', 'demo-dossiers.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(`✓ Tệp mẫu để tự thử tải lên: ${TRY_DIR}`);
}

/** Paper folders in the store room, a loan, a request to see another branch's dossier and a legal hold. */
async function highlights(users, created) {
  const byTitle = (start) => created.find((x) => x.s.title.startsWith(start)).dossier;
  const locations = { B01: [], B02: [] };
  const shelves = {
    B01: [['T2-A-01', 'Kho tầng 2 – Tủ A – Ngăn 1', 40], ['T2-A-02', 'Kho tầng 2 – Tủ A – Ngăn 2', 40], ['T2-B-01', 'Kho tầng 2 – Tủ B – Ngăn 1 (hồ sơ tín dụng)', 30]],
    B02: [['K1-01', 'Kho tầng 1 – Kệ 01', 50], ['K1-02', 'Kho tầng 1 – Kệ 02 (hồ sơ lưu trữ)', 50]],
  };
  for (const [branch, list] of Object.entries(shelves))
    for (const [code, name, capacity] of list)
      locations[branch].push(await users[SUPERVISOR[branch]]('POST', '/api/v1/storage-locations', { code, name, capacity }));
  for (const { s, dossier } of created) {
    if (s.end === 'IN_PROGRESS') continue;
    const branch = s.customer.branch;
    const shelf = s.end === 'ARCHIVED' ? locations[branch].at(-1) : locations[branch][0];
    await users[STAFF[branch]]('PUT', `/api/v1/dossiers/${dossier.id}/location`, { locationId: shelf.id });
  }
  const credit = byTitle('Hồ sơ cấp hạn mức tín dụng ngắn hạn');
  await users['demo.staff']('POST', `/api/v1/dossiers/${credit.id}/loans`, {
    borrowerName: 'Đinh Thị Hồng Nhung', borrowerUnit: 'Phòng Kiểm toán nội bộ – Hội sở', purpose: 'Kiểm toán định kỳ hồ sơ tín dụng quý IV', dueOn: T.iso(days(5)),
  });
  console.log('✓ Vị trí kho và hồ sơ giấy');

  const guarantee = byTitle('Hồ sơ bảo lãnh thực hiện hợp đồng');
  await users['demo.staff2']('POST', '/api/v1/access-requests', {
    dossierCode: guarantee.code, hours: 8,
    reason: 'Khách hàng Hồng Hà đề nghị phát hành bảo lãnh dự thầu tại chi nhánh TP. HCM, cần xem hồ sơ bảo lãnh đang có để đối chiếu.',
  });
  const usd = byTitle('Hồ sơ mở tài khoản ngoại tệ');
  await users['demo.supervisor2']('PUT', `/api/v1/dossiers/${usd.id}/legal-hold`, {
    hold: true, reason: 'Công văn 112/CSKT của Cơ quan Cảnh sát điều tra đề nghị cung cấp hồ sơ, giữ nguyên hiện trạng đến khi có thông báo.',
  });
  console.log('✓ Yêu cầu xem liên chi nhánh, hồ sơ phong tỏa');

  const creditFile = created.find((x) => x.s.title.startsWith('Hồ sơ cấp hạn mức tín dụng ngắn hạn'));
  const contract = creditFile.ids.find(({ d }) => d.type === 'HOP_DONG' && /tín dụng/i.test(d.title));
  if (contract) {
    const note = await users['demo.supervisor']('POST', `/api/v1/documents/${contract.id}/annotations`, {
      versionNo: 1, page: 1, x: 0.12, y: 0.62, w: 0.76, h: 0.07, color: 'amber',
      body: 'Đối chiếu lại số tiền và thời hạn ở Điều 1 với Nghị quyết HĐTV số 03/2026 trước khi lưu trữ.',
    });
    const done = await users['demo.staff']('POST', `/api/v1/documents/${contract.id}/annotations`, {
      versionNo: 1, page: 1, x: 0.1, y: 0.2, w: 0.8, h: 0.05, color: 'sky', body: 'Số hợp đồng đã khớp với giấy đề nghị cấp tín dụng.',
    });
    await users['demo.supervisor']('POST', `/api/v1/annotations/${done.id}/resolve`, { resolved: true });
    void note;
    console.log('✓ Ghi chú trên trang hợp đồng tín dụng');
  }
}

/** Renders every document into a folder without touching the API, to look them over. */
async function preview() {
  mkdirSync(PREVIEW, { recursive: true });
  let n = 0;
  for (const s of scenarios()) for (const d of s.docs) if (d.file) {
    writeFileSync(join(PREVIEW, `${String(++n).padStart(2, '0')} ${fileName(d.title, d.file.kind)}`), await fileOf(d.file));
  }
  await browser.close();
  console.log(`✓ ${n} tệp trong ${PREVIEW}`);
}

/** Files to upload by hand into the empty dossier, each triggering one of the upload checks. */
async function writeTryFiles(saved) {
  mkdirSync(TRY_DIR, { recursive: true });
  const go = C.goViet, b = BRANCHES.B01;
  const files = {
    '1 - Hop dong chi luong (tu dien so hieu, ngay ky, ngay het han).pdf': await render(T.collectionContract({ c: go, branch: b, number: '88/2026/HĐCL-HTB.HN', date: days(-1), until: months(12), points: 1, fee: { cash: 'Không áp dụng', qr: 'Miễn phí chi lương; 2.200 đồng/giao dịch chuyển đến ngân hàng khác' }, staff: 'Lương Đức Mạnh' }).replace('Hợp đồng cung cấp dịch vụ thu hộ', 'Hợp đồng cung cấp dịch vụ chi lương qua tài khoản'), 'pdf'),
    '2 - Giay xac nhan cua cong ty khac (lech ma so thue).pdf': await render(T.confirmation({ issuer: 'Công ty TNHH Gỗ Mỹ Nghệ Đông Anh', taxCode: '0106677889', date: days(-3), about: 'Công ty TNHH Nội thất Gỗ Việt đã thanh toán đầy đủ tiền thuê nhà xưởng đến hết tháng 11.' }), 'pdf'),
    '3 - Giay uy quyen da het han.pdf': await render(T.powerOfAttorney({ c: go, number: '03/2025/GUQ-GV', date: date(YEAR - 1, 1, 10), to: { ...go.accountant, title: 'Kế toán trưởng' }, until: date(YEAR - 1, 12, 31), scope: ['Ký bảng lương và lệnh chi lương gửi Ngân hàng;', 'Nhận sổ phụ và sao kê tài khoản.'] }), 'pdf'),
    '4 - Anh chup can cuoc giam doc (OCR).jpg': await render(T.idCopy({ person: go.rep, city: 'Hà Nội', certifiedOn: days(-2), certNo: '7719', ward: 'UBND xã Đan Phượng' }), 'photo'),
    '5 - Hop dong da ky so.pdf': sign(await render(T.cardContract({ c: go, branch: b, number: '301/2026/HĐT-HTB.HN', date: days(-1), until: months(36), cards: [{ name: 'Bùi Văn Tâm', role: 'Giám đốc', limit: 150e6 }] }), 'pdf'), 'CN=BUI VAN TAM, O=Cong ty TNHH Noi that Go Viet, C=VN', 'Ký hợp đồng thẻ', 'Hà Nội'),
  };
  if (saved['gcn-minh-anh']) files['6 - GCN DKDN Minh Anh (trung voi tep da luu).pdf'] = saved['gcn-minh-anh'];
  files['7 - Hop dong chi luong scan lai (sau khi tai tep 1).pdf'] = await render(T.collectionContract({ c: go, branch: b, number: '88/2026/HĐCL-HTB.HN', date: days(-1), until: months(12), points: 1, fee: { cash: 'Không áp dụng', qr: 'Miễn phí chi lương; 2.000 đồng/giao dịch chuyển đến ngân hàng khác' }, staff: 'Lương Đức Mạnh' }).replace('Hợp đồng cung cấp dịch vụ thu hộ', 'Hợp đồng cung cấp dịch vụ chi lương qua tài khoản'), 'pdf');
  // One scanner run over a pile of papers: a blank sheet in the middle, one paper photographed upside down on the desk.
  const image = async (html, kind) => `data:image/jpeg;base64,${(await render(html, kind)).toString('base64')}`;
  const sheets = [
    { src: await image(T.powerOfAttorney({ c: go, number: '07/2026/GUQ-GV', date: days(-4), to: { ...go.accountant, title: 'Kế toán trưởng' }, until: months(12), scope: ['Ký bảng lương và lệnh chi lương gửi Ngân hàng;', 'Nhận sổ phụ và sao kê tài khoản chi lương.'] }), 'scan') },
    { blank: true },
    { src: await image(T.idCopy({ person: go.accountant, city: 'Hà Nội', certifiedOn: days(-4), certNo: '7731', ward: 'UBND xã Đan Phượng' }), 'photo'), turn: 180 },
    { src: await image(T.transferList({ c: go, date: days(-2), rows: [['BL-12/2026', 'Bảng lương tháng 12 – 186 công nhân', 1.486e9], ['BL-12/2026-PC', 'Phụ cấp ca đêm tháng 12', 92.4e6]] }), 'scan') },
  ];
  files['8 - Xap giay to scan chung mot tep (tach tu dong).pdf'] = await render(`<html><head><style>@page { size: A4; margin: 0 } body { margin: 0 }
    .p { width: 210mm; height: 296mm; page-break-after: always; display: flex; align-items: center; justify-content: center; overflow: hidden; background: radial-gradient(circle at 30% 20%, #9b968c, #6f6a61) }
    .p img { max-width: 100%; max-height: 100% }</style></head><body>${sheets.map((p) => p.blank ? '<div class="p" style="background: #fdfdfb"></div>'
      : `<div class="p"><img src="${p.src}" style="${p.turn ? `transform: rotate(${p.turn}deg)` : ''}"></div>`).join('')}</body></html>`, 'pdf');
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(TRY_DIR, name), bytes);
  writeFileSync(join(TRY_DIR, 'DOC-TRUOC.txt'), [
    'Tệp mẫu để tự thử tải lên trong bản demo (dữ liệu giả, không phải giấy tờ thật).',
    'Đăng nhập demo.staff, mở hồ sơ "Hồ sơ dịch vụ chi lương qua tài khoản" của Công ty TNHH Nội thất Gỗ Việt, bấm "Tải lên tài liệu":',
    '1 - hệ thống tự điền số hiệu, ngày ký, ngày hết hạn, loại tài liệu.',
    '2 - cảnh báo mã số thuế trên giấy tờ khác mã số thuế của khách hàng.',
    '3 - cảnh báo giấy tờ đã hết hạn.',
    '4 - ảnh chụp: chữ được đọc bằng OCR rồi tự điền.',
    '5 - PDF có chữ ký số: sau khi tải lên, mở tài liệu để xem dải "Chữ ký hợp lệ".',
    '6 - tệp đã có trong hồ sơ khác của chi nhánh: cảnh báo trùng tệp.',
    '7 - sau khi đã tải tệp 1: bản scan lại gần giống, hệ thống đề nghị "Thêm làm phiên bản 2" thay vì lưu thêm một bản.',
    '8 - cả xấp giấy tờ scan chung một tệp (có 1 trang trắng, 1 ảnh chụp lộn ngược trên bàn): bấm "Scan cả xấp giấy tờ" để máy tự bỏ trang trắng, xoay, cắt mép bàn và tách thành 3 tài liệu.',
    '',
  ].join('\r\n'), 'utf8');
}

if (!existsSync(join(ROOT, 'var'))) mkdirSync(join(ROOT, 'var'));
await main();
