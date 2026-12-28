import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// The supporting features beyond plain create/edit, each driven once through the real interface: auto-fill from the
// file, upload warnings, digital signatures, two-step sign-in, the idle warning, thumbnails, saved searches and Excel,
// and the dashboard charts. Needs the demo (profile "demo") and CG_DEMO_PASSWORD.
const PASSWORD = process.env.CG_DEMO_PASSWORD ?? '';
const RUN = Date.now().toString().slice(-6);

test.skip(!PASSWORD, 'Set CG_DEMO_PASSWORD to the demo password.');
test.describe.configure({ mode: 'serial' });

async function login(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page).toHaveURL(/dashboard/);
}

function pdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 40 720 Td (${text}) Tj ET`;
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

/** RFC 6238 code, like an authenticator app shows, for a Base32 secret. */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/\s|=/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

let dossierUrl = '';

async function openUpload(page: Page) {
  await page.goto(dossierUrl);
  await page.getByRole('button', { name: 'Tải lên tài liệu' }).click();
  return page.getByRole('dialog');
}

test('F1 tự điền số hiệu, ngày ban hành, ngày hết hạn từ nội dung tệp', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Thêm khách hàng' }).click();
  await page.getByLabel('Tên doanh nghiệp *').fill(`Công ty TNHH Chức Năng ${RUN}`);
  await page.getByLabel('Mã số thuế *').fill(`07${RUN}55`);
  await page.getByRole('button', { name: 'Lưu' }).click();
  await page.getByRole('button', { name: 'Tạo hồ sơ' }).click();
  await page.getByLabel('Tên hồ sơ *').fill(`Hồ sơ chức năng ${RUN}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Tạo hồ sơ' }).click();
  await expect(page).toHaveURL(/\/dossiers\/[0-9a-f-]{36}$/);
  dossierUrl = page.url();

  const dialog = await openUpload(page);
  await dialog.locator('input[type=file]').first().setInputFiles({ name: 'scan-hop-dong.pdf', mimeType: 'application/pdf',
    buffer: pdf(`HOP DONG TIN DUNG So: 15/2026/HDTD-${RUN} Ha Noi, ngay 01 thang 02 nam 2026. Hieu luc den 01/02/2027`) });
  await expect(dialog.getByText(/Đã điền sẵn .*số hiệu.* từ nội dung tệp/)).toBeVisible();
  await expect(dialog.getByLabel('Số hiệu văn bản')).toHaveValue(`15/2026/HDTD-${RUN}`);
  await expect(dialog.getByLabel('Ngày ban hành / ký')).toHaveValue('2026-02-01');
  await expect(dialog.getByLabel(/Ngày hết hạn/)).toHaveValue('2027-02-01');
  await expect(dialog.getByRole('combobox', { name: 'Loại tài liệu *' })).toHaveValue('HOP_DONG');
  await dialog.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('F2 cảnh báo lệch mã số thuế, trùng tệp và đã hết hạn (chỉ nhắc, vẫn tải lên được)', async ({ page }) => {
  await login(page, 'demo.staff');
  let dialog = await openUpload(page);
  await dialog.locator('input[type=file]').first().setInputFiles({ name: 'giay-to-khac.pdf', mimeType: 'application/pdf',
    buffer: pdf('GIAY XAC NHAN Ma so thue: 0100000001 cap cho doanh nghiep khac') });
  await expect(dialog.getByLabel('Cảnh báo')).toContainText('khác mã số thuế của khách hàng');
  await dialog.getByLabel(/Ngày hết hạn/).fill('2020-01-01');
  await expect(dialog.getByLabel('Cảnh báo')).toContainText('đã hết hạn');
  await dialog.getByRole('combobox', { name: 'Loại tài liệu *' }).selectOption('KHAC');
  await dialog.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await expect(dialog).toBeHidden();

  // The same file again is flagged as a duplicate of the one just stored.
  dialog = await openUpload(page);
  await dialog.locator('input[type=file]').first().setInputFiles({ name: 'ban-sao.pdf', mimeType: 'application/pdf',
    buffer: pdf('GIAY XAC NHAN Ma so thue: 0100000001 cap cho doanh nghiep khac') });
  await expect(dialog.getByLabel('Cảnh báo')).toContainText('Tệp này đã được lưu');
  await dialog.getByRole('button', { name: 'Hủy' }).click();
});

