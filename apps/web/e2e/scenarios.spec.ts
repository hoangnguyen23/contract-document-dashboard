import { deflateSync } from 'node:zlib';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Situations a real user runs into: wrong password, links opened while signed out, broken or huge files, the network
// dropping during an upload, the server failing, pages outside one's role or branch, phone capture, the QR cover,
// the integrity check, theme and shortcuts. Needs the demo (profile "demo") and CG_DEMO_PASSWORD.
const PASSWORD = process.env.CG_DEMO_PASSWORD ?? '';
const RUN = Date.now().toString().slice(-6);

test.skip(!PASSWORD, 'Set CG_DEMO_PASSWORD to the demo password.');
test.describe.configure({ mode: 'serial' });

async function login(page: Page, username: string, expectUrl: RegExp = /dashboard/, stay = false) {
  if (!stay) await page.goto('/login');
  else await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page).toHaveURL(expectUrl);
}

function pdf(text: string): Buffer {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

/** A grey-scale PNG "page" with dark text-like bars, so the quality check sees a sharp, bright document. */
function pagePng(width: number, height: number, shade = 250): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const ink = y % 40 < 12 && x % 18 < 11 && x > 80 && x < width - 80 && y > 100 && y < height - 100;
      raw[y * (width + 1) + 1 + x] = ink ? 20 : shade;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 0; header[10] = 0; header[11] = 0; header[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Signs in through the API (via the web server's proxy) and makes a customer and dossier for one scenario. */
async function apiDossier(request: APIRequestContext, label: string): Promise<{ dossier: string; document: string }> {
  const session = await (await request.get('/api/v1/session')).json();
  const signedIn = await (await request.post('/api/v1/session/login', {
    headers: { 'X-CSRF-Token': session.csrfToken }, data: { username: 'demo.staff', password: PASSWORD },
  })).json();
  const headers = { 'X-CSRF-Token': signedIn.csrfToken };
  const tax = `08${RUN}${Math.floor(Math.random() * 90 + 10)}`;
  const customer = await (await request.post('/api/v1/customers', { headers, data: { name: `Công ty Kịch bản ${label} ${RUN}`, taxCode: tax } })).json();
  const dossier = await (await request.post('/api/v1/dossiers', { headers, data: { customerId: customer.id, title: `Hồ sơ ${label} ${RUN}` } })).json();
  const upload = await request.post(`/api/v1/dossiers/${dossier.id}/documents`, {
    headers, multipart: { typeCode: 'HOP_DONG', title: `Hợp đồng ${label} ${RUN}`,
      file: { name: `hop-dong-${label}.pdf`, mimeType: 'application/pdf', buffer: pdf(`Hop dong ${label} ${RUN}`) } },
  });
  const document = (await upload.json()).document.id;
  return { dossier: dossier.id, document };
}

let shared: { dossier: string; document: string };

test('S1 sai mật khẩu báo lỗi, đăng nhập đúng thì vào được', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill('demo.staff');
  await page.getByLabel('Mật khẩu').fill('mat-khau-sai-hoan-toan');
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page.getByText('Tên đăng nhập hoặc mật khẩu không đúng', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/login/);
  await login(page, 'demo.staff');
});

test('S2 mở đường dẫn hồ sơ khi chưa đăng nhập, đăng nhập xong về đúng hồ sơ', async ({ page, request }) => {
  shared = await apiDossier(request, 'Lien ket');
  await page.goto(`/dossiers/${shared.dossier}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await login(page, 'demo.staff', new RegExp(`/dossiers/${shared.dossier}$`), true);
  await expect(page.getByText(`Hồ sơ Lien ket ${RUN}`).first()).toBeVisible();
});

test('S3 tệp quá 10 MB, quá 20 tệp và tệp sai loại bị chặn ngay trên trình duyệt', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  await page.getByRole('button', { name: 'Tải lên tài liệu' }).click();
  const dialog = page.getByRole('dialog');
  const big = Buffer.alloc(10 * 1024 * 1024 + 1, 32); big.write('%PDF-1.4\n');
  await dialog.locator('input[type=file]').first().setInputFiles([
    { name: 'qua-lon.pdf', mimeType: 'application/pdf', buffer: big },
    { name: 'ghi-chu.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK') },
  ]);
  await expect(dialog.getByText('Dung lượng tệp phải từ 1 byte đến 10 MB.')).toBeVisible();
  await expect(dialog.getByText('Chỉ chấp nhận tệp PDF, JPEG hoặc PNG.')).toBeVisible();
  const many = Array.from({ length: 21 }, (_, i) => ({ name: `tep-${i}.pdf`, mimeType: 'application/pdf', buffer: pdf(`Tep ${i}`) }));
  await dialog.locator('input[type=file]').first().setInputFiles(many);
  await expect(dialog.getByText('Mỗi lần tải tối đa 20 tệp.')).toBeVisible();
});

test('S4 mất mạng giữa lúc tải lên: tệp ở lại để gửi lại, có mạng thì gửi tiếp không trùng', async ({ page, context }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  await page.getByRole('button', { name: 'Tải lên tài liệu' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').first().setInputFiles([
    { name: `Mat mang A ${RUN}.pdf`, mimeType: 'application/pdf', buffer: pdf(`Mat mang A ${RUN}`) },
    { name: `Mat mang B ${RUN}.pdf`, mimeType: 'application/pdf', buffer: pdf(`Mat mang B ${RUN}`) },
  ]);
  const types = dialog.getByRole('combobox', { name: 'Loại tài liệu' });
  await types.nth(0).selectOption('KHAC');
  await types.nth(1).selectOption('KHAC');
  // Let the pre-read finish, then cut the network for the second file only.
  await page.waitForTimeout(1500);
  let sent = 0;
  await page.route('**/api/v1/dossiers/*/documents', async (route) => {
    sent++;
    if (sent === 2) await route.abort('internetdisconnected'); else await route.continue();
  });
  await dialog.getByRole('button', { name: /Tải lên 2 tệp/ }).click();
  await expect(dialog.getByText('Không kết nối được máy chủ', { exact: false })).toBeVisible();
  // The file that went through leaves the list; only the failed one stays.
  await expect(dialog.getByText(`Mat mang A ${RUN}.pdf`)).toHaveCount(0);
  await page.unroute('**/api/v1/dossiers/*/documents');
  await dialog.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('cell', { name: new RegExp(`Mat mang A ${RUN}`) })).toHaveCount(1);
  await expect(page.getByRole('cell', { name: new RegExp(`Mat mang B ${RUN}`) })).toHaveCount(1);
  void context;
});

test('S5 máy chủ lỗi hoặc tắt: trang báo lỗi tiếng Việt, không trắng trang', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.route('**/api/v1/customers?*', (route) => route.fulfill({ status: 502, body: 'Bad Gateway' }));
  await page.goto('/customers');
  await expect(page.getByText(/Máy chủ tạm thời không phản hồi|Không tải được|thử lại/i).first()).toBeVisible();
  await expect(page.getByText('Network Error')).toHaveCount(0);
  await expect(page.getByText(/status code/)).toHaveCount(0);
  await page.unroute('**/api/v1/customers?*');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Thêm khách hàng' })).toBeVisible();
});

test('S6 phân quyền giao diện: nhân viên không thấy nút kiểm soát, không vào được nhật ký; chi nhánh khác không thấy hồ sơ', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  await expect(page.getByRole('button', { name: 'Tải lên tài liệu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xác nhận hồ sơ đã đủ' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Nhật ký' })).toHaveCount(0);
  await page.goto('/audit-logs');
  await expect(page).toHaveURL(/dashboard/);
  await page.goto('/users');
  await expect(page).toHaveURL(/dashboard/);

  // Leave the live app first: a background call it makes after the cookies are gone would send it to the login page
  // in the middle of the next sign-in.
  await page.goto('about:blank');
  await page.context().clearCookies();
  await login(page, 'demo.staff2');
  await page.goto(`/dossiers/${shared.dossier}`);
  await expect(page.getByText('Không tìm thấy hồ sơ', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(`Hồ sơ Lien ket ${RUN}`)).toHaveCount(0);
});

test('S7 xem tài liệu: nội dung chữ, phiên bản mới, so sánh và lịch sử (kiểm soát viên)', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  await page.getByRole('cell', { name: new RegExp(`Hợp đồng Lien ket ${RUN}`) }).click();
  const viewer = page.getByRole('dialog');
  await viewer.getByRole('tab', { name: /Nội dung chữ/ }).click();
  await expect(viewer.getByText(`Hop dong Lien ket ${RUN}`).first()).toBeVisible();
  // Staff have no history tab; supervisors do.
  await expect(viewer.getByRole('tab', { name: 'Lịch sử' })).toHaveCount(0);
  await viewer.getByRole('button', { name: /Phiên bản mới/ }).click();
  await viewer.locator('input[type=file]').setInputFiles({ name: 'ban-2.pdf', mimeType: 'application/pdf', buffer: pdf(`Hop dong da sua doi ${RUN}`) });
  await viewer.getByRole('button', { name: 'Tải lên phiên bản' }).click();
  await viewer.getByRole('tab', { name: /So sánh phiên bản/ }).click();
  await expect(viewer.getByText('sua', { exact: false }).first()).toBeVisible();

  // Leave the live app first: a background call it makes after the cookies are gone would send it to the login page
  // in the middle of the next sign-in.
  await page.goto('about:blank');
  await page.context().clearCookies();
  await login(page, 'demo.supervisor');
  await page.goto(`/dossiers/${shared.dossier}`);
  await page.getByRole('cell', { name: new RegExp(`Hợp đồng Lien ket ${RUN}`) }).click();
  await page.getByRole('dialog').getByRole('tab', { name: 'Lịch sử' }).click();
  await expect(page.getByRole('dialog').getByText(/Thêm phiên bản|DOCUMENT_VERSION_ADDED|phiên bản 2/i).first()).toBeVisible();
});

test('S8 chụp bằng điện thoại: 2 trang ảnh ghép thành một PDF rồi tải lên', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'vi-VN' });
  const page = await phone.newPage();
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  await page.getByRole('button', { name: 'Tải lên tài liệu' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Chụp giấy tờ bằng camera/ }).click();
  await dialog.getByLabel('Chụp hoặc chọn ảnh trang giấy tờ').setInputFiles([
    { name: 'trang-1.png', mimeType: 'image/png', buffer: pagePng(1240, 1754) },
    { name: 'trang-2.png', mimeType: 'image/png', buffer: pagePng(300, 400, 40) },
  ]);
  await expect(dialog.getByAltText('Trang 2')).toBeVisible();
  // The small, dark second page is flagged so it can be retaken.
  await expect(dialog.getByRole('note').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Ghép 2 trang thành PDF' }).click();
  await expect(dialog.getByText(/\.pdf/).first()).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Loại tài liệu' }).first().selectOption('KHAC').catch(() => {});
  await dialog.getByRole('button', { name: /Tải lên/ }).last().click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await phone.close();
});

test('S9 bìa hồ sơ có mã QR và mục lục', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}/cover`);
  await expect(page.getByText(`Hồ sơ Lien ket ${RUN}`).first()).toBeVisible();
  await expect(page.locator('svg, canvas, img').first()).toBeVisible();
  await expect(page.getByText(`Hợp đồng Lien ket ${RUN}`)).toBeVisible();
});

test('S10 tải cả hồ sơ ZIP', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Tải cả hồ sơ \(ZIP\)/ }).or(page.getByRole('link', { name: /Tải cả hồ sơ \(ZIP\)/ })).click();
  expect((await download).suggestedFilename()).toMatch(/^HS-.*\.zip$/);
});

