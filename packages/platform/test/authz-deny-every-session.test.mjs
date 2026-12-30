// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:16 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A2 — luật Cấm áp dụng cho mọi loại phiên và cho chủ đơn vị; đường khôi phục chạy thật (HTTP + Postgres, RLS oc_app).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_deny_sessions');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const R = await import('../dist/core/role-actions.js');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const A = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext, withRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const T = await import('../dist/core/security/tokens.js');
const { permissionCatalog } = await import('../dist/core/authz/scope.js');
const Sh = await import('../dist/core/authz/shadow.js');
const { db } = await import('../dist/db/client.js');

A.registerModulePermissions('dsx', [{ key: 'dsx:view', label: 'View' }, { key: 'dsx:pay', label: 'Pay', risk: 'high' }]);

const PW = 'Mat-khau-vai-123';
let app, admin, t1, seq = 0; const tok = {};
const q = (s, v) => admin.query(s, v);
const call = (method, path, token, body) => app.inject({ method, url: path, remoteAddress: `198.51.100.${(seq += 1) % 250}`, ...(body ? { payload: body } : {}), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method === 'GET' ? {} : { 'idempotency-key': `idem-dsx-${seq}-x` }) } });
const code = async (path, token) => (await call('GET', path, token)).statusCode;
const sso = (sub, role, perms) => withRequestContext({ requestId: 'r-sso', correlationId: 'r-sso', tenantId: t1 }, () => T.signSession({ sub: String(sub), tid: t1, role, name: 'SSO', perms, sv: 0 }));

/** a restriction role with `denies`, given to `users` for the whole tenant */
const restrict = async (name, denies, users) => {
  const id = (await q("INSERT INTO tenant_roles (tenant_id, code, label, kind, created_by) VALUES ($1, $2, $2, 'restriction', 'user:1') RETURNING id::text", [t1, name])).rows[0].id;
  for (const p of denies) await q("INSERT INTO tenant_role_rules (tenant_id, tenant_role_id, permission, effect, created_by) VALUES ($1, $2, $3, 'deny', 'user:1')", [t1, id, p]);
  for (const u of users) await q("INSERT INTO user_role_assignments (tenant_id, user_id, tenant_role_id, reason, granted_by) VALUES ($1, $2, $3, 'test', 'user:2')", [t1, u, id]);
};

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'dsx');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const hash = await hashPassword(PW);
  for (const [id, role] of [[1, 'owner'], [2, 'owner'], [3, 'staff'], [4, 'staff'], [5, 'owner']]) await q('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t1, `u${id}@dsx.vn`, hash, role]);
  await restrict('r-no-pay', ['dsx:*', 'users:*', 'reports:read'], [1]);
  await restrict('r-no-view', ['dsx:view', 'users:*'], [3, 5]);
  app = Fastify(); app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app); await app.register(A.authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...R.ROLE_ACTIONS]);
  for (const p of ['dsx:view', 'dsx:pay', 'reports:read', 'users:write']) app.get(`/api/v1/t/${p.replace(':', '-')}`, { preHandler: A.requirePermission(p) }, async () => ({ ok: true }));
  await app.ready();
  for (const id of [1, 2]) { const r = await call('POST', '/api/v1/auth/login', null, { tenantCode: 'dsx', email: `u${id}@dsx.vn`, password: PW, refreshTransport: 'body' }); assert.equal(r.statusCode, 200, r.body); tok[id] = r.json().data.accessToken; }
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

