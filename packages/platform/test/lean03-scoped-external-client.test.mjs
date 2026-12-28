// [2026-12-29 02:41 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN03 — cổng M2 LEAN-03: CRUD có xác thực từ khách JS/TS có kiểu, chạy NGOÀI kho (gói đã đóng, npm thường),
//   dưới VAI GIỚI HẠN, khách không giữ bí mật quản trị. Máy chủ Fastify thật + Postgres thật dưới oc_app (RLS đóng khi thiếu đơn vị).
//   Người ghi (lean03_writer: documents:read + documents:write) tạo / đọc / sửa / lưu trữ ghi chú; bị chặn ở action quản trị (vai, khoá API,
//   tự gán vai owner), không thấy ghi chú của đơn vị khác. Người đọc (lean_reader) đọc được, ghi bị 403. Tiến trình khách chạy với môi trường
//   tối thiểu (không JWT_SECRET / DATABASE_URL); gói cài không đọc các biến đó. Mọi lần bị chặn để lại CSDL nguyên vẹn.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const SHELL_PKG = path.join(REPO, 'packages', 'web-shell');

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_lean03_scoped');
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
const { ROLE_ACTIONS } = await import('../dist/core/role-actions.js');
const { API_KEY_ACTIONS } = await import('../dist/core/api-key-actions.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { mountOpenApi } = await import('../dist/core/openapi.js');
const { registerRoles } = await import('../dist/core/roles.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const WRITER = 'lean03_writer';
const PW = { w: 'Ghi-chu-gioi-han-2026', r: 'Chi-doc-ghi-chu-2026' };
let app, admin, base, tA, tB, noteB, dir, pkgDir;

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'lean03-'));
  assert.equal(path.resolve(dir).toLowerCase().startsWith(path.resolve(REPO).toLowerCase()), false, 'thư mục tạm phải ngoài kho');
  await run('pnpm', ['pack', '--pack-destination', dir], { cwd: SHELL_PKG, shell: process.platform === 'win32' });
  const tarball = readdirSync(dir).find((f) => f.endsWith('.tgz'));
  pkgDir = path.join(dir, 'app'); mkdirSync(pkgDir);
  writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'lean03-outside', private: true, type: 'module' }));
  await run('npm', ['install', path.join(dir, tarball), '--no-audit', '--no-fund', '--ignore-scripts', '--no-package-lock', '--offline'], { cwd: pkgDir, shell: process.platform === 'win32' });
  writeFileSync(path.join(pkgDir, 'client.mjs'), CLIENT);

  L.registerLeanRoles();
  registerRoles('lean03', [{ key: WRITER, label: 'Notes writer', permissions: ['documents:read', 'documents:write'] }]);
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...ROLE_ACTIONS, ...API_KEY_ACTIONS]);
  mountActions(app, L.NOTE_ACTIONS);
  mountOpenApi(app);
  base = await app.listen({ port: 0, host: '127.0.0.1' });
  if (!url) return;
  tA = await themDonVi(url, 'l3-a'); tB = await themDonVi(url, 'l3-b');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const add = async (id, t, email, pw, role) => admin.query(
    'INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t, email, await hashPassword(pw), role]);
  await add(2, tA, 'ghi@l3.vn', PW.w, WRITER);
  await add(3, tA, 'doc@l3.vn', PW.r, L.READER_ROLE);
  noteB = (await admin.query("INSERT INTO lean_note (tenant_id, title, created_by) VALUES ($1, 'Của đơn vị B', 'user:9') RETURNING id::text", [tB])).rows[0].id;
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); if (dir) rmSync(dir, { recursive: true, force: true }); });

// Chạy trong thư mục ngoài kho, chỉ import theo TÊN GÓI; chỉ biết địa chỉ máy chủ + email / mật khẩu của người dùng.
const CLIENT = `
import { createClient, isApiError } from '@bizcity/web-shell/api-client';
const { BASE, NOTE_B } = process.env;
const out = { env: ['JWT_SECRET', 'DATABASE_URL', 'TEST_DATABASE_URL', 'DB_SET_ROLE', 'BIZCITY_API_KEY'].filter((k) => k in process.env) };
const code = async (p) => { try { await p; return 'OK'; } catch (e) { return isApiError(e) ? e.code + ':' + e.status : 'LOI:' + e?.message; } };
const w = createClient({ base: BASE });
await w.login({ tenantCode: 'l3-a', email: 'ghi@l3.vn', password: process.env.PW_W });
const n = await w.call('lean.note.create', { title: 'Vai giới hạn' }, { idempotencyKey: 'lean03-note-0001' });
out.crud = [n.title, (await w.call('lean.note.get', { id: n.id })).title, (await w.call('lean.note.update', { id: n.id, title: 'Đã sửa' })).title];
out.listed = (await w.list('lean.note.list', { limit: 50 })).items.map((x) => x.title);
await w.call('lean.note.archive', { id: n.id });
out.id = n.id;
out.otherTenant = await code(w.call('lean.note.get', { id: NOTE_B }));
out.otherTenantUpdate = await code(w.call('lean.note.update', { id: NOTE_B, title: 'Xâm nhập' }));
out.rolesList = await code(w.call('core.roles.list', {}));
out.apiKey = await code(w.call('core.api-key.create', { name: 'leo-thang', scopes: ['documents:read'] }, { idempotencyKey: 'lean03-key-0001' }));
out.selfOwner = await code(w.call('core.roles.assign', { id: '2', role: 'owner', reason: 'leo thang' }, { idempotencyKey: 'lean03-assign-0001' }));
// cùng vé, gọi THẲNG tuyến HTTP (bỏ qua bảng tuyến của SDK) ⇒ máy chủ tự chặn
const raw = async (method, p, body, key) => (await fetch(BASE + p, { method, headers: { authorization: 'Bearer ' + w.token(), 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).status;
out.raw = [await raw('GET', '/api/v1/roles'), await raw('POST', '/api/v1/api-keys', { name: 'leo-thang' }, 'lean03-key-0002'),
  await raw('POST', '/api/v1/users/2/roles', { role: 'owner', reason: 'leo thang' }, 'lean03-assign-0002')];
const r = createClient({ base: BASE });
await r.login({ tenantCode: 'l3-a', email: 'doc@l3.vn', password: process.env.PW_R });
out.readerList = (await r.list('lean.note.list', { limit: 50 })).items.length;
out.readerCreate = await code(r.call('lean.note.create', { title: 'Không được' }, { idempotencyKey: 'lean03-note-0002' }));
out.readerArchive = await code(r.call('lean.note.archive', { id: n.id }));
const R = JSON.parse(process.env.ROUTES);
const rawR = async (id, params, body, key) => { const h = R[id]; const p = h.path.replace(/:(\\w+)/g, (_, k) => params[k]);
  return (await fetch(BASE + p, { method: h.method, headers: { authorization: 'Bearer ' + r.token(), 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).status; };
out.readerRaw = [await rawR('lean.note.create', {}, { title: 'Không được' }, 'lean03-note-0003'), await rawR('lean.note.update', { id: n.id }, { title: 'Không được' }, 'lean03-note-0004'), await rawR('lean.note.archive', { id: n.id }, {}, 'lean03-note-0005')];
console.log(JSON.stringify(out));
`;

