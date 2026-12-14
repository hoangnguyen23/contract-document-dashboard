// End-to-end smoke test against a running API (default http://127.0.0.1:8081) seeded with the demo profile.
// Usage: CG_DEMO_PASSWORD=... node apps/web/scripts/smoke-test.mjs
import assert from 'node:assert/strict';

const API = process.env.CG_API_ORIGIN ?? 'http://127.0.0.1:8081';
const PASSWORD = process.env.CG_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CG_DEMO_PASSWORD to the demo password.');

/** A tiny client that keeps the session cookie and CSRF token like the browser does. */
async function signIn(username) {
  let cookie = '';
  let csrf = '';
  async function call(method, path, body, expect = 200) {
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
    assert.equal(response.status, expect, `${method} ${path} → ${response.status} ${JSON.stringify(data).slice(0, 300)}`);
    return { data, response };
  }
  await call('GET', '/api/v1/session');
  const { data } = await call('POST', '/api/v1/session/login', { username, password: PASSWORD });
  assert.equal(data.authenticated, true);
  return call;
}

/** Builds a valid one-page PDF whose text layer contains `text`. */
function pdfWithText(text) {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}

function uploadForm(blob, name, fields) {
  const form = new FormData();
  form.append('file', blob, name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
}

async function waitForScan(call, documentId) {
  for (let i = 0; i < 60; i++) {
    const { data } = await call('GET', `/api/v1/documents/${documentId}`);
    const status = data.versions[0].scanStatus;
    if (status !== 'PENDING') return status;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return 'PENDING';
}

const step = (name) => console.log(`✓ ${name}`);
const suffix = String(Date.now()).slice(-7);
const taxCode = `010${suffix}`;

const staff = await signIn('demo.staff');
const supervisor = await signIn('demo.supervisor');
const otherBranch = await signIn('demo.staff2');
const admin = await signIn('demo.admin');
step('Đăng nhập 4 vai trò demo');

await staff('POST', '/api/v1/customers', { name: 'Test', taxCode: '123' }, 400);
const { data: customer } = await staff('POST', '/api/v1/customers', {
  name: `Công ty Kiểm Thử ${suffix}`, taxCode, address: 'Hà Nội', contactName: 'Lê Văn Test', contactEmail: 'test@example.com',
});
await staff('POST', '/api/v1/customers', { name: 'Trùng MST', taxCode }, 409);
step('Tạo khách hàng, chặn MST sai và trùng');

const { data: dossier } = await staff('POST', '/api/v1/dossiers', { customerId: customer.id, title: 'Hồ sơ kiểm thử tự động' });
assert.match(dossier.code, /^HS-B01-\d{4}-\d{5}$/);
assert.equal(dossier.status, 'IN_PROGRESS');
step(`Tạo hồ sơ ${dossier.code}`);

const keyword = `KIEMTHU${suffix}`;
const { data: uploaded } = await staff('POST', `/api/v1/dossiers/${dossier.id}/documents`, uploadForm(pdfWithText(`Hop dong thu ho ${keyword}`), 'hop-dong.pdf', {
  typeCode: 'HOP_DONG', title: 'Hợp đồng dịch vụ thu hộ', documentNumber: `15/${suffix}/HĐ`, issuedOn: '2026-01-15',
  expiresOn: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10), tags: 'Bản gốc, thu hộ',
}));
const documentId = uploaded.document.id;
assert.deepEqual(uploaded.document.tags, ['bản gốc', 'thu hộ']);
assert.equal(uploaded.document.hasText, true);
await staff('POST', `/api/v1/dossiers/${dossier.id}/documents`, uploadForm(new Blob(['hello'], { type: 'text/plain' }), 'a.txt', { typeCode: 'KHAC' }), 400);
step('Tải lên PDF có chữ, chặn tệp không phải PDF/ảnh');

const scan = await waitForScan(staff, documentId);
assert.ok(scan === 'CLEAN' || scan === 'SKIPPED', `scan status ${scan}`);
step(`Quét virus: ${scan}`);

let { data: found } = await staff('GET', `/api/v1/documents?q=${keyword.toLowerCase()}`);
assert.equal(found.total, 1, 'search by PDF text');
assert.ok(found.items[0].snippet?.includes(keyword));
({ data: found } = await staff('GET', `/api/v1/documents?q=${encodeURIComponent('kiem thu ' + suffix)}`));
assert.equal(found.total, 1, 'search without diacritics by customer name');
({ data: found } = await staff('GET', `/api/v1/documents?expiry=EXPIRING&customerId=${customer.id}`));
assert.equal(found.total, 1, 'expiring filter');
({ data: found } = await staff('GET', `/api/v1/documents?tag=${encodeURIComponent('bản gốc')}&customerId=${customer.id}`));
assert.equal(found.total, 1, 'tag filter');
step('Tra cứu theo nội dung PDF, tên không dấu, sắp hết hạn, thẻ');

const { data: content, response } = await staff('GET', `/api/v1/documents/${documentId}/versions/1/content`);
assert.equal(response.headers.get('content-type'), 'application/pdf');
assert.ok(new TextDecoder().decode(content).startsWith('%PDF'));
step('Xem trước nội dung tài liệu');

await staff('POST', `/api/v1/documents/${documentId}/versions`, uploadForm(pdfWithText('Phien ban 2'), 'hop-dong-v2.pdf', {}));
const { data: detail } = await staff('GET', `/api/v1/documents/${documentId}`);
assert.equal(detail.document.currentVersion, 2);
assert.equal(detail.versions.length, 2);
await staff('PUT', `/api/v1/documents/${documentId}`, { typeCode: 'HOP_DONG', title: 'Hợp đồng thu hộ (đã sửa)', tags: ['thu hộ'] });
step('Thêm phiên bản 2 và sửa thông tin');

await otherBranch('GET', `/api/v1/customers/${customer.id}`, undefined, 404);
await otherBranch('GET', `/api/v1/documents/${documentId}`, undefined, 404);
({ data: found } = await otherBranch('GET', `/api/v1/documents?q=${keyword}`));
assert.equal(found.total, 0);
step('Nhân viên chi nhánh khác không thấy dữ liệu');

await staff('POST', `/api/v1/dossiers/${dossier.id}/status`, { status: 'COMPLETE' }, 403);
await waitForScan(staff, documentId);
await supervisor('POST', `/api/v1/dossiers/${dossier.id}/status`, { status: 'ARCHIVED' }, 409);
await supervisor('POST', `/api/v1/dossiers/${dossier.id}/status`, { status: 'COMPLETE' });
await staff('POST', `/api/v1/dossiers/${dossier.id}/documents`, uploadForm(pdfWithText('Them'), 'them.pdf', { typeCode: 'KHAC' }), 409);
await supervisor('POST', `/api/v1/dossiers/${dossier.id}/status`, { status: 'ARCHIVED' });
await staff('PUT', `/api/v1/dossiers/${dossier.id}`, { title: 'x' }, 409);
step('Chỉ kiểm soát viên chốt và lưu trữ hồ sơ; hồ sơ đã chốt bị khóa sửa');

await staff('GET', '/api/v1/users', undefined, 403);
await staff('GET', '/api/v1/audit-logs', undefined, 403);
const { data: audit } = await supervisor('GET', `/api/v1/audit-logs?targetType=DOCUMENT&targetId=${documentId}`);
const actions = audit.items.map((e) => e.action);
for (const action of ['DOCUMENT_UPLOADED', 'DOCUMENT_VIEWED', 'DOCUMENT_VERSION_ADDED', 'DOCUMENT_UPDATED']) assert.ok(actions.includes(action), action);
const { data: dashboard } = await admin('GET', '/api/v1/dashboard');
assert.ok(dashboard.documents >= 1 && dashboard.byBranch.length >= 2);
step('Phân quyền quản trị, nhật ký thao tác và tổng quan');

console.log('\nTất cả kiểm thử đều đạt.');
