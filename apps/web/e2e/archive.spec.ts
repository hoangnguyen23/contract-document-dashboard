import { expect, test, type Page } from '@playwright/test';

// Needs the demo data (profile "demo") and its password, the same value as CG_DEMO_PASSWORD in .env.
const PASSWORD = process.env.CG_DEMO_PASSWORD ?? '';
const RUN = Date.now().toString().slice(-6);
const CUSTOMER = `Công ty E2E Hoàng Long ${RUN}`;

test.skip(!PASSWORD, 'Set CG_DEMO_PASSWORD to the demo password.');
test.describe.configure({ mode: 'serial' });

async function login(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page).toHaveURL(/dashboard/);
}

/** A one-page PDF whose text layer holds `text`, so search can find it by content. */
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

let dossierUrl = '';

test('staff registers a customer, opens a dossier and uploads several files', async ({ page }) => {
  await login(page, 'demo.staff');

  await page.getByRole('link', { name: 'Khách hàng', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm khách hàng' }).click();
  await page.getByLabel('Tên doanh nghiệp *').fill(CUSTOMER);
  await page.getByLabel('Mã số thuế *').fill('12345');
  await page.getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByText('Mã số thuế gồm 10 chữ số', { exact: false }).first()).toBeVisible();
  await page.getByLabel('Mã số thuế *').fill(`09${RUN}88`);
  await page.getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByRole('heading', { name: CUSTOMER })).toBeVisible();

  await page.getByRole('button', { name: 'Tạo hồ sơ' }).click();
  await page.getByLabel('Tên hồ sơ *').fill(`Hồ sơ mở tài khoản ${RUN}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Tạo hồ sơ' }).click();
  await expect(page).toHaveURL(/\/dossiers\/[0-9a-f-]{36}$/);
  dossierUrl = page.url();

  await page.getByRole('button', { name: 'Tải lên tài liệu' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles([
    { name: `DKKD_HoangLong_${RUN}.pdf`, mimeType: 'application/pdf', buffer: pdf(`Giay chung nhan dang ky doanh nghiep ${RUN}`) },
    { name: `Hop dong thu ho ${RUN}.pdf`, mimeType: 'application/pdf', buffer: pdf(`Hop dong dich vu thu ho ma ${RUN}`) },
    { name: 'ghi-chu.txt', mimeType: 'text/plain', buffer: Buffer.from('khong hop le') },
  ]);
  await expect(dialog.getByText('Chỉ chấp nhận tệp PDF, JPEG hoặc PNG.')).toBeVisible();
  const types = dialog.getByRole('combobox', { name: 'Loại tài liệu' });
  await expect(types.nth(0)).toHaveValue('DKKD');
  await expect(types.nth(1)).toHaveValue('HOP_DONG');
  await dialog.getByRole('button', { name: 'Tải lên 2 tệp' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('cell', { name: new RegExp(`Hop dong thu ho ${RUN}`) })).toBeVisible();
});

test('search finds a document by its content without diacritics and highlights it', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto(`/search?q=${encodeURIComponent(`dịch vụ thu hộ ${RUN}`)}`);
  const row = page.getByRole('row', { name: new RegExp(`Hop dong thu ho ${RUN}`) });
  await expect(row).toBeVisible();
  await expect(row.locator('mark').first()).toBeVisible();
  await row.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Phiên bản');
  // The search words are carried into the viewer and marked inside the PDF itself.
  await expect(dialog.locator('.textLayer .highlight').first()).toBeVisible();
  await expect(dialog.getByRole('status')).toContainText('kết quả');
});

test('another branch cannot see the dossier, the supervisor confirms it', async ({ page }) => {
  await login(page, 'demo.staff2');
  await page.goto(`/search?q=${RUN}`);
  await expect(page.getByText('Không tìm thấy tài liệu phù hợp')).toBeVisible();

  // Leave the live app first: a background call it makes after the cookies are gone would send it to the login page
  // in the middle of the next sign-in.
  await page.goto('about:blank');
  await page.context().clearCookies();
  await login(page, 'demo.supervisor');
  await page.goto(dossierUrl);
  await page.getByRole('button', { name: 'Xác nhận hồ sơ đã đủ' }).click();
  await expect(page.getByRole('button', { name: 'Chuyển vào lưu trữ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tải lên tài liệu' })).toBeHidden();
});
