// [2026-12-28 06:14 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB07 — SDK khách (@bizcity/web-shell/api-client) chạy trên HTTP THẬT (Fastify listen, fetch) với collection mẫu
//   examples/lean-notes, Postgres thật, vai ứng dụng oc_app (RLS): đăng nhập → gọi action theo mã với Idempotency-Key (gửi lại cùng khoá không nhân đôi, khác nội dung
//   ⇒ IDEMPOTENCY_CONFLICT) → danh sách phân trang theo con trỏ / listAll → lỗi có kiểu (khách 401, vai đọc ghi FORBIDDEN, mã lạ NOT_FOUND, vé đã đăng xuất 401).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob07_sdk');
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
// [2026-12-28 06:21 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 — OB07_SDK = đường dẫn tới bản api-client đã cài ngoài monorepo (từ tgz) ⇒ cùng bộ test chạy trên gói phát hành
const { createClient, routesFromOpenApi, ApiError, isApiError } = await import(process.env.OB07_SDK ? pathToFileURL(process.env.OB07_SDK).href : '../../web-shell/dist/api-client.js');

const PW = { chu: 'Chu-don-vi-A-2026', doc: 'Nguoi-doc-A-2026' };
let app, admin, base, t;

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
  base = await app.listen({ port: 0, host: '127.0.0.1' });
  if (!url) return;
  t = await themDonVi(url, 'sdk-a');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const add = async (id, email, pw, role) => admin.query(
    'INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $4, $5, $6, now())', [id, t, email, `User ${id}`, await hashPassword(pw), role]);
  await add(1, 'chu@sdk.vn', PW.chu, 'owner');
  await add(2, 'doc@sdk.vn', PW.doc, L.READER_ROLE);
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

const loi = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof ApiError, `ApiError, nhận ${e?.constructor?.name}: ${e?.message}`); return { code: e.code, status: e.status, rid: !!e.requestId }; } assert.fail('phải lỗi'); };

test('routesFromOpenApi: {id} ⇒ :id, đọc không phải ghi; bỏ thao tác không có x-bizcity-action', () => {
  const r = routesFromOpenApi({ paths: {
    '/api/v1/x/{id}': { get: { 'x-bizcity-action': { id: 'x.get', effect: 'read' } }, patch: { 'x-bizcity-action': { id: 'x.update', effect: 'write' } } },
    '/api/v1/raw': { get: {} },
  } });
  assert.deepEqual(r, { 'x.get': { method: 'GET', path: '/api/v1/x/:id', write: false }, 'x.update': { method: 'PATCH', path: '/api/v1/x/:id', write: true } });
});

