// [2026-12-28 11:42 PM Johnny Chu - Chu Hoàng Anh] OB-L2-ROLEPERM — core.roles.effective (màn luật o5 của console #1100): Postgres thật, vai oc_app, Fastify thật.
//   Theo vai: quyền hiệu lực kể cả kéo theo (via implied + impliedBy), nguồn role / base / allow, luật Cấm trừ ra (denied); người có users:write đọc được, người
//   không có ⇒ 403, không vé ⇒ 401; vai riêng của đơn vị khác không lộ; có trong OpenAPI. Trước đây route không có (404).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob_l2_role_effective');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const R = await import('../dist/core/role-actions.js');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const { authPlugin, registerModulePermissions, registerDocumentType } = await import('../dist/core/auth.js');
const { registerRoles } = await import('../dist/core/roles.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { mountOpenApi } = await import('../dist/core/openapi.js');
const { db } = await import('../dist/db/client.js');

registerModulePermissions('khoe', [{ key: 'khoe:phieu-lap', label: 'Lập phiếu kho' }]);
registerDocumentType('phieu-khoe', { create: 'khoe:phieu-lap' }); // documents:write kéo theo khoe:phieu-lap
registerRoles('eff', [
  { key: 'eff_ghi', label: 'Ghi chứng từ', permissions: ['documents:read', 'documents:write'] },
  { key: 'eff_xem', label: 'Xem chứng từ', permissions: ['documents:read'] },
]);

const PW = 'Quyen-hieu-luc-2026';
let app, admin, tA, tB;
const tok = {};
let ip = 0;
const get = (path, who) => app.inject({ method: 'GET', url: path, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });

before(async () => {
  if (!url) return;
  tA = await themDonVi(url, 'eff-a'); tB = await themDonVi(url, 'eff-b');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const hash = await hashPassword(PW);
  const add = (id, t, email, role) => admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t, email, hash, role]);
  await add(1, tA, 'chu@a.vn', 'owner'); await add(2, tA, 'xem@a.vn', 'eff_xem'); await add(3, tB, 'chu@b.vn', 'owner');
  const role = async (t, code, base, rules) => {
    const id = (await admin.query("INSERT INTO tenant_roles (tenant_id, code, label, kind, base_role, created_by) VALUES ($1, $2, $2, 'job', $3, 'user:1') RETURNING id", [t, code, base])).rows[0].id;
    for (const [permission, effect] of rules) await admin.query("INSERT INTO tenant_role_rules (tenant_id, tenant_role_id, permission, effect, created_by) VALUES ($1, $2, $3, $4, 'user:1')", [t, id, permission, effect]);
  };
  await role(tA, 'r-kho-a', 'eff_ghi', [['khoe:phieu-lap', 'deny'], ['reports:read', 'allow']]);
  await role(tB, 'r-kho-b', 'eff_xem', []);
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...R.ROLE_ACTIONS]);
  mountOpenApi(app);
  await app.ready();
  for (const [who, code, email] of [['a', 'eff-a', 'chu@a.vn'], ['xem', 'eff-a', 'xem@a.vn'], ['b', 'eff-b', 'chu@b.vn']]) {
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', remoteAddress: `198.51.100.${(ip += 1)}`, payload: { tenantCode: code, email, password: PW, refreshTransport: 'body' } });
    assert.equal(r.statusCode, 200, r.body);
    tok[who] = r.json().data.accessToken;
  }
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

const rolesOf = async (who) => { const r = await get('/api/v1/roles/effective', who); assert.equal(r.statusCode, 200, r.body); return Object.fromEntries(r.json().data.roles.map((x) => [x.key, x])); };
const perm = (role, key) => role.permissions.find((p) => p.key === key);

test('theo vai: trực tiếp, kéo theo (impliedBy), vai gốc, luật Cho, luật Cấm trừ ra', { skip }, async () => {
  const roles = await rolesOf('a');
  const ghi = roles.eff_ghi;
  assert.equal(ghi.type, 'system');
  assert.deepEqual(perm(ghi, 'documents:write'), { key: 'documents:write', via: 'role', impliedBy: [] });
  assert.deepEqual(perm(ghi, 'khoe:phieu-lap'), { key: 'khoe:phieu-lap', via: 'implied', impliedBy: ['documents:write'] });
  assert.equal(perm(roles.eff_xem, 'khoe:phieu-lap'), undefined, 'không có documents:write ⇒ không kéo theo');
  const kho = roles['r-kho-a'];
  assert.equal(kho.type, 'tenant'); assert.equal(kho.baseRole, 'eff_ghi');
  assert.equal(perm(kho, 'documents:write').via, 'base');
  assert.equal(perm(kho, 'reports:read').via, 'allow');
  assert.equal(perm(kho, 'khoe:phieu-lap'), undefined, 'luật Cấm trừ quyền kéo theo');
  assert.deepEqual(kho.denied, [{ key: 'khoe:phieu-lap', deniedBy: 'khoe:phieu-lap' }]);
  assert.ok(perm(roles.owner, 'users:write'), 'vai quản trị có mọi quyền');
});

test('cô lập đơn vị: vai riêng của đơn vị khác không lộ', { skip }, async () => {
  const a = await rolesOf('a'); const b = await rolesOf('b');
  assert.ok(a['r-kho-a'] && !a['r-kho-b']);
  assert.ok(b['r-kho-b'] && !b['r-kho-a']);
});

test('chỉ người có users:write đọc được; không vé ⇒ 401; có trong OpenAPI', { skip }, async () => {
  const no = await get('/api/v1/roles/effective', 'xem');
  assert.equal(no.statusCode, 403, no.body);
  assert.equal((await get('/api/v1/roles/effective')).statusCode, 401);
  const doc = (await get('/api/v1/openapi.json', 'a')).json();
  assert.ok(doc.paths['/api/v1/roles/effective']?.get, 'đường có trong OpenAPI của người được đọc');
  const hidden = (await get('/api/v1/openapi.json', 'xem')).json();
  assert.equal(hidden.paths?.['/api/v1/roles/effective'], undefined, 'người không có quyền không thấy đường trong OpenAPI');
});
