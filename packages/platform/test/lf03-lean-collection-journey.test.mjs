// [2026-12-28 05:27 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF03 — hành trình Lean đầu-cuối của một collection (LF-03, FR03 / FR04 / FR05 · J02–J05) trên Postgres thật + Fastify thật,
//   vai ứng dụng oc_app (RLS có hiệu lực): collection mẫu examples/lean-notes (một defineEntity) + migration của app; người dùng gieo sẵn (mật khẩu băm) →
//   đăng nhập POST /api/v1/auth/login → tạo / đọc / sửa / lưu trữ qua HTTP với Idempotency-Key → ca âm: khách 401, vai đọc ghi 403, đơn vị khác 404 / rỗng,
//   vé đã đăng xuất 401, gửi lặp cùng khoá không tạo bản ghi thứ hai; tài liệu OpenAPI theo người xem (khách không thấy collection, vai đọc không thấy ghi).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_lf03_journey');
if (url) {
  const c0 = new pg.Client({ connectionString: url }); await c0.connect();
  try {
    await c0.query(readFileSync(new URL('../../../examples/lean-notes/migrations/9201_lean_note.sql', import.meta.url), 'utf8'));
    await c0.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app');
  } finally { await c0.end(); }
}
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { mountOpenApi } = await import('../dist/core/openapi.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const PW = { chuA: 'Chu-don-vi-A-2026', docA: 'Nguoi-doc-A-2026', chuB: 'Chu-don-vi-B-2026' };
const NOTES = '/api/v1/lean/notes';
let app, admin, tA, tB, ipSeq = 20;
const call = (method, path, { body, token, key } = {}) => app.inject({
  method, url: path, remoteAddress: `198.51.100.${(ipSeq += 1)}`, ...(body === undefined ? {} : { payload: body }),
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}) },
});
const errOf = (r) => ({ status: r.statusCode, code: r.json().error?.code });
async function login(tenantCode, email, password) {
  const r = await call('POST', '/api/v1/auth/login', { body: { tenantCode, email, password } });
  assert.equal(r.statusCode, 200, r.body);
  return r.json().data.accessToken;
}

before(async () => {
  L.registerLeanRoles();
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app);
  registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS]);
  mountActions(app, L.NOTE_ACTIONS);
  mountOpenApi(app);
  await app.ready();
  if (!url) return;
  tA = await themDonVi(url, 'lean-a'); tB = await themDonVi(url, 'lean-b');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const add = async (id, t, email, pw, role) => admin.query(
    'INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $4, $5, $6, now())', [id, t, email, `User ${id}`, await hashPassword(pw), role]);
  await add(1, tA, 'chu@a.vn', PW.chuA, 'owner');
  await add(2, tA, 'doc@a.vn', PW.docA, L.READER_ROLE);
  await add(3, tB, 'chu@b.vn', PW.chuB, 'owner');
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

test('collection mẫu: một defineEntity sinh CRUD có HTTP; vai đọc chỉ có documents:read', () => {
  const routes = L.NOTE_ACTIONS.filter((a) => a.expose.http).map((a) => `${a.expose.http.method} ${a.expose.http.path}`);
  for (const r of [`GET ${NOTES}`, `GET ${NOTES}/:id`, `POST ${NOTES}`, `PATCH ${NOTES}/:id`, `POST ${NOTES}/:id/archive`]) assert.ok(routes.includes(r), r);
  assert.equal(L.Note.actions.create.idempotency, 'required');
});

test('hành trình: đăng nhập → tạo (Idempotency-Key, gửi lặp không nhân đôi) → đọc → sửa → lưu trữ; dữ liệu nằm trong bảng của đơn vị', { skip }, async () => {
  const tok = await login('lean-a', 'chu@a.vn', PW.chuA);
  const noKey = await call('POST', NOTES, { token: tok, body: { title: 'Thiếu khoá' } });
  assert.deepEqual(errOf(noKey), { status: 400, code: 'VALIDATION_ERROR' }, 'ghi cần Idempotency-Key');
  const bad = await call('POST', NOTES, { token: tok, key: 'lean-k-0000', body: { title: '' } });
  assert.deepEqual(errOf(bad), { status: 400, code: 'VALIDATION_ERROR' }, 'khuôn zod của collection chặn tiêu đề rỗng');
  const c1 = await call('POST', NOTES, { token: tok, key: 'lean-k-0001', body: { title: 'Ghi chú đầu', body: 'Nội dung' } });
  assert.equal(c1.statusCode, 200, c1.body);
  const n = c1.json().data;
  assert.deepEqual({ title: n.title, body: n.body, pinned: n.pinned, archived: n.archived }, { title: 'Ghi chú đầu', body: 'Nội dung', pinned: false, archived: false });
  assert.ok(c1.json().meta.receipt?.evidenceId, 'ghi có biên nhận bằng chứng');
  const again = await call('POST', NOTES, { token: tok, key: 'lean-k-0001', body: { title: 'Ghi chú đầu', body: 'Nội dung' } });
  assert.equal(again.json().data.id, n.id); assert.equal(again.json().meta.idempotency, 'replayed');
  assert.equal((await admin.query('SELECT count(*)::int n FROM lean_note')).rows[0].n, 1, 'gửi lặp không tạo dòng thứ hai');
  const list = await call('GET', `${NOTES}?limit=10`, { token: tok });
  assert.equal(list.statusCode, 200, list.body);
  assert.deepEqual(list.json().data.data.map((r) => r.title), ['Ghi chú đầu']);
  assert.equal((await call('GET', `${NOTES}/${n.id}`, { token: tok })).json().data.title, 'Ghi chú đầu');
  const up = await call('PATCH', `${NOTES}/${n.id}`, { token: tok, key: 'lean-k-0002', body: { pinned: true } });
  assert.equal(up.statusCode, 200, up.body); assert.equal(up.json().data.pinned, true);
  const ar = await call('POST', `${NOTES}/${n.id}/archive`, { token: tok, key: 'lean-k-0003', body: {} });
  assert.equal(ar.statusCode, 200, ar.body); assert.equal(ar.json().data.archived, true);
  const row = (await admin.query('SELECT tenant_id::text t, created_by, pinned, archived_at IS NOT NULL a FROM lean_note WHERE id = $1', [n.id])).rows[0];
  assert.deepEqual(row, { t: tA, created_by: 'user:1', pinned: true, a: true });
});