test('SDK trên HTTP thật: đăng nhập → tạo (Idempotency-Key) → đọc → sửa → danh sách phân trang → lưu trữ → đăng xuất', { skip }, async () => {
  const api = createClient({ base });
  // khách: tài liệu OpenAPI chỉ có action công khai; gọi collection ⇒ NOT_FOUND phía khách (không có tuyến), gọi thẳng tuyến ⇒ 401
  assert.ok((await api.routes())['core.auth.login'], 'khách thấy đăng nhập');
  assert.equal((await api.routes())['lean.note.list'], undefined, 'khách không thấy collection');
  assert.deepEqual(await loi(api.call('lean.note.list', {})), { code: 'NOT_FOUND', status: 0, rid: false });
  const khach = createClient({ base, routes: { 'lean.note.list': { method: 'GET', path: '/api/v1/lean/notes', write: false } } });
  assert.deepEqual(await loi(khach.call('lean.note.list', {})), { code: 'UNAUTHORIZED', status: 401, rid: true });
  assert.deepEqual(await loi(api.login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: 'sai-mat-khau-0000' })), { code: 'UNAUTHORIZED', status: 401, rid: true });

  const me = await api.login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  assert.equal(typeof me.accessToken, 'string'); assert.equal(api.token(), me.accessToken);
  assert.ok((await api.routes())['lean.note.create'], 'sau đăng nhập tuyến tải lại theo người gọi');

  const a = await api.call('lean.note.create', { title: 'Một' }, { idempotencyKey: 'sdk-note-0001' });
  const lai = await api.call('lean.note.create', { title: 'Một' }, { idempotencyKey: 'sdk-note-0001' });
  assert.equal(lai.id, a.id, 'gửi lại cùng khoá ⇒ cùng bản ghi');
  assert.deepEqual(await loi(api.call('lean.note.create', { title: 'Khác' }, { idempotencyKey: 'sdk-note-0001' })), { code: 'IDEMPOTENCY_CONFLICT', status: 409, rid: true });
  for (const title of ['Hai', 'Ba', 'Bốn', 'Năm']) await api.call('lean.note.create', { title });
  assert.equal((await admin.query('SELECT count(*)::int n FROM lean_note WHERE tenant_id = $1', [t])).rows[0].n, 5, 'đúng 5 bản ghi');

  assert.equal((await api.call('lean.note.get', { id: a.id })).title, 'Một');
  assert.equal((await api.call('lean.note.update', { id: a.id, title: 'Một (sửa)' })).title, 'Một (sửa)');

  const p1 = await api.list('lean.note.list', { limit: 2 });
  assert.equal(p1.items.length, 2); assert.ok(p1.nextCursor, 'còn trang sau');
  const p2 = await api.list('lean.note.list', { limit: 2, cursor: p1.nextCursor });
  assert.equal(p2.items.length, 2);
  assert.equal(new Set([...p1.items, ...p2.items].map((r) => r.id)).size, 4, 'hai trang không trùng');
  const all = []; for await (const r of api.listAll('lean.note.list', { limit: 2 })) all.push(r.id);
  assert.equal(all.length, 5); assert.equal(new Set(all).size, 5);

  assert.deepEqual(await loi(api.call('lean.note.get', { id: '999999' })), { code: 'NOT_FOUND', status: 404, rid: true });
  assert.deepEqual(await loi(api.call('lean.note.create', { title: '' })), { code: 'VALIDATION_ERROR', status: 400, rid: true });
  await api.call('lean.note.archive', { id: a.id });

  const cu = api.token();
  await api.logout();
  assert.equal(api.token(), undefined);
  const veCu = createClient({ base, token: cu, routes: { 'lean.note.list': { method: 'GET', path: '/api/v1/lean/notes', write: false } } });
  assert.deepEqual(await loi(veCu.call('lean.note.list', {})), { code: 'UNAUTHORIZED', status: 401, rid: true }, 'vé đã đăng xuất');
});

test('vai đọc: đọc được, ghi bị FORBIDDEN (gọi thẳng tuyến); tuyến ghi không có trong bảng của vai đọc', { skip }, async () => {
  const api = createClient({ base });
  await api.login({ tenantCode: 'sdk-a', email: 'doc@sdk.vn', password: PW.doc });
  const r = await api.routes();
  assert.ok(r['lean.note.list']); assert.equal(r['lean.note.create'], undefined);
  assert.ok((await api.list('lean.note.list', { limit: 10 })).items.length >= 4);
  const ghi = createClient({ base, token: api.token(), routes: { 'lean.note.create': { method: 'POST', path: '/api/v1/lean/notes' } } });
  const e = await loi(ghi.call('lean.note.create', { title: 'Không được' }));
  assert.deepEqual(e, { code: 'FORBIDDEN', status: 403, rid: true });
  assert.ok(isApiError(await ghi.call('lean.note.create', { title: 'x' }).catch((x) => x), 'FORBIDDEN'));
});

// [2026-12-28 06:20 PM Johnny Chu - Chu Hoàng Anh] OB07-R1 — làm mới phiên trong SDK: 401 với vé truy cập hết hạn ⇒ core.auth.refresh (xoay vé) MỘT lần rồi gửi lại
//   cùng Idempotency-Key; nhiều lời gọi cùng lúc chung một lần làm mới; làm mới hỏng ⇒ xoá phiên, lỗi có kiểu; khoá API / không có vé làm mới ⇒ không thử làm mới.
const { signSession } = await import('../dist/core/security/tokens.js');
const hetHan = async (jwt) => {
  const c = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
  return signSession({ sub: c.sub, tid: c.tid, role: c.role, name: c.name, sv: c.sv, ...(c.perms ? { perms: c.perms } : {}), ...(c.ssn ? { ssn: c.ssn } : {}) }, { expiresAtSec: Math.floor(Date.now() / 1000) - 60 });
};
const demFetch = () => {
  const n = { refresh: 0, all: 0 };
  return { n, fetch: async (u, init) => { n.all += 1; if (String(u).endsWith('/api/v1/auth/refresh')) n.refresh += 1; return fetch(u, init); } };
};

