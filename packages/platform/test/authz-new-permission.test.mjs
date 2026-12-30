// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:59 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A4 (ADR-0028) — quyền mới của module bắt đầu "chưa cấp": nâng module thật (installModules), gọi HTTP thật, RLS oc_app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_new_perm');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const L = await import('../dist/core/module-lifecycle.js');
const R = await import('../dist/core/role-actions.js');
const U = await import('../dist/core/users-admin-actions.js');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const A = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext, withRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const T = await import('../dist/core/security/tokens.js');
const Sh = await import('../dist/core/authz/shadow.js');
const { registerRoles } = await import('../dist/core/roles.js');
const { db } = await import('../dist/db/client.js');

registerRoles('npx', [{ key: 'manager', label: 'Manager', permissions: ['reports:read'] }, { key: 'staff', label: 'Staff', permissions: ['reports:read'] }]);
const PW = 'Mat-khau-vai-123';
const P = (key, extra = {}) => ({ key: `npx:${key}`, label: key, roles: ['manager', 'staff'], ...extra });
const V1 = [P('view')], V2 = [...V1, P('approve', { risk: 'high' }), P('note'), P('look', { aliases: ['npx:view'] })];
const install = async (version, permissions, extra = {}) => {
  if (!extra.dryRun) A.registerModulePermissions('npx', permissions);
  const r = await L.installModules([{ manifest: { key: 'npx', version, permissions } }], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, ...extra });
  assert.deepEqual(r.errors, []); return r;
};
let app, admin, t1, t2, seq = 0; const tok = {};
const q = (s, v) => admin.query(s, v);
const call = (method, path, token, body) => app.inject({ method, url: path, remoteAddress: `198.51.100.${(seq += 1) % 250}`, ...(body ? { payload: body } : {}), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method === 'GET' ? {} : { 'idempotency-key': `np-${seq}-${'k'.repeat(16)}` }) } });
const code = async (perm, who) => (await call('GET', `/api/v1/t/${perm.replace(':', '-')}`, tok[who])).statusCode;
const addUser = async (id, tenant, role) => {
  await q('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, tenant, `u${id}@npx.vn`, await hashPassword(PW), role]);
  tok[id] = await withRequestContext({ requestId: 'r', correlationId: 'r', tenantId: tenant }, () => T.signSession({ sub: String(id), tid: tenant, role, name: `U${id}`, sv: 0 }));
};
const release = (who, permission, more = {}) => call('POST', '/api/v1/roles/new-permissions/release', tok[who], { permission, reason: 'Reviewed', ...more });

before(async () => {
  if (!url) return;
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  t1 = await themDonVi(url, 'npx1');
  await install('1.0.0', V1);
  await q("UPDATE module_registry SET permissions_seen = NULL WHERE key = 'npx'").catch(() => {}); // an installation from before this record existed
  for (const [id, role] of [[1, 'owner'], [2, 'staff'], [3, 'manager']]) await addUser(id, t1, role);
  app = Fastify(); app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app); await app.register(A.authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...R.ROLE_ACTIONS, ...U.USER_ADMIN_ACTIONS]);
  for (const p of ['npx:view', 'npx:approve', 'npx:note', 'npx:look', 'npx:extra']) app.get(`/api/v1/t/${p.replace(':', '-')}`, { preHandler: A.requirePermission(p) }, async () => ({ ok: true }));
  await app.ready();
  const r = await call('POST', '/api/v1/auth/login', null, { tenantCode: 'npx1', email: 'u1@npx.vn', password: PW, refreshTransport: 'body' }); assert.equal(r.statusCode, 200, r.body); tok[1] = r.json().data.accessToken;
});
after(async () => { await app?.close(); await admin?.end(); L.resetModules(); await db.destroy(); });

test('upgrade: a new permission reaches no default role; what was there before stays', { skip }, async () => {
  const before0040 = await install('1.1.0', V2, { dryRun: true });
  await install('1.0.0', V1); // records the baseline, module unchanged
  const plan = await install('1.1.0', V2, { dryRun: true }), real = await install('1.1.0', V2);
  for (const who of [2, 3]) {
    assert.equal(await code('npx:view', who), 200); assert.equal(await code('npx:look', who), 200, 'renamed');
    assert.equal(await code('npx:note', who), 403); assert.equal(await code('npx:approve', who), 403);
  }
  assert.equal(await code('npx:approve', 1), 200, 'the owner holds it, so there is someone who can release it');
  const added = [{ key: 'npx', permissions: ['npx:approve', 'npx:note'] }];
  assert.deepEqual(plan.newPermissions, added, 'a plan shows the difference; a renamed permission is not new'); assert.deepEqual(real.newPermissions, added);
  assert.equal(before0040.newPermissions, undefined, 'first run after 0040: the installed module is the baseline');
});