test('ca âm: khách 401 mọi route; vai đọc thấy nhưng không ghi (403); đơn vị khác không thấy (rỗng / 404); vé đã đăng xuất 401', { skip }, async () => {
  const chu = await login('lean-a', 'chu@a.vn', PW.chuA);
  const n = (await call('POST', NOTES, { token: chu, key: 'lean-k-0101', body: { title: 'Của đơn vị A' } })).json().data;
  // khách
  for (const [m, p, body] of [['GET', NOTES], ['GET', `${NOTES}/${n.id}`], ['POST', NOTES, { title: 'x' }], ['PATCH', `${NOTES}/${n.id}`, { title: 'x' }]]) {
    assert.deepEqual(errOf(await call(m, p, { body, key: 'lean-k-guest1' })), { status: 401, code: 'UNAUTHORIZED' }, `${m} ${p}`);
  }
  // vai đọc (người đã đăng nhập, cùng đơn vị)
  const doc = await login('lean-a', 'doc@a.vn', PW.docA);
  const seen = await call('GET', NOTES, { token: doc });
  assert.equal(seen.statusCode, 200, seen.body);
  assert.ok(seen.json().data.data.some((r) => r.title === 'Của đơn vị A'));
  assert.equal((await call('GET', `${NOTES}/${n.id}`, { token: doc })).statusCode, 200);
  assert.deepEqual(errOf(await call('POST', NOTES, { token: doc, key: 'lean-k-0102', body: { title: 'Không được' } })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('PATCH', `${NOTES}/${n.id}`, { token: doc, key: 'lean-k-0103', body: { title: 'Không được' } })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('POST', `${NOTES}/${n.id}/archive`, { token: doc, key: 'lean-k-0104', body: {} })), { status: 403, code: 'FORBIDDEN' });
  // đơn vị khác (chủ đơn vị B, toàn quyền ở đơn vị mình)
  const chuB = await login('lean-b', 'chu@b.vn', PW.chuB);
  const listB = await call('GET', NOTES, { token: chuB });
  assert.equal(listB.statusCode, 200, listB.body);
  assert.deepEqual(listB.json().data.data, [], 'đơn vị B không thấy bản ghi của A');
  assert.deepEqual(errOf(await call('GET', `${NOTES}/${n.id}`, { token: chuB })), { status: 404, code: 'NOT_FOUND' });
  assert.deepEqual(errOf(await call('PATCH', `${NOTES}/${n.id}`, { token: chuB, key: 'lean-k-0105', body: { title: 'Chiếm' } })), { status: 404, code: 'NOT_FOUND' });
  assert.equal((await admin.query('SELECT title FROM lean_note WHERE id = $1', [n.id])).rows[0].title, 'Của đơn vị A', 'bản ghi của A không đổi');
  // phiên: đăng xuất ⇒ vé cũ hết dùng
  assert.equal((await call('POST', '/api/v1/auth/logout', { token: doc, body: {} })).statusCode, 200);
  assert.deepEqual(errOf(await call('GET', NOTES, { token: doc })), { status: 401, code: 'UNAUTHORIZED' });
});

test('OpenAPI theo người xem: khách không thấy collection; vai đọc thấy GET mà không thấy ghi; chủ thấy đủ', { skip }, async () => {
  const paths = async (token) => {
    const r = await call('GET', '/api/v1/openapi.json', { token });
    assert.equal(r.statusCode, 200, r.body);
    return Object.entries(r.json().paths).filter(([p]) => p.startsWith(NOTES)).flatMap(([p, it]) => Object.keys(it).map((m) => `${m} ${p}`)).sort();
  };
  assert.deepEqual(await paths(undefined), []);
  const doc = await login('lean-a', 'doc@a.vn', PW.docA);
  const d = await paths(doc);
  assert.ok(d.includes(`get ${NOTES}`) && d.includes(`get ${NOTES}/{id}`), d.join(', '));
  for (const w of [`post ${NOTES}`, `patch ${NOTES}/{id}`, `post ${NOTES}/{id}/archive`, `post ${NOTES}/{id}/notes`, `post ${NOTES}/import`]) assert.ok(!d.includes(w), `vai đọc không thấy ghi ${w}: ${d.join(', ')}`);
  // xuất (kể cả xuất nền) theo quyền xuất của danh sách (lõi: quyền đọc), không đổi dữ liệu collection
  const chu = await paths(await login('lean-a', 'chu@a.vn', PW.chuA));
  assert.ok(chu.includes(`post ${NOTES}`) && chu.includes(`patch ${NOTES}/{id}`));
});