test('làm mới phiên: vé hết hạn ⇒ một lần refresh (xoay) rồi gửi lại; đăng xuất rồi thì vé làm mới cũ bị từ chối', { skip }, async () => {
  const goc = createClient({ base });
  const s = await goc.login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  assert.match(s.refreshToken, /./, 'mặc định giữ vé làm mới ở thân (body)');
  const phien = [];
  const { n, fetch: f } = demFetch();
  const api = createClient({ base, fetch: f, token: await hetHan(s.accessToken), refreshToken: s.refreshToken, onSession: (x) => phien.push(x) });
  const rows = (await api.list('lean.note.list', { limit: 2 })).items;
  assert.equal(rows.length, 2);
  assert.equal(n.refresh, 1, 'đúng một lần làm mới');
  assert.equal(phien.length, 1); assert.notEqual(phien[0].refreshToken, s.refreshToken, 'vé làm mới đã xoay');
  assert.equal(api.token(), phien[0].accessToken);
  // ADR-0027: vé vừa được thay còn đổi được trong khoảng cho phép, trừ khi đã đăng xuất (dùng lại quá hạn: auth-refresh-grace.test.mjs)
  await api.logout();
  const cu = createClient({ base, token: await hetHan(s.accessToken), refreshToken: s.refreshToken });
  const e = await loi(cu.call('lean.note.list', {}));
  assert.deepEqual(e, { code: 'UNAUTHORIZED', status: 401, rid: true });
  assert.equal(cu.token(), undefined, 'làm mới hỏng ⇒ xoá phiên');
});

// ADR-0027: hai máy khách giữ chung một vé làm mới (hai cửa sổ, vé ở thân)
test('vé làm mới vừa bị máy khách khác đổi: nhận vé truy cập, BỎ vé cũ, hết hạn thì 401; máy khách kia không bị đăng xuất', { skip }, async () => {
  const s = await createClient({ base }).login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  const ro = { 'lean.note.list': { method: 'GET', path: '/api/v1/lean/notes', write: false } };
  const phien = [], dem = demFetch();
  const a = createClient({ base, token: s.accessToken, refreshToken: s.refreshToken, routes: ro });
  const b = createClient({ base, fetch: dem.fetch, token: s.accessToken, refreshToken: s.refreshToken, routes: ro, onSession: (x) => phien.push(x) });
  assert.match((await a.refresh()).refreshToken, /./);
  const r = await b.refresh();
  assert.deepEqual(Object.keys(r), ['accessToken'], 'refresh() không trả vé cũ');
  assert.equal(phien.length, 1); assert.equal(phien[0].refreshToken, undefined); assert.equal(phien[0].refreshExpiresAt, undefined);
  assert.ok((await b.list('lean.note.list', { limit: 1 })).items.length >= 1, 'dùng tiếp bằng vé truy cập');
  // vé truy cập hết hiệu lực: b không còn vé làm mới nào để gửi
  const c = createClient({ base, fetch: dem.fetch, token: await hetHan(phien[0].accessToken), refreshToken: phien[0].refreshToken, routes: ro });
  assert.deepEqual(await loi(c.call('lean.note.list', {})), { code: 'UNAUTHORIZED', status: 401, rid: true });
  assert.equal(dem.n.refresh, 1, 'không gửi lại vé cũ');
  await a.refresh();
  assert.ok((await a.list('lean.note.list', { limit: 1 })).items.length >= 1, 'máy khách kia làm mới tiếp được');
});