test('role views, the engine and the flat permission set agree', { skip }, async () => {
  const cells = Object.fromEntries((await call('GET', '/api/v1/roles/matrix', tok[1])).json().data.permissions.map((p) => [p.key, p.cells]));
  assert.equal(cells['npx:note'].staff.granted, false); assert.equal(cells['npx:view'].staff.granted, true); assert.equal(cells['npx:note'].owner.granted, true);
  const eff = (await call('GET', '/api/v1/roles/effective', tok[1])).json().data.roles.find((r) => r.key === 'staff').permissions.map((p) => p.key);
  assert.ok(eff.includes('npx:view') && !eff.includes('npx:note'));
  const mine = (await call('GET', '/api/v1/users/2/effective-permissions', tok[1])).json().data.permissions.filter((p) => p.granted).map((p) => p.permission);
  assert.ok(mine.includes('npx:view') && !mine.includes('npx:note'));
  await withRequestContext({ requestId: 'r-sh', correlationId: 'r-sh', tenantId: t1 }, async () => {
    for (const [permission, legacyAllowed] of [['npx:note', false], ['npx:view', true]]) assert.equal(await Sh.shadowCompare({ tenantId: t1, userId: '2', permission, legacyAllowed }), 'match', permission);
  });
});

test('release: listed with its roles, needs a holder and a password check when high-risk, then works at the next request', { skip }, async () => {
  const list = (await call('GET', '/api/v1/roles/new-permissions', tok[1])).json().data.permissions;
  assert.deepEqual(list.map((p) => [p.key, p.risk, p.roles]), [['npx:approve', 'high', ['manager', 'staff']], ['npx:note', 'low', ['manager', 'staff']]]);
  assert.equal((await release(2, 'npx:note')).statusCode, 403, 'staff cannot');
  const high = await release(1, 'npx:approve'); assert.equal(high.statusCode, 403, high.body); assert.match(high.body, /STEP_UP/); assert.equal(await code('npx:approve', 2), 403);
  const ok = await release(1, 'npx:note'); assert.equal(ok.statusCode, 200, ok.body); assert.equal(ok.json().data.released, true); assert.ok(ok.json().meta?.receipt?.evidenceId, ok.body);
  assert.equal(await code('npx:note', 2), 200, 'same token, next request'); assert.equal(await code('npx:approve', 2), 403);
  assert.equal((await release(1, 'npx:approve', { confirmPassword: PW })).statusCode, 200); assert.equal(await code('npx:approve', 2), 200);
  assert.equal((await release(1, 'npx:note')).json().data.released, false, 'again: nothing to do');
  assert.deepEqual((await call('GET', '/api/v1/roles/new-permissions', tok[1])).json().data.permissions, []);
});

test('an explicit allow in a role of the tenant grants a new permission without releasing it to the default roles', { skip }, async () => {
  await install('1.2.0', [...V2, P('extra')]);
  const id = (await q("INSERT INTO tenant_roles (tenant_id, code, label, kind, base_role, created_by) VALUES ($1, 'r-extra', 'Extra', 'job', 'staff', 'user:1') RETURNING id::text", [t1])).rows[0].id;
  await q("INSERT INTO user_role_assignments (tenant_id, user_id, tenant_role_id, reason, granted_by) VALUES ($1, 2, $2, 'test', 'user:1')", [t1, id]);
  assert.equal(await code('npx:extra', 2), 403, 'the base role does not carry it either');
  await q("INSERT INTO tenant_role_rules (tenant_id, tenant_role_id, permission, effect, created_by) VALUES ($1, $2, 'npx:extra', 'allow', 'user:1')", [t1, id]);
  assert.equal(await code('npx:extra', 2), 200); assert.equal(await code('npx:extra', 3), 403);
});

test('a tenant created after the permission appeared starts with the module defaults; releases stay inside their tenant', { skip }, async () => {
  t2 = await themDonVi(url, 'npx2'); await addUser(21, t2, 'staff');
  assert.equal(await code('npx:approve', 21), 200);
  await install('1.3.0', [...V2, P('extra'), P('late')]); await addUser(22, t2, 'owner');
  assert.deepEqual((await call('GET', '/api/v1/roles/new-permissions', tok[22])).json().data.permissions.map((p) => p.key), ['npx:late']);
  assert.equal((await release(22, 'npx:late')).json().data.released, true);
  assert.deepEqual((await call('GET', '/api/v1/roles/new-permissions', tok[1])).json().data.permissions.map((p) => p.key), ['npx:extra', 'npx:late']);
});

test('rolling 0040 back stops while a permission is still held, and works once none is', { skip }, async () => {
  const down = readFileSync(new URL('../db/migrations/down/0040_platform_quyen_moi_cho_duyet.sql', import.meta.url), 'utf8');
  await q('BEGIN'); await assert.rejects(q(down), /npx:extra, npx:late/); await q('ROLLBACK');
  await q("INSERT INTO permission_releases (tenant_id, permission, released_by, reason) SELECT $1, unnest($2::text[]), 'user:1', 'test'", [t1, ['npx:extra', 'npx:late']]);
  await q('BEGIN'); await q(down); assert.equal((await q("SELECT to_regclass('permission_releases') t")).rows[0].t, null); await q('COMMIT');
  const plan = await install('1.4.0', V2, { dryRun: true });
  assert.deepEqual(plan.planned, [{ key: 'npx', step: 'upgrade' }], 'a plan still works on a database without 0040');
});
