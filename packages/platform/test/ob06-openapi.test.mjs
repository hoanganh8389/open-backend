// [2026-12-28 05:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — OpenAPI 3.1 sinh từ action (OB06-R2) trên Postgres thật + Fastify thật (inject):
//   khuôn tài liệu hợp lệ (cấu trúc 3.1), action đã biết có đủ khuôn zod → JSON Schema (path / query / body / Idempotency-Key / phản hồi),
//   khách chỉ thấy action công khai, người có quyền mới thấy action cần quyền, SIGNED_IN chỉ cho người dùng, tất định (hai lần, hai thứ tự đăng ký ⇒ cùng tài liệu).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import pg from 'pg';
import { csdlMoi, themDonVi, nguoi, skip } from './_csdl.mjs';

process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob06_openapi');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { defineAction, mountActions, runAction, SIGNED_IN } = await import('../dist/core/actions.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext, withRequestContext } = await import('../dist/core/request-context.js');
const { signSession } = await import('../dist/core/security/tokens.js');
const O = await import('../dist/core/openapi.js');
const { db } = await import('../dist/db/client.js');

const out = z.object({ id: z.string() });
const xem = defineAction({
  id: 'thu.phieu.xem', title: 'Xem phiếu', permission: 'documents:read', effect: 'read', idempotency: 'natural', tags: ['Phiếu'],
  input: z.object({ id: z.string().describe('Mã phiếu'), chiTiet: z.boolean().optional() }), output: z.object({ id: z.string(), tong: z.number() }),
  expose: { http: { method: 'GET', path: '/api/v1/thu/phieu/:id' } }, async handler(_c, i) { return { id: i.id, tong: 1 }; },
});
const tao = defineAction({
  id: 'thu.phieu.tao', title: 'Tạo phiếu', permission: 'documents:write', effect: 'write', idempotency: 'required', sideEffects: ['documents'], dryRun: true, tags: ['Phiếu'],
  input: z.object({ ten: z.string().min(1), soLuong: z.number().int().default(1) }), output: out,
  expose: { http: { method: 'POST', path: '/api/v1/thu/phieu', status: 201 } }, async handler(_c, i) { return { id: i.ten }; },
});
const congKhai = defineAction({
  id: 'thu.trang.xem', title: 'Trang công khai', permission: 'public', effect: 'read', idempotency: 'natural',
  input: z.object({ q: z.string().optional() }), output: out, expose: { http: { method: 'GET', path: '/api/v1/thu/trang' } }, async handler() { return { id: 'x' }; },
});
const cuaToi = defineAction({
  id: 'thu.ban.xem', title: 'Bàn của tôi', permission: SIGNED_IN, effect: 'read', idempotency: 'natural',
  input: z.object({}), output: out, expose: { http: { method: 'GET', path: '/api/v1/thu/ban' } }, async handler() { return { id: 'b' }; },
});
const khongHttp = defineAction({
  id: 'thu.noi-bo.chay', title: 'Không có HTTP', permission: 'public', effect: 'read', idempotency: 'natural',
  input: z.object({}), output: out, expose: {}, async handler() { return { id: 'n' }; },
});
const DEFS = [xem, tao, congKhai, cuaToi, khongHttp];

let app, tA, token;
before(async () => {
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app);
  registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, DEFS);
  O.mountOpenApi(app);
  await app.ready();
  if (!url) return;
  tA = await themDonVi(url, 'oa-a');
});
after(async () => { await app?.close(); await db.destroy(); });

const toanQuyen = { can: () => true, signedIn: true };

/** Kiểm cấu trúc OpenAPI 3.1 tối thiểu (không thêm phụ thuộc trình kiểm). */
function hopLe31(doc) {
  assert.equal(doc.openapi, '3.1.0');
  assert.equal(typeof doc.info?.title, 'string'); assert.equal(typeof doc.info?.version, 'string');
  assert.equal(typeof doc.paths, 'object');
  const ops = [];
  for (const [p, item] of Object.entries(doc.paths)) {
    assert.ok(p.startsWith('/'), p); assert.ok(!p.includes(':'), `đường dẫn dạng {x}: ${p}`);
    const inPath = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
    for (const [m, op] of Object.entries(item)) {
      assert.ok(['get', 'post', 'put', 'patch', 'delete'].includes(m), m);
      assert.equal(typeof op.operationId, 'string'); ops.push(op.operationId);
      assert.ok(op.responses && Object.keys(op.responses).length, `${op.operationId} có responses`);
      for (const r of Object.values(op.responses)) assert.equal(typeof r.description, 'string');
      const pp = (op.parameters ?? []).filter((x) => x.in === 'path').map((x) => x.name).sort();
      assert.deepEqual(pp, [...inPath].sort(), `${op.operationId}: tham số đường dẫn khớp mẫu`);
      for (const x of op.parameters ?? []) { assert.ok(['path', 'query', 'header'].includes(x.in)); if (x.in === 'path') assert.equal(x.required, true); assert.ok(x.schema); }
      for (const s of op.security ?? []) for (const k of Object.keys(s)) assert.ok(doc.components.securitySchemes[k], `securityScheme ${k}`);
    }
  }
  assert.equal(new Set(ops).size, ops.length, 'operationId không trùng');
  assert.ok(!JSON.stringify(doc).includes('"$ref":"#"'), 'không có $ref vòng về gốc');
  for (const m of JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)) assert.ok(doc.components.schemas[m[1]], `$ref ${m[1]}`);
}