test('nhiều lời gọi cùng lúc với vé hết hạn ⇒ chung MỘT lần làm mới; ghi gửi lại cùng khoá không nhân đôi', { skip }, async () => {
  const s = await createClient({ base }).login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  const { n, fetch: f } = demFetch();
  const api = createClient({ base, fetch: f, token: await hetHan(s.accessToken), refreshToken: s.refreshToken });
  await api.routes(); // tuyến tải bằng vé hết hạn ⇒ khách (OpenAPI công khai); lời gọi ghi dùng mã lạ ⇒ tải lại sau làm mới
  const truoc = (await admin.query('SELECT count(*)::int n FROM lean_note WHERE tenant_id = $1', [t])).rows[0].n;
  const api2Routes = { 'lean.note.list': { method: 'GET', path: '/api/v1/lean/notes', write: false }, 'lean.note.create': { method: 'POST', path: '/api/v1/lean/notes' } };
  const api2 = createClient({ base, fetch: f, token: await hetHan(s.accessToken), refreshToken: s.refreshToken, routes: api2Routes });
  const r = await Promise.all([
    ...Array.from({ length: 5 }, () => api2.list('lean.note.list', { limit: 1 })),
    api2.call('lean.note.create', { title: 'Song song' }, { idempotencyKey: 'sdk-par-0001' }),
  ]);
  assert.equal(r.length, 6);
  assert.equal(n.refresh, 1, 'không có cơn bão làm mới: 6 lời gọi 401 ⇒ 1 lần refresh');
  assert.equal((await admin.query('SELECT count(*)::int n FROM lean_note WHERE tenant_id = $1', [t])).rows[0].n, truoc + 1, 'ghi gửi lại một lần');
  // đường phản ứng: vé exp còn hạn nhưng máy chủ từ chối ⇒ 6 lời gọi cùng nhận 401 ⇒ vẫn MỘT lần làm mới
  const s2 = await createClient({ base }).login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  const [h, b, sig] = s2.accessToken.split('.');
  const d2 = demFetch();
  const api3 = createClient({ base, fetch: d2.fetch, token: `${h}.${b}.${sig.slice(0, -4)}AAAA`, refreshToken: s2.refreshToken, routes: api2Routes });
  await Promise.all([...Array.from({ length: 5 }, () => api3.list('lean.note.list', { limit: 1 })), api3.call('lean.note.create', { title: 'Song song 2' }, { idempotencyKey: 'sdk-par-0002' })]);
  assert.equal(d2.n.refresh, 1, '6 lời gọi 401 cùng lúc ⇒ 1 lần refresh');
  assert.equal((await admin.query('SELECT count(*)::int n FROM lean_note WHERE tenant_id = $1', [t])).rows[0].n, truoc + 2);
});

test('khoá API / không có vé làm mới: 401 trả thẳng, không gọi refresh; làm mới bằng vé rác ⇒ UNAUTHORIZED, onSession(null)', { skip }, async () => {
  const { n, fetch: f } = demFetch();
  const ro = { 'lean.note.list': { method: 'GET', path: '/api/v1/lean/notes', write: false } };
  const khongVe = createClient({ base, fetch: f, token: 'khong-phai-ve', routes: ro });
  assert.deepEqual(await loi(khongVe.call('lean.note.list', {})), { code: 'UNAUTHORIZED', status: 401, rid: true });
  assert.equal(n.refresh, 0);
  const s = await createClient({ base }).login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  const phien = [];
  const rac = createClient({ base, fetch: f, token: await hetHan(s.accessToken), refreshToken: 'a'.repeat(43), routes: ro, onSession: (x) => phien.push(x) });
  assert.deepEqual(await loi(rac.call('lean.note.list', {})), { code: 'UNAUTHORIZED', status: 401, rid: true });
  assert.equal(n.refresh, 1); assert.deepEqual(phien, [null]); assert.equal(rac.token(), undefined);
  assert.equal(n.all, 2, 'vé hết hạn ⇒ làm mới trước khi gọi; làm mới hỏng ⇒ không gửi lời gọi');
});

test('401 với vé chưa hết hạn theo exp (máy chủ từ chối) ⇒ làm mới rồi gửi lại đúng một lần', { skip }, async () => {
  const s = await createClient({ base }).login({ tenantCode: 'sdk-a', email: 'chu@sdk.vn', password: PW.chu });
  const [h, b, sig] = s.accessToken.split('.');
  const hong = `${h}.${b}.${sig.slice(0, -4)}AAAA`; // exp còn hạn, chữ ký sai ⇒ 401 ở máy chủ
  const { n, fetch: f } = demFetch();
  const api = createClient({ base, fetch: f, token: hong, refreshToken: s.refreshToken, routes: { 'lean.note.list': { method: 'GET', path: '/api/v1/lean/notes', write: false } } });
  assert.ok((await api.list('lean.note.list', { limit: 1 })).items.length >= 1);
  assert.equal(n.refresh, 1); assert.equal(n.all, 3, 'list 401 ⇒ refresh ⇒ list');
});
