// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — createServer({ auth: true }) mounts core.users.* + core.roles.* (opt out: userAdmin: false),
//   Fastify + Postgres as oc_app: described in OpenAPI; the owner adds a user (temporary password, step-up) and gives them a role scoped to a branch; the
//   assignment is listed; a reader without users:* is refused; an API key is refused (closed to keys); userAdmin: false ⇒ no user or assignment route.
//   Units (what a branch / org unit id points at) are NOT part of this change — that waits on the owner's choice (OB-L0, 2026-12-31).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_j05_users_roles');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

const req = (s) => async (method, path, headers, payload) => {
  const res = await s.app.inject({ method, url: path, headers: { ...headers, ...(method === 'GET' ? {} : { 'idempotency-key': `j05-${method}-${path}-${Math.random()}` }) }, ...(payload ? { payload } : {}) });
  let j = {}; try { j = res.json(); } catch { /* not JSON */ }
  return { status: res.statusCode, data: j.data, error: j.error, body: res.body };
};
const signIn = async (s, who) => { const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: who }); assert.equal(r.statusCode, 200, r.body); return { authorization: `Bearer ${r.json().data.accessToken}` }; };

test('J05: with auth the server mounts users + roles — add a user, scope a role to a branch; reader and API key refused', { skip, timeout: 180_000 }, async () => {
  const who = await F.seedConsoleApp(url);
  const s = await F.consoleServer();
  handles.push(s);
  const r = req(s);
  const owner = await signIn(s, who.owner);

  const paths = JSON.parse((await r('GET', '/api/v1/openapi.json', owner)).body).paths;
  for (const [m, p] of [['get', '/api/v1/users'], ['post', '/api/v1/users'], ['get', '/api/v1/roles'], ['post', '/api/v1/roles'], ['post', '/api/v1/users/{id}/roles']]) assert.ok(paths[p]?.[m], `${m} ${p} in OpenAPI`);

  // add a user: temporary password once, step-up with the owner's password
  const made = await r('POST', '/api/v1/users', owner, { email: 'unit-a@main.local', fullName: 'Unit A user', role: 'obc_reader', confirmPassword: F.PASSWORD });
  assert.equal(made.status, 201, made.body);
  const uid = made.data.user.id;
  assert.ok(made.data.temporaryPassword.length >= 8);
  assert.ok((await r('GET', '/api/v1/users', owner)).body.includes('unit-a@main.local'), 'the new user is listed');

  // a role scoped to branch 1
  const roles = await r('GET', '/api/v1/roles', owner);
  assert.equal(roles.status, 200, roles.body);
  const a = await r('POST', `/api/v1/users/${uid}/roles`, owner, { role: 'obc_reader', scope: { type: 'branch', id: '1' }, reason: 'J05: branch 1 only', confirmPassword: F.PASSWORD });
  assert.equal(a.status, 201, a.body);
  assert.deepEqual(a.data.scope, { type: 'branch', id: '1' }, a.body);

  // refused: a reader (no users:*), an API key (user and role actions are closed to keys)
  const reader = await signIn(s, who.reader);
  for (const [m, p, b] of [['GET', '/api/v1/users'], ['POST', '/api/v1/users', { email: 'x@main.local', fullName: 'X', role: 'obc_reader' }], ['POST', `/api/v1/users/${uid}/roles`, { role: 'owner', reason: 'escalate' }]]) {
    const x = await r(m, p, reader, b);
    assert.equal(x.status, 403, `reader ${m} ${p}: ${x.body}`);
  }
  const key = (await r('POST', '/api/v1/api-keys', owner, { name: 'j05', scopes: ['users:write'] }));
  const K = { 'x-api-key': key.data?.key ?? 'none' };
  for (const [m, p] of [['GET', '/api/v1/users'], ['GET', '/api/v1/roles']]) {
    const x = await r(m, p, K);
    assert.ok([401, 403].includes(x.status), `API key ${m} ${p}: ${x.status} ${x.body}`);
  }
});

test('userAdmin: false ⇒ no user or assignment route', { skip, timeout: 60_000 }, async () => {
  const s = await F.consoleServer({ userAdmin: false });
  handles.push(s);
  const r = req(s);
  const owner = await signIn(s, { tenantCode: 'main', email: 'owner@main.local', password: F.PASSWORD });
  assert.equal((await r('GET', '/api/v1/users', owner)).status, 404, 'no user list');
  assert.equal((await r('POST', '/api/v1/users', owner, { email: 'y@main.local', fullName: 'Y', role: 'obc_reader', confirmPassword: F.PASSWORD })).status, 404, 'no user create');
  assert.equal((await r('POST', '/api/v1/users/1/roles', owner, { role: 'obc_reader', reason: 'nope nope' })).status, 404, 'no assignment route');
});
