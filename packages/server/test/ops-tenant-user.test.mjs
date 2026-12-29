// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:41 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — one database, many tenants (OB-L0 2026-12-29 Q1–Q3), real Postgres under oc_app + real Fastify:
//   addTenant adds a second tenant (a second add of the same code is refused), its owner sees only that tenant's data; addUser gives a viewer (documents:read)
//   who reads and gets 403 on writes; owner / admin / any role holding users:write is refused; every add leaves an audit row without the password;
//   no action (hence no MCP tool), HTTP route or OpenAPI operation exposes addTenant / addUser; the template's ops stop while a migration is pending.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ops_tenant_user');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const S = await import('../dist/index.js');
const { listActions } = await import('../../platform/dist/core/actions.js');

const handles = [];
let who;
before(async () => {
  if (skip) return;
  who = await F.seedConsoleApp(url);
  if (typeof S.registerRoles === 'function') S.registerRoles('ops-test', [{ key: 'viewer', label: 'Viewer', permissions: ['documents:read'] }, { key: 'ops_granter', label: 'Granter', permissions: ['users:write'] }]);
});
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

const start = async () => { const s = await F.consoleServer(); handles.push(s); await s.app.listen({ port: 0, host: '127.0.0.1' }); return { s, at: `http://127.0.0.1:${s.app.server.address().port}` }; };
const login = async (at, p) => {
  const r = await fetch(`${at}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()).data;
};
// a temporary password only lets the user change it; change it, then use the new token
const firstSignin = async (at, p) => {
  const l = await login(at, p);
  assert.equal(l.mustChangePassword, true);
  const r = await fetch(`${at}/api/v1/auth/change-password`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${l.accessToken}` }, body: JSON.stringify({ currentPassword: p.password, newPassword: 'Ops-tenant-user-2026!' }) });
  const b = await r.json();
  assert.equal(r.status, 200, JSON.stringify(b));
  return b.data.accessToken;
};
const call = async (at, method, p, token, body) => {
  const r = await fetch(`${at}${p}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }) } });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};
const q = async (sql, args = []) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };

test('the server exports addTenant, addUser and registerRoles', () => {
  for (const fn of ['addTenant', 'addUser', 'registerRoles']) assert.equal(typeof S[fn], 'function', fn);
});

test('addTenant: second tenant + its owner sees only its own data; the same code again is refused; audit row', { skip }, async () => {
  const t = await S.addTenant({ code: 'ops-b', name: 'Tenant B', by: 'test' });
  assert.equal(t.tenantCode, 'ops-b');
  await assert.rejects(S.addTenant({ code: 'ops-b', by: 'test' }), (e) => e.code === 'CONFLICT' && e.details?.reason === 'TENANT_EXISTS');
  await assert.rejects(S.addTenant({ code: 'Bad Code', by: 'test' }), (e) => e.code === 'VALIDATION_ERROR');
  const ob = await S.createFirstOwner({ tenantCode: 'ops-b', email: 'owner@ops-b.local', by: 'test' });
  assert.equal(ob.mustChangePassword, true);
  assert.deepEqual((await q("SELECT action, object_type, after_data->>'code' AS code FROM audit_logs WHERE tenant_id = $1 AND action = 'core.tenant.add'", [t.tenantId])),
    [{ action: 'core.tenant.add', object_type: 'tenant', code: 'ops-b' }]);
  const { at } = await start();
  const a = await login(at, who.owner);
  const made = await call(at, 'POST', '/api/v1/obc/notes', a.accessToken, { title: 'only in main' });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const bTok = await firstSignin(at, { tenantCode: 'ops-b', email: ob.email, password: ob.temporaryPassword });
  const listB = await call(at, 'GET', '/api/v1/obc/notes', bTok);
  assert.equal(listB.status, 200, JSON.stringify(listB.body));
  assert.equal(JSON.stringify(listB.body).includes('only in main'), false, 'B sees A data');
  const listA = await call(at, 'GET', '/api/v1/obc/notes', a.accessToken);
  assert.ok(JSON.stringify(listA.body).includes('only in main'), 'positive control: A sees its note');
});

test('addUser: viewer reads, gets 403 on writes, must change the password; audit row has no password', { skip }, async () => {
  const u = await S.addUser({ tenantCode: 'main', email: 'Viewer@Main.local', role: 'viewer', by: 'test' });
  assert.equal(u.email, 'viewer@main.local');
  assert.equal(u.mustChangePassword, true);
  assert.ok(u.temporaryPassword.length >= 12);
  const rows = await q("SELECT after_data AS after FROM audit_logs WHERE action = 'core.user.add' AND object_id = $1", [u.userId]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].after, { email: 'viewer@main.local', role: 'viewer', mustChangePassword: true });
  assert.equal(JSON.stringify(rows).includes(u.temporaryPassword), false);
  await assert.rejects(S.addUser({ tenantCode: 'main', email: 'viewer@main.local', role: 'viewer', by: 'test' }), (e) => e.details?.reason === 'USER_EMAIL_TAKEN' || /USER_EMAIL_TAKEN|đã có|taken/i.test(JSON.stringify(e.details ?? e.message)));
  await assert.rejects(S.addUser({ tenantCode: 'nope', email: 'x@nope.local', role: 'viewer', by: 'test' }));
  const { at } = await start();
  const vTok = await firstSignin(at, { tenantCode: 'main', email: u.email, password: u.temporaryPassword });
  assert.equal((await call(at, 'GET', '/api/v1/obc/notes', vTok)).status, 200);
  assert.equal((await call(at, 'POST', '/api/v1/obc/notes', vTok, { title: 'viewer write' })).status, 403);
});

test('addUser refuses owner, admin, a role holding users:write, and an unknown role', { skip }, async () => {
  for (const role of ['owner', 'admin', 'ops_granter']) {
    await assert.rejects(S.addUser({ tenantCode: 'main', email: `${role}@main.local`, role, by: 'test' }), (e) => e.details?.reason === 'ROLE_TOO_STRONG', role);
  }
  await assert.rejects(S.addUser({ tenantCode: 'main', email: 'ghost@main.local', role: 'ghost_role', by: 'test' }), (e) => e.details?.reason === 'ROLE_UNKNOWN');
  assert.equal((await q("SELECT count(*)::int AS n FROM users WHERE email IN ('owner@main.local','admin@main.local','ops_granter@main.local','ghost@main.local') AND role <> 'owner'"))[0].n, 0);
});

test('no action, MCP tool, HTTP route or OpenAPI operation adds a tenant or a user from outside', { skip }, async () => {
  const { s, at } = await start();
  const bad = /tenant[._-]?(add|create)|user[._-]?add|first[._-]?owner/i;
  assert.deepEqual(listActions().map((x) => x.id).filter((id) => bad.test(id)), []); // MCP tools are generated from actions only
  const routes = s.app.printRoutes({ commonPrefix: false });
  assert.equal(/tenants?\/(add|create)|users?\/add|first-owner/i.test(routes), false, routes);
  const owner = await login(at, who.owner);
  const oa = await call(at, 'GET', '/api/v1/openapi.json', owner.accessToken);
  assert.equal(oa.status, 200);
  assert.deepEqual(Object.keys(oa.body.paths ?? {}).filter((p) => bad.test(p)), []);
  // the only callers of the core functions are the server's deploy-time wrappers
  const roots = [new URL('../../platform/src/', import.meta.url), new URL('../src/', import.meta.url)].map((u) => decodeURIComponent(u.pathname.replace(/^\/([A-Za-z]:)/, '$1')));
  const users = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else if (/\.ts$/.test(n) && /\b(addTenant|addUser)\b/.test(readFileSync(f, 'utf8'))) users.push(f.replace(/\\/g, '/').replace(/^.*\/packages\//, '')); } };
  for (const r of roots) walk(r);
  assert.deepEqual(users.sort(), ['platform/src/core/first-owner.ts', 'server/src/index.ts']);
});
