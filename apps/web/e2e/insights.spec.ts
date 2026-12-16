import { expect, test, type Browser, type Page } from '@playwright/test';

// The collaboration and insight features, driven through the real interface: the morning list, Ctrl+K, the
// relationship graph, the customer timeline, the time machine, live presence and page notes between two people,
// the board, the flow and expiry charts, the store-room map and the audit chain. Needs the demo and CG_DEMO_PASSWORD.
const PASSWORD = process.env.CG_DEMO_PASSWORD ?? '';
const SHOTS = process.env.E2E_SHOTS;

test.skip(!PASSWORD, 'Set CG_DEMO_PASSWORD to the demo password.');
test.describe.configure({ mode: 'serial' });

async function login(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập hệ thống' }).click();
  await expect(page).toHaveURL(/dashboard/);
}

async function as(browser: Browser, username: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page, username);
  return page;
}

const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false }); };

test('the morning list and Ctrl+K quick search', async ({ page }) => {
  await login(page, 'demo.staff');
  await expect(page.getByTestId('live-state')).toHaveAttribute('data-state', 'live');
  await page.goto('/my-work');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/^Chào buổi/);
  await expect(page.locator('[data-testid^="work-"]').first()).toBeVisible();
  await shot(page, 'my-work');

  await page.keyboard.press('Control+k');
  const box = page.getByRole('dialog', { name: 'Tìm nhanh' });
  await box.getByLabel('Tìm nhanh').fill('hdtd');
  await expect(box.getByText('hợp đồng tín dụng').first()).toBeVisible();
  await shot(page, 'palette');
  await box.getByLabel('Tìm nhanh').fill('HS-B01');
  await expect(box.getByRole('option').filter({ hasText: 'HS-B01' }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dossiers\//);
});

test('the relationship graph and the customer timeline', async ({ page }) => {
  await login(page, 'demo.supervisor');
  await page.goto('/network');
  const graph = page.getByTestId('graph');
  await expect(graph.locator('[data-node="CUSTOMER"]').first()).toBeVisible();
  await page.waitForTimeout(2500);
  await shot(page, 'network');
  await graph.locator('[data-node="CUSTOMER"]').first().click();
  await expect(page.getByTestId('graph-panel')).toBeVisible();
  await page.getByTestId('graph-panel').getByRole('link').click();
  await expect(page).toHaveURL(/\/customers\//);
  const timeline = page.getByTestId('customer-timeline');
  await expect(timeline.locator('svg circle').first()).toBeVisible();
  await timeline.locator('svg g.cursor-pointer').first().click();
  await expect(page.getByTestId('timeline-detail')).toBeVisible();
  await shot(page, 'timeline');
});

test('two people on one dossier: presence, live notes and the time machine', async ({ browser }) => {
  // Two browsers at once while the server reads uploads (OCR, AI) of the other tests: give it more time than one page.
  test.slow();
  const staff = await as(browser, 'demo.staff');
  const supervisor = await as(browser, 'demo.supervisor');
  await staff.goto('/dossiers');
  await staff.getByRole('row').filter({ hasText: 'Hồ sơ cấp hạn mức tín dụng ngắn hạn' }).first().click();
  await expect(staff).toHaveURL(/\/dossiers\/[0-9a-f-]+/);
  const url = staff.url();
  await supervisor.goto(url);
  await expect(staff.getByTestId('viewers')).toContainText('đang xem');
  await expect(supervisor.getByTestId('viewers')).toBeVisible();

  // The supervisor opens the first document and draws a note; the staff member sees it without reloading.
  await supervisor.locator('main').getByRole('row').filter({ hasText: /Hợp đồng tín dụng/ }).first().click();
  const notes = supervisor.getByTestId('annotations');
  await expect(notes).toBeVisible();
  await notes.getByRole('button', { name: 'Ghi chú', exact: true }).click();
  const layer = supervisor.locator('[data-annotation-layer="1"]');
  await expect(layer).toBeVisible({ timeout: 30_000 });
  const area = (await layer.boundingBox())!;
  await supervisor.mouse.move(area.x + area.width * 0.2, area.y + area.height * 0.2);
  await supervisor.mouse.down();
  await supervisor.mouse.move(area.x + area.width * 0.6, area.y + area.height * 0.28, { steps: 4 });
  await supervisor.mouse.up();
  const text = `Kiểm tra lại số tiền ${Date.now() % 10000}`;
  await notes.getByLabel('Nội dung ghi chú').fill(text);
  await notes.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(notes.getByText(text)).toBeVisible();
  await shot(supervisor, 'note');

  await staff.locator('main').getByRole('row').filter({ hasText: /Hợp đồng tín dụng/ }).first().click();
  await expect(staff.getByTestId('annotations').getByText(text)).toBeVisible();
  await staff.keyboard.press('Escape');

  await staff.getByRole('button', { name: 'Cỗ máy thời gian' }).click();
  const machine = staff.getByTestId('time-machine');
  await expect(machine).toBeVisible();
  const now = await machine.getByTestId('time-machine-docs').locator('li').count();
  await machine.getByLabel('Thời điểm').fill('0');
  await expect(machine.getByTestId('time-machine-docs')).toContainText('chưa có tài liệu');
  expect(now).toBeGreaterThan(0);
  await machine.getByLabel('Thời điểm').press('End');
  await shot(staff, 'time-machine');
  await staff.context().close();
  await supervisor.context().close();
});

test('the board refuses a move the role does not allow', async ({ page }) => {
  await login(page, 'demo.staff');
  await page.goto('/board');
  const card = page.locator('[data-column="COMPLETE"] [data-card]').first();
  await expect(card).toBeVisible();
  const from = (await card.boundingBox())!, to = (await page.locator('[data-column="ARCHIVED"]').boundingBox())!;
  await page.mouse.move(from.x + 12, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText('Vai trò của bạn không được chuyển hồ sơ')).toBeVisible();
  await shot(page, 'board');
});

test('flow, expiry calendar and store-room map', async ({ page }) => {
  await login(page, 'demo.supervisor');
  await page.goto('/insights');
  await expect(page.getByTestId('sankey').locator('path').first()).toBeVisible();
  await expect(page.getByTestId('expiry-calendar').locator('button:not([disabled])').first()).toBeVisible();
  await shot(page, 'insights');
  await page.goto('/paper-storage');
  const map = page.getByTestId('storage-map');
  await expect(map.locator('[data-shelf]').first()).toBeVisible();
  await map.getByLabel('Tìm vị trí hồ sơ').fill('An Phát');
  await expect(map.getByRole('status')).toContainText('Tìm thấy');
  await shot(page, 'storage-map');
});

test('the audit chain is re-hashed in the browser and a quiet edit shows up', async ({ page }) => {
  await login(page, 'demo.admin');
  await page.goto('/audit-chain');
  await expect(page.getByTestId('chain-ok')).toBeVisible();
  await page.getByRole('button', { name: 'Thử sửa lén' }).nth(2).click();
  await expect(page.getByTestId('chain-broken')).toBeVisible();
  await shot(page, 'audit-chain');
  await page.getByText('Kẻ gian tính lại dấu băm của dòng đã sửa').click();
  await expect(page.getByText(/Mắt xích đứt/)).toBeVisible();
});