test('S11 quản trị kiểm tra toàn vẹn nhật ký', async ({ page }) => {
  await login(page, 'demo.admin');
  await page.goto('/audit-logs');
  await page.getByRole('button', { name: 'Kiểm tra toàn vẹn' }).click();
  await expect(page.getByText(/Nhật ký toàn vẹn: \d+ dòng, không dòng nào bị sửa hay xóa/)).toBeVisible();
});

test('S12 giao diện tối được nhớ, phím tắt / mở tra cứu', async ({ page }) => {
  await login(page, 'demo.staff');
  const toggle = page.getByRole('button', { name: /Bấm để đổi/ });
  for (let i = 0; i < 3 && !(await page.locator('html.dark').count()); i++) await toggle.click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  // The theme is there before the app is: wait for the app, or the key goes unheard on a slow server.
  await expect(toggle).toBeVisible();
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('/');
  await expect(page).toHaveURL(/search/);
  await expect(page.getByLabel('Từ khóa tìm kiếm')).toBeFocused();
});

test('S13 phiên bị đăng xuất giữa chừng: về trang đăng nhập và quay lại đúng trang', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/dossiers/${shared.dossier}`);
  await expect(page.getByText(`Hồ sơ Lien ket ${RUN}`).first()).toBeVisible();
  // Let the live connection settle first: its first call after the cookies are gone would end the session by itself.
  await expect(page.getByTestId('live-state')).toHaveAttribute('data-state', 'live');
  await page.context().clearCookies();
  // Either the upload hits the dead session, or a live refresh caused by colleagues (other tests) gets there first.
  try {
    await page.getByRole('button', { name: 'Tải lên tài liệu' }).click({ timeout: 5_000 });
    await page.getByRole('dialog').locator('input[type=file]').first()
      .setInputFiles({ name: 'het-phien.pdf', mimeType: 'application/pdf', buffer: pdf('Het phien') }, { timeout: 5_000 });
  } catch {
    // already on its way to the login page
  }
  await expect(page).toHaveURL(/\/login\?next=/, { timeout: 20_000 });
  await login(page, 'demo.staff', new RegExp(`/dossiers/${shared.dossier}$`), true);
});