test('gói cài không đọc bí mật quản trị của máy chủ (JWT_SECRET / DATABASE_URL / khoá API)', () => {
  const installed = path.join(pkgDir, 'node_modules', '@bizcity', 'web-shell', 'dist');
  const hits = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js') && /JWT_SECRET|DATABASE_URL|BIZCITY_API_KEY|DB_SET_ROLE/.test(readFileSync(p, 'utf8'))) hits.push(path.relative(installed, p)); } };
  walk(installed);
  assert.deepEqual(hits, []);
});

test('LEAN-03: khách ngoài kho, vai giới hạn ⇒ CRUD được; quản trị / đơn vị khác / vai chỉ đọc bị chặn; CSDL nguyên vẹn', { skip }, async () => {
  // môi trường tối thiểu: không truyền process.env của máy chủ / test
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? '', BASE: base, NOTE_B: noteB, PW_W: PW.w, PW_R: PW.r,
    ROUTES: JSON.stringify(Object.fromEntries(L.NOTE_ACTIONS.map((a) => [a.id, a.expose.http]))) };
  const { stdout } = await run(process.execPath, ['client.mjs'], { cwd: pkgDir, env });
  const out = JSON.parse(stdout.trim().split('\n').pop());
  assert.deepEqual(out.env, [], 'khách không có biến bí mật của máy chủ');
  assert.deepEqual(out.crud, ['Vai giới hạn', 'Vai giới hạn', 'Đã sửa']);
  assert.deepEqual(out.listed, ['Đã sửa'], 'danh sách chỉ có ghi chú của đơn vị mình');
  assert.equal(out.otherTenant, 'NOT_FOUND:404', 'ghi chú đơn vị khác không thấy');
  assert.equal(out.otherTenantUpdate, 'NOT_FOUND:404', 'không sửa được ghi chú đơn vị khác');
  // lớp 1: OpenAPI theo người gọi không liệt kê action quản trị ⇒ SDK báo không có (không gửi yêu cầu)
  assert.deepEqual([out.rolesList, out.apiKey, out.selfOwner], ['NOT_FOUND:0', 'NOT_FOUND:0', 'NOT_FOUND:0'], 'action quản trị không hiện với vai giới hạn');
  // lớp 2: gọi thẳng tuyến bằng cùng vé ⇒ máy chủ chặn 403 (xem vai, tự cấp khoá API, tự gán vai owner)
  assert.deepEqual(out.raw, [403, 403, 403], 'máy chủ chặn, không chỉ ẩn');
  assert.equal(out.readerList, 0, 'người đọc thấy danh sách (ghi chú đã lưu trữ không hiện)');
  assert.deepEqual([out.readerCreate, out.readerArchive], ['NOT_FOUND:0', 'NOT_FOUND:0'], 'action ghi không hiện với vai chỉ đọc');
  assert.deepEqual(out.readerRaw, [403, 403, 403], 'gọi thẳng tuyến ghi ⇒ máy chủ chặn');
  // CSDL thật: chỉ một ghi chú mới của đơn vị A (đã lưu trữ), ghi chú đơn vị B nguyên vẹn, không khoá API, không gán vai
  const notes = (await admin.query('SELECT tenant_id::text t, title, archived_at IS NOT NULL a, created_by FROM lean_note ORDER BY id')).rows;
  assert.deepEqual(notes, [{ t: String(tB), title: 'Của đơn vị B', a: false, created_by: 'user:9' }, { t: String(tA), title: 'Đã sửa', a: true, created_by: 'user:2' }]);
  assert.equal((await admin.query('SELECT count(*)::int n FROM api_keys')).rows[0].n, 0);
  assert.equal((await admin.query('SELECT count(*)::int n FROM user_role_assignments')).rows[0].n, 0);
  assert.deepEqual((await admin.query('SELECT id::int id, role FROM users ORDER BY id')).rows, [{ id: 2, role: WRITER }, { id: 3, role: L.READER_ROLE }]);
});