test('buildOpenApi: tài liệu 3.1 hợp lệ; action có HTTP mới vào; khuôn zod → path / query / body / header / phản hồi', () => {
  const doc = O.buildOpenApi(DEFS, { ...toanQuyen, version: '9.9.9' });
  hopLe31(doc);
  assert.equal(doc.info.version, '9.9.9');
  assert.deepEqual(Object.keys(doc.paths), ['/api/v1/thu/ban', '/api/v1/thu/phieu', '/api/v1/thu/phieu/{id}', '/api/v1/thu/trang']);
  assert.ok(!JSON.stringify(doc).includes('thu.noi-bo.chay'), 'action không có HTTP không vào tài liệu');
  const g = doc.paths['/api/v1/thu/phieu/{id}'].get;
  assert.equal(g.operationId, 'thu.phieu.xem');
  assert.deepEqual(g.tags, ['Phiếu']);
  assert.deepEqual(g.parameters.map((x) => [x.in, x.name, x.required]), [['path', 'id', true], ['query', 'chiTiet', false]]);
  assert.equal(g.parameters[0].description, 'Mã phiếu');
  assert.deepEqual(g.parameters[1].schema, { type: 'boolean' });
  assert.equal(g.requestBody, undefined);
  assert.deepEqual(g.responses['200'].content['application/json'].schema.properties.data.required.sort(), ['id', 'tong']);
  assert.deepEqual(g.security, [{ bearerAuth: [] }, { apiKey: [] }]);
  assert.deepEqual(g['x-bizcity-action'], { id: 'thu.phieu.xem', permission: 'documents:read', effect: 'read', idempotency: 'natural' });
  const p = doc.paths['/api/v1/thu/phieu'].post;
  assert.ok(p.responses['201'], 'status 201 theo expose.http.status');
  assert.equal(p.responses.default.content['application/json'].schema.$ref, '#/components/schemas/Error');
  const body = p.requestBody.content['application/json'].schema;
  assert.equal(p.requestBody.required, true);
  assert.deepEqual(body.required, ['ten'], 'trường có mặc định không bắt buộc (phía vào)');
  assert.equal(body.properties.ten.minLength, 1);
  assert.equal(body.properties.soLuong.type, 'integer');
  const idem = p.parameters.find((x) => x.name === 'Idempotency-Key');
  assert.deepEqual([idem.in, idem.required, idem.schema.minLength, idem.schema.maxLength], ['header', true, 8, 128]);
  assert.ok(p.parameters.some((x) => x.in === 'query' && x.name === 'dryRun'));
  assert.deepEqual(doc.paths['/api/v1/thu/trang'].get.security, [], 'công khai: không cần xác thực');
  assert.ok(doc.components.schemas.Error.properties.error.properties.code.enum.includes('VALIDATION_ERROR'));
  assert.deepEqual(doc.tags, [{ name: 'Phiếu' }]);
});

test('lọc theo người xem: khách chỉ thấy công khai; quyền nào thấy action đó; SIGNED_IN chỉ cho người dùng đăng nhập', () => {
  const paths = (v) => Object.entries(O.buildOpenApi(DEFS, v).paths).flatMap(([p, it]) => Object.keys(it).map((m) => `${m} ${p}`));
  assert.deepEqual(paths({ can: () => false, signedIn: false }), ['get /api/v1/thu/trang']);
  assert.deepEqual(paths({ can: (x) => x === 'documents:read', signedIn: false }), ['get /api/v1/thu/phieu/{id}', 'get /api/v1/thu/trang']);
  assert.deepEqual(paths({ can: (x) => x === 'documents:read', signedIn: true }), ['get /api/v1/thu/ban', 'get /api/v1/thu/phieu/{id}', 'get /api/v1/thu/trang']);
  assert.deepEqual(paths({ can: (x) => x === SIGNED_IN, signedIn: false }), ['get /api/v1/thu/trang'], 'SIGNED_IN theo signedIn, không theo can()');
  const khach = JSON.stringify(O.buildOpenApi(DEFS, { can: () => false, signedIn: false }));
  for (const lo of ['thu.phieu.tao', 'documents:write', 'soLuong', 'Phiếu']) assert.ok(!khach.includes(lo), `khách không thấy ${lo}`);
});