test('F3 chữ ký số: tệp ký hợp lệ hiện dải xanh và thông tin người ký', async ({ page }) => {
  await login(page, 'demo.staff');
  const dialog = await openUpload(page);
  await dialog.locator('input[type=file]').first().setInputFiles({ name: `Hop dong da ky ${RUN}.pdf`, mimeType: 'application/pdf',
    buffer: readFileSync(new URL('./fixtures/hop-dong-da-ky.pdf', import.meta.url)) });
  await dialog.getByRole('combobox', { name: 'Loại tài liệu *' }).selectOption('HOP_DONG');
  await dialog.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('cell', { name: new RegExp(`Hop dong da ky ${RUN}`) }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText('Chữ ký hợp lệ, tệp không bị sửa sau khi ký')).toBeVisible({ timeout: 30_000 });
  await viewer.getByText('Chữ ký hợp lệ, tệp không bị sửa sau khi ký').click();
  await expect(viewer.getByText('NGUYEN VAN KY').first()).toBeVisible();
  await expect(viewer.getByText('Test CA').first()).toBeVisible();
});

test('F4 xem lưới ảnh thu nhỏ trang đầu', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(dossierUrl);
  await page.getByRole('button', { name: 'Xem dạng lưới ảnh thu nhỏ' }).click();
  const thumb = page.locator('main img').first();
  await expect(thumb).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => thumb.evaluate((img) => (img as unknown as { complete: boolean; naturalWidth: number }).complete && (img as unknown as { naturalWidth: number }).naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Xem dạng danh sách' }).click();
});

test('F9 AI gợi ý thông tin chính: độ tin cậy, tô sáng đoạn gốc, hiện cả hai khi khác quy tắc, chỉ lưu ô đã xác nhận', async ({ page }) => {
  // The model's answer is stood in for, so the test needs no key and sends nothing out; the spans point into the
  // text the server really read from the file.
  await page.route('**/api/v1/dossiers/*/documents/ai-extract', async (route) => {
    const { text } = route.request().postDataJSON() as { text: string };
    const at = (value: string) => ({ start: text.indexOf(value), end: text.indexOf(value) + value.length, source: value });
    const field = (key: string, label: string, kind: string, value: string, display: string, found: string,
      confidence: number, extra: Record<string, unknown> = {}) => ({
      key, label, kind, value, display, confidence, level: confidence >= 80 ? 'HIGH' : confidence >= 55 ? 'MEDIUM' : 'LOW',
      ...at(found), rule: null, ruleDisplay: null, agreesWithRule: null, notes: [], origin: 'AI', ai: value, aiDisplay: display, ...extra });
    await route.fulfill({ json: { available: true, model: 'gemini-3.5-flash-lite', millis: 2400, message: null, rejected: [
      { key: 'collateral', label: 'Tài sản bảo đảm', value: 'Nhà xưởng KCN', reason: 'Không tìm thấy trong nội dung tài liệu.' }],
    fields: [
      field('issuedOn', 'Ngày ban hành', 'DATE', '2026-03-02', '02/03/2026', 'ngay 02 thang 03 nam 2026', 75,
        { rule: '2026-02-01', ruleDisplay: '01/02/2026', agreesWithRule: false }),
      field('borrower', 'Bên vay / khách hàng', 'TEXT', `CONG TY TNHH AI ${RUN}`, `CONG TY TNHH AI ${RUN}`, `CONG TY TNHH AI ${RUN}`, 85),
      field('amount', 'Số tiền', 'MONEY', '5000000000', '5.000.000.000 đồng', '5.000.000.000', 60),
    ] } });
  });
  await login(page, 'demo.staff');
  const dialog = await openUpload(page);
  await dialog.locator('input[type=file]').first().setInputFiles({ name: `hop-dong-ai-${RUN}.pdf`, mimeType: 'application/pdf',
    buffer: pdf(`HOP DONG TIN DUNG So: 21/2026/HDTD-${RUN} ngay 01/02/2026. Ben vay: CONG TY TNHH AI ${RUN}. `
      + `So tien vay: 5.000.000.000 dong. Ky lai ngay 02 thang 03 nam 2026.`) });

  await expect(dialog.getByText(/đọc xong trong .* 3 gợi ý, bỏ 1 giá trị không có trong tài liệu/)).toBeVisible();
  // The rule read 01/02/2026, the AI 02/03/2026: both are shown and the form keeps the rule's value until a choice.
  await expect(dialog.getByText('Ngày ban hành: AI đọc khác giá trị đang có, hãy chọn một.')).toBeVisible();
  await expect(dialog.getByLabel('Ngày ban hành / ký')).toHaveValue('2026-02-01');
  await dialog.getByRole('button', { name: 'Giữ nguyên' }).click();
  await expect(dialog.getByText('AI đọc khác giá trị đang có')).toBeHidden();
  await expect(dialog.getByLabel('Ngày ban hành / ký')).toHaveValue('2026-02-01');

  const borrower = dialog.getByRole('textbox', { name: 'Bên vay / khách hàng' });
  await expect(borrower).toHaveValue(`CONG TY TNHH AI ${RUN}`);
  await expect(dialog.getByText('AI gợi ý · 85% (cao)')).toBeVisible();
  await borrower.focus();
  await expect(dialog.getByTestId('source-text').locator('mark[data-active]')).toHaveText(`CONG TY TNHH AI ${RUN}`);
  await dialog.getByRole('button', { name: 'Xác nhận Bên vay / khách hàng' }).click();
  await expect(dialog.getByText('Đã xác nhận', { exact: true })).toBeVisible();
  await expect(dialog.getByText('còn 1 gợi ý chưa xác nhận')).toBeVisible();
  await dialog.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Only the confirmed borrower was kept; the unconfirmed amount was not.
  await page.getByRole('cell', { name: new RegExp(`hop-dong-ai-${RUN}`) }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText(`CONG TY TNHH AI ${RUN}`).first()).toBeVisible();
  await expect(viewer.getByText('5.000.000.000 đồng')).toHaveCount(0);
});