test('external (SSO) session: the tenant deny is subtracted, the rest stays', { skip }, async () => {
  const denied = await sso(3, 'staff', ['dsx:view', 'reports:read', 'users:write']), free = await sso(4, 'staff', ['dsx:view']);
  assert.equal(await code('/api/v1/t/dsx-view', denied), 403);
  assert.equal(await code('/api/v1/t/users-write', denied), 403, 'recovery is for admin roles only');
  assert.equal(await code('/api/v1/t/reports-read', denied), 200);
  assert.equal(await code('/api/v1/t/dsx-view', free), 200);
  const boss = await sso(5, 'owner', ['dsx:view', 'users:write']);
  assert.equal(await code('/api/v1/t/dsx-view', boss), 403); assert.equal(await code('/api/v1/t/users-write', boss), 200);
  assert.equal(await code('/api/v1/t/reports-read', boss), 403, 'a deny never adds what the sign-in system did not grant');
});

test('owner: refused where denied, keeps users:write, and both permission paths agree', { skip }, async () => {
  assert.equal(await code('/api/v1/t/dsx-pay', tok[1]), 403); assert.equal(await code('/api/v1/t/reports-read', tok[1]), 403);
  assert.equal(await code('/api/v1/t/users-write', tok[1]), 200); assert.equal(await code('/api/v1/t/dsx-pay', tok[2]), 200, 'the other owner is untouched');
  await withRequestContext({ requestId: 'r-sh', correlationId: 'r-sh', tenantId: t1 }, async () => {
    for (const [p, legacyAllowed] of [['dsx:pay', false], ['reports:read', false], ['users:write', true], ['documents:read', true]]) assert.equal(await Sh.shadowCompare({ tenantId: t1, userId: '1', permission: p, legacyAllowed }), 'match', p);
  });
});

test('recovery: the denied owner lifts the deny alone, after a password check, with evidence', { skip }, async () => {
  const role = (await call('GET', '/api/v1/roles/r-no-pay', tok[1])).json().data;
  const lift = { removeRules: role.rules.map((r) => ({ ruleId: r.id, reason: 'Owner recovery' })) };
  const first = await call('PATCH', '/api/v1/roles/r-no-pay', tok[1], lift);
  assert.equal(first.statusCode, 403, first.body); assert.match(first.body, /STEP_UP/); assert.equal(await code('/api/v1/t/dsx-pay', tok[1]), 403);
  assert.equal((await call('POST', '/api/v1/auth/step-up', tok[1], { password: PW })).statusCode, 200);
  const ok = await call('PATCH', '/api/v1/roles/r-no-pay', tok[1], lift); assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(await code('/api/v1/t/dsx-pay', tok[1]), 200, 'same token, next request');
  const rules = (await q("SELECT removed_by, remove_reason FROM tenant_role_rules u JOIN tenant_roles r ON r.id = u.tenant_role_id WHERE r.code = 'r-no-pay'")).rows;
  assert.equal(rules.length, 3); assert.ok(rules.every((r) => r.removed_by === 'user:1' && r.remove_reason === 'Owner recovery'));
  assert.ok(ok.json().meta?.receipt?.evidenceId, ok.body);
});

test('a non-admin with users:write still cannot lift a deny on a right they do not hold', { skip }, async () => {
  const rule = (await q("SELECT u.id::text FROM tenant_role_rules u JOIN tenant_roles r ON r.id = u.tenant_role_id WHERE r.code = 'r-no-view' AND u.permission = 'dsx:view'")).rows[0].id;
  const r = await call('PATCH', '/api/v1/roles/r-no-view', await sso(4, 'staff', ['users:write']), { removeRules: [{ ruleId: rule, reason: 'Not mine to lift' }] });
  assert.equal(r.statusCode, 403, r.body); assert.match(r.body, /AUTHZ_ROLE_EXCEEDS_GRANTOR/);
});

test('catalog: declaring a permission again with a new meaning is seen, although the number of permissions is the same', async () => {
  assert.equal((await permissionCatalog()).get('dsx:view').risk, 'low');
  A.registerModulePermissions('dsx', [{ key: 'dsx:view', label: 'View', risk: 'high' }]);
  assert.equal((await permissionCatalog()).get('dsx:view').risk, 'high');
  assert.equal(await permissionCatalog(), await permissionCatalog(), 'and still cached');
});
