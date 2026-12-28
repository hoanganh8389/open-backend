// [2026-12-28 11:40 PM Johnny Chu - Chu Hoàng Anh] OB-L2-G2 — đếm bản ghi của danh sách collection (console #1100): Postgres thật, vai oc_app (không superuser, RLS hiệu lực),
//   Fastify thật. Hai đơn vị ⇒ mỗi bên chỉ thấy số của mình (exact và estimate); thiếu quyền đọc ⇒ 403; count=estimate trên bảng lớn trả ước lượng (totalExact false);
//   count=exact dừng ở trần (totalCapped); hết giờ chờ ⇒ ước lượng và giao dịch vẫn dùng được; tham số count có trong OpenAPI. Trước đây: count=estimate ⇒ 400, exact không trần.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob_l2_g2_count');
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
const { registerRoles } = await import('../dist/core/roles.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { mountOpenApi } = await import('../dist/core/openapi.js');
const { listEngine, LIST_COUNT_LIMITS } = await import('../dist/core/list.js');
const { db } = await import('../dist/db/client.js');
const { sql } = await import('kysely');
const L = await import('../../../examples/lean-notes/module.mjs');

const PW = 'Dem-ban-ghi-G2-2026';
const BIG = LIST_COUNT_LIMITS.exactCap + 5;
let app, admin, tA, tB, tC;
const tok = {};
let ip = 0;
const get = (path, who) => app.inject({ method: 'GET', url: path, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });

before(async () => {
  if (!url) return;
  L.registerLeanRoles();
  registerRoles('g2', [{ key: 'g2_bao_cao', label: 'Chỉ báo cáo', permissions: ['reports:read'] }]);
  tA = await themDonVi(url, 'g2-a'); tB = await themDonVi(url, 'g2-b'); tC = await themDonVi(url, 'g2-c');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const hash = await hashPassword(PW);
  const add = (id, t, email, role) => admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t, email, hash, role]);
  await add(1, tA, 'chu@a.vn', 'owner'); await add(2, tB, 'chu@b.vn', 'owner'); await add(3, tA, 'bc@a.vn', 'g2_bao_cao'); await add(4, tC, 'chu@c.vn', 'owner');
  const notes = (t, n) => admin.query("INSERT INTO lean_note (tenant_id, title, created_by) SELECT $1, 'n' || g, 'user:seed' FROM generate_series(1, $2) g", [t, n]);
  await notes(tA, 7); await notes(tB, 3); await notes(tC, BIG);
  await admin.query("UPDATE lean_note SET archived_at = now() WHERE tenant_id = $1 AND title = 'n1'", [tA]); // lưu trữ ⇒ không đếm (cùng bộ lọc mặc định của trang)
  await admin.query('ANALYZE lean_note');
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...L.NOTE_ACTIONS]);
  mountOpenApi(app);
  await app.ready();
  for (const [who, code, email] of [['a', 'g2-a', 'chu@a.vn'], ['b', 'g2-b', 'chu@b.vn'], ['bc', 'g2-a', 'bc@a.vn'], ['c', 'g2-c', 'chu@c.vn']]) {
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', remoteAddress: `198.51.100.${(ip += 1)}`, payload: { tenantCode: code, email, password: PW, refreshTransport: 'body' } });
    assert.equal(r.statusCode, 200, r.body);
    tok[who] = r.json().data.accessToken;
  }
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

test('mỗi đơn vị chỉ đếm bản ghi của mình (exact và estimate), trang nhỏ vẫn đếm đủ, thiếu quyền đọc ⇒ 403', { skip }, async () => {
  const meta = async (who, qs) => { const r = await get(`/api/v1/lean/notes?${qs}`, who); assert.equal(r.statusCode, 200, r.body); return r.json().data?.meta ?? r.json().meta; };
  for (const mode of ['exact', 'estimate']) {
    const a = await meta('a', `count=${mode}&limit=2`);
    assert.equal(a.total, 6, `${mode}: A thấy 6 (7 trừ 1 lưu trữ), không thấy B / C`);
    assert.equal(a.totalExact, true, `${mode}: bảng nhỏ ⇒ số đúng`);
    assert.equal(a.totalCapped, undefined);
    assert.ok(a.nextCursor, 'limit 2 vẫn có trang sau');
    const b = await meta('b', `count=${mode}`);
    assert.equal(b.total, 3, `${mode}: B thấy 3`);
  }
  assert.equal((await meta('a', 'count=exact&q=n2')).total, 1, 'cùng bộ lọc q của trang');
  assert.equal((await meta('a', 'count=none')).total, undefined, 'none ⇒ không đếm');
  assert.equal((await meta('a', '')).total, undefined, 'mặc định không đếm (không tốn gì)');
  const denied = await get('/api/v1/lean/notes?count=exact', 'bc');
  assert.equal(denied.statusCode, 403, denied.body);
  assert.equal((await get('/api/v1/lean/notes?count=exact')).statusCode, 401, 'không vé ⇒ 401');
  const bad = await get('/api/v1/lean/notes?count=all', 'a');
  assert.equal(bad.statusCode, 400, bad.body);
});