test('F5 lưu bộ lọc tra cứu, chạy lại, xuất Excel', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/search?q=${encodeURIComponent(`15/2026/HDTD-${RUN}`)}`);
  await expect(page.getByRole('button', { name: new RegExp(`scan-hop-dong|Hợp đồng|HOP DONG`, 'i') }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Lưu bộ lọc này' }).click();
  await page.getByLabel('Tên bộ lọc').fill(`Bộ lọc ${RUN}`);
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  // Leaving the page at once would cut off the request that saves it.
  await expect(page.getByRole('button', { name: `Bộ lọc ${RUN}`, exact: true })).toBeVisible();
  await page.goto('/search');
  await page.getByRole('button', { name: `Bộ lọc ${RUN}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`HDTD-${RUN}`));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất Excel' }).or(page.getByRole('link', { name: 'Xuất Excel' })).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  await page.getByRole('button', { name: `Xóa bộ lọc Bộ lọc ${RUN}` }).click();
  await expect(page.getByRole('button', { name: `Bộ lọc ${RUN}`, exact: true })).toHaveCount(0);
});

test('F6 tổng quan có biểu đồ theo tháng', async ({ page }) => {
  await login(page, 'demo.staff');
  await expect(page.getByRole('img', { name: 'Tệp tải lên theo tháng' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Lượt xem và tải xuống theo tháng' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Giấy tờ sắp hết hạn theo tháng' })).toBeVisible();
});

test('F7 xác thực 2 lớp: bật bằng mã, đăng nhập phải nhập mã, sai mã bị từ chối, rồi tắt', async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, 'demo.supervisor2');
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Bật xác thực 2 lớp' }).click();
  const secret = (await page.locator('code').first().innerText()).replace(/\s/g, '');
  await page.getByLabel('Mã 6 số').fill(totp(secret));
  await page.getByRole('button', { name: 'Xác nhận và bật' }).click();
  await expect(page.getByText('Đang bật')).toBeVisible();
  const enabledAt = Date.now();

  // Leave the live app first: a background call it makes after the cookies are gone would send it to the login page
  // in the middle of the next sign-in.
  await page.goto('about:blank');
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill('demo.supervisor2');
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  const codeBox = page.getByLabel('Mã xác thực 2 lớp');
  await expect(codeBox).toBeVisible();
  await codeBox.fill(totp(secret, Date.now() + 120_000));
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page.getByText('Mã xác thực không đúng hoặc đã hết hạn')).toBeVisible();
  // A code can be used once: wait for the next 30-second step after the one used to turn it on.
  const nextStep = (Math.floor(enabledAt / 30_000) + 1) * 30_000;
  await page.waitForTimeout(Math.max(0, nextStep - Date.now() + 1500));
  await page.getByLabel('Mã xác thực 2 lớp').fill(totp(secret));
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page).toHaveURL(/dashboard/);

  await page.goto('/settings');
  await page.getByLabel('Mật khẩu để tắt').fill(PASSWORD);
  await page.getByRole('button', { name: 'Tắt xác thực 2 lớp' }).click();
  await expect(page.getByText('Chưa bật')).toBeVisible();
});

test('F8 sau 29 phút không thao tác thì hỏi "Bạn vẫn đang làm việc chứ?", bấm tiếp tục thì ở lại, để yên 30 phút thì tự đăng xuất', async ({ page }) => {
  await page.clock.install();
  await login(page, 'demo.staff');
  // Let the dashboard finish loading first: a late render can fire a scroll event, which counts as activity.
  await expect(page.getByRole('img', { name: 'Tệp tải lên theo tháng' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.clock.fastForward('29:10');
  await expect(page.getByText('Bạn vẫn đang làm việc chứ?')).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp tục làm việc' }).click();
  await expect(page.getByText('Bạn vẫn đang làm việc chứ?')).toBeHidden();
  await expect(page).toHaveURL(/dashboard/);
  // Left alone for the full 30 minutes, the app signs out and says why.
  await page.clock.fastForward('30:10');
  await expect(page).toHaveURL(/login\?reason=idle/);
});