test('tất định: hai lần sinh, hai thứ tự đăng ký ⇒ cùng một chuỗi JSON', () => {
  const a = JSON.stringify(O.buildOpenApi(DEFS, toanQuyen));
  assert.equal(JSON.stringify(O.buildOpenApi(DEFS, toanQuyen)), a);
  assert.equal(JSON.stringify(O.buildOpenApi([...DEFS].reverse(), toanQuyen)), a);
});

test('core.meta.openapi chạy thật trên Postgres: khách / người chỉ đọc / người ghi thấy đúng phần của mình', { skip }, async () => {
  const goi = async (auth) => (await runAction(O.openApiMetaAction, {}, { auth, requestId: 'r-oa-0001' })).data;
  const khach = await goi(undefined);
  hopLe31(khach);
  assert.ok(khach.paths['/api/v1/thu/trang']);
  assert.ok(!khach.paths['/api/v1/thu/phieu/{id}'] && !khach.paths['/api/v1/thu/phieu'] && !khach.paths['/api/v1/thu/ban']);
  assert.ok(khach.paths['/api/v1/meta/openapi'], 'tài liệu tự liệt kê chính nó (công khai)');
  const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(khach.info.version, pkg.version);
  const doc = await goi(nguoi(tA, 1, 'documents:read'));
  assert.ok(doc.paths['/api/v1/thu/phieu/{id}'] && doc.paths['/api/v1/thu/ban']);
  assert.ok(!doc.paths['/api/v1/thu/phieu'], 'không có documents:write ⇒ không thấy action tạo');
  const ghi = await goi(nguoi(tA, 2, 'documents:read', 'documents:write'));
  assert.ok(ghi.paths['/api/v1/thu/phieu'].post);
  hopLe31(ghi);
});

test('HTTP thật: /api/v1/meta/openapi (phong bì) và /api/v1/openapi.json (thô) cùng tài liệu; khách 200 không cần đăng nhập; có vé ⇒ thấy thêm', { skip }, async () => {
  const env = await app.inject({ method: 'GET', url: '/api/v1/meta/openapi' });
  assert.equal(env.statusCode, 200, env.body);
  assert.equal(env.json().ok, true);
  const raw = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
  assert.equal(raw.statusCode, 200, raw.body);
  assert.equal(raw.headers['cache-control'], 'no-store');
  assert.deepEqual(raw.json(), env.json().data);
  hopLe31(raw.json());
  assert.ok(!raw.json().paths['/api/v1/thu/phieu/{id}'], 'khách không thấy action cần quyền');
  const sai = await app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: { authorization: 'Bearer khong-hop-le' } });
  assert.equal(sai.statusCode, 200, 'vé sai ⇒ coi như khách, không 401 (route công khai)');
  assert.deepEqual(sai.json(), raw.json());
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES (1, $1, 'chu@oa.vn', 'Chủ', 'x', 'owner', now())", [tA]);
    const sv = (await c.query('SELECT session_version FROM users WHERE id = 1')).rows[0].session_version;
    token = await withRequestContext({ requestId: 'r-oa-ve', correlationId: 'c-oa-ve' }, () => signSession({ sub: '1', tid: tA, role: 'owner', name: 'Chủ', sv }));
  } finally { await c.end(); }
  const coVe = await app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: { authorization: `Bearer ${token}` } });
  assert.equal(coVe.statusCode, 200, coVe.body);
  hopLe31(coVe.json());
  assert.ok(coVe.json().paths['/api/v1/thu/ban'], 'người dùng đăng nhập thấy action SIGNED_IN');
  assert.ok(coVe.json().paths['/api/v1/thu/phieu/{id}'], 'chủ (owner) có documents:read');
});

// [2026-12-28 05:05 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — khuôn thật của lõi (đăng nhập, phiên, phiên bản) đổi được sang tài liệu hợp lệ, không ném
test('action thật của lõi (AUTH_ACTIONS, core.meta.about, core.meta.openapi): tài liệu hợp lệ, mỗi action một thao tác', async () => {
  const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
  const { aboutMetaAction } = await import('../dist/core/about.js');
  const defs = [...AUTH_ACTIONS, aboutMetaAction, O.openApiMetaAction];
  const doc = O.buildOpenApi(defs, toanQuyen);
  hopLe31(doc);
  const ids = Object.values(doc.paths).flatMap((it) => Object.values(it).map((op) => op.operationId)).sort();
  assert.deepEqual(ids, defs.filter((d) => d.expose.http).map((d) => d.id).sort());
  const login = doc.paths['/api/v1/auth/login'].post;
  assert.deepEqual(login.security, [], 'đăng nhập là cửa công khai');
  assert.ok(login.requestBody.content['application/json'].schema.properties.password, 'khuôn thân đăng nhập có password');
});