test('bảng lớn: estimate là ước lượng, exact dừng ở trần, hết giờ ⇒ ước lượng, giao dịch còn dùng được', { skip, timeout: 120_000 }, async () => {
  const r = await get('/api/v1/lean/notes?count=estimate&limit=1', 'c');
  assert.equal(r.statusCode, 200, r.body);
  const est = r.json().data?.meta ?? r.json().meta;
  assert.equal(est.totalExact, false, 'ước lượng của bộ lập kế hoạch');
  assert.ok(est.total > LIST_COUNT_LIMITS.estimateExactBelow, `ước lượng ${est.total} cỡ bảng lớn`);
  const ex = (await get('/api/v1/lean/notes?count=exact&limit=1', 'c')).json();
  const m = ex.data?.meta ?? ex.meta;
  assert.equal(m.total, LIST_COUNT_LIMITS.exactCap, 'đếm thật dừng ở trần');
  assert.equal(m.totalCapped, true); assert.equal(m.totalExact, false);
  // hết giờ chờ: cùng đơn vị (RLS qua bizcity.tenant_id), giờ chờ 1 ms trên 100 000+ dòng ⇒ quay về ước lượng; giao dịch không hỏng
  await db.transaction().execute(async (tx) => {
    await sql`SELECT set_config('bizcity.tenant_id', ${String(tC)}, true)`.execute(tx);
    const before = (await sql`SELECT current_setting('statement_timeout') AS v`.execute(tx)).rows[0].v;
    const page = await listEngine.run(tx, String(tC), L.Note.listDef, { count: 'exact', limit: 1 }, {}, undefined, { countTimeoutMs: 1 });
    assert.equal(page.meta.totalExact, false, 'hết giờ ⇒ ước lượng');
    assert.ok(page.meta.total > LIST_COUNT_LIMITS.estimateExactBelow);
    assert.equal((await sql`SELECT current_setting('statement_timeout') AS v`.execute(tx)).rows[0].v, before, 'statement_timeout trả lại như cũ');
    assert.equal((await sql`SELECT count(*)::int AS n FROM lean_note WHERE tenant_id = ${tB}`.execute(tx)).rows[0].n, 0, 'giao dịch vẫn chạy; RLS vẫn che B');
  });
});

test('OpenAPI: action danh sách khai tham số count (none | exact | estimate) và q / sort / cursor / limit / sums', { skip }, async () => {
  const r = await get('/api/v1/openapi.json', 'a');
  assert.equal(r.statusCode, 200);
  const op = r.json().paths['/api/v1/lean/notes'].get;
  const p = Object.fromEntries(op.parameters.map((x) => [x.name, x]));
  assert.deepEqual(p.count.schema.enum, ['none', 'exact', 'estimate']);
  assert.match(p.count.description, /100000 rows/);
  for (const n of ['q', 'sort', 'cursor', 'limit', 'sums']) assert.ok(p[n], `tham số ${n}`);
});

// [2026-12-29 03:06 AM Johnny Chu - Chu Hoàng Anh] OB-L2-G2 — SEC-1: phép đếm ghép bảng nguồn bằng sql.table, không sql.raw. Tên chèn SQL bị từ chối trước khi có câu SQL nào;
//   định danh viết hoa vẫn là cùng bảng (Postgres hạ chữ thường định danh không nháy, sql.table nhận bản viết thường).
test('đếm: nguồn chèn SQL bị từ chối (exact và estimate); định danh viết hoa vẫn đếm đúng bảng', { skip }, async () => {
  await db.transaction().execute(async (tx) => {
    await sql`SELECT set_config('bizcity.tenant_id', ${String(tA)}, true)`.execute(tx);
    const base = (await listEngine.run(tx, String(tA), L.Note.listDef, { count: 'exact', limit: 1 })).meta.total;
    for (const count of ['exact', 'estimate']) {
      for (const from of ['lean_note; DROP TABLE users', 'lean_note WHERE true --', '(SELECT 1) x']) {
        await assert.rejects(listEngine.run(tx, String(tA), { ...L.Note.listDef, from }, { count, limit: 1 }), /định danh SQL/, `${count} · ${from}`);
      }
    }
    assert.equal((await sql`SELECT count(*)::int AS n FROM users`.execute(tx)).rows.length, 1, 'bảng users còn nguyên');
    const upper = await listEngine.run(tx, String(tA), { ...L.Note.listDef, from: 'LEAN_NOTE' }, { count: 'exact', limit: 1 });
    assert.equal(upper.meta.total, base, 'LEAN_NOTE = lean_note như định danh không nháy');
  });
});
