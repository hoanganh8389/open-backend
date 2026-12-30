// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:42 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A5 — route tự mở quên khai quyền: báo mã, đường dẫn, tệp:dòng, cách sửa; mặc định cảnh báo, "refuse" thì không khởi động.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_route_guards');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const S = await import('../dist/index.js');
const A = await import('../../platform/dist/core/auth.js');
const { routeGuard } = await import('../../platform/dist/core/route-guards.js');
const { requireScope } = await import('../../platform/dist/core/authz/scope.js');
const { checkRegistry } = await import('../../platform/dist/core/registry-index.js');
const { db } = await import('../../platform/dist/db/client.js');

let who; const open = [], warned = [];
const onWarning = (w) => { if (w.name === 'BizcityRegistry') warned.push(w.message); };
const base = async (extra = {}) => { const s = await S.createServer({ profile: 'dev', auth: true, openapi: true, console: true, notifications: true, moduleActions: true, modules: [F.consoleModule()], ...extra }); open.push(s); return s; };
const findings = () => checkRegistry().filter((f) => /^UAR_(ROUTE|SCREEN)_UNGUARDED/.test(f));
const forgot = async (app) => {
  app.get('/api/v1/rg/forgot', async () => ({ ok: true })); // LINE-FORGOT
  app.get('/api/v1/rg/perm', { preHandler: A.requirePermission('reports:read') }, async () => ({ ok: true }));
  app.get('/api/v1/rg/scope', { preHandler: [requireScope('reports:read', () => [])] }, async () => ({ ok: true }));
  app.get('/api/v1/rg/user', { onRequest: A.requireUser() }, async () => ({ ok: true }));
  app.get('/api/v1/rg/any', { preHandler: A.requireAuthenticated() }, async () => ({ ok: true }));
  app.get('/api/v1/rg/own', routeGuard(async () => ({ ok: true })));
  app.get('/api/v1/rg/public', { config: { public: true } }, async () => ({ ok: true }));
  app.get('/page', async () => 'static page');
};
before(async () => { if (skip) return; who = await F.seedConsoleApp(url); process.on('warning', onWarning); });
after(async () => { process.off('warning', onWarning); for (const s of open) await s.close().catch(() => {}); await db.destroy().catch(() => {}); });

test('the routes of the core itself all declare a guard', { skip }, async () => {
  const s = await base(); assert.deepEqual(findings(), []); assert.equal((await s.readiness()).checks.registry, undefined);
});

test('warn (default): only the forgotten route is reported, with file, line and remedy; the server still answers', { skip }, async () => {
  const s = await base({ extend: forgot });
  const line = readFileSync(new URL(import.meta.url), 'utf8').split('\n').findIndex((l) => l.includes('// LINE-FORGOT') && l.includes('app.get')) + 1;
  const f = findings(); assert.equal(f.length, 1, f.join('\n'));
  assert.match(f[0], new RegExp(`^UAR_ROUTE_UNGUARDED GET /api/v1/rg/forgot at \\S*authz-route-guards\\.test\\.mjs:${line}: .*requirePermission`));
  await new Promise((r) => setImmediate(r)); assert.deepEqual(warned, f);
  assert.equal((await s.app.inject({ url: '/api/v1/rg/forgot' })).statusCode, 401, 'a guest is still refused');
  const login = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: who.owner }); assert.equal(login.statusCode, 200, login.body);
  assert.equal((await s.app.inject({ url: '/api/v1/rg/forgot', headers: { authorization: `Bearer ${login.json().data.accessToken}` } })).statusCode, 200);
});

test('a warning does not change the health of the server or show on the public readiness page', { skip }, async () => {
  const s = open.at(-1); await s.start({ port: 0, host: '127.0.0.1' });
  const r = await s.app.inject({ url: '/api/v1/system/health/ready' }); assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().data.state, 'READY'); assert.doesNotMatch(r.body, /UNGUARDED|rg\/forgot|\.mjs/);
});

test('refuse: the server does not start and names the route; closed servers leave nothing behind', { skip }, async () => {
  await assert.rejects(base({ extend: forgot, unguardedRoutes: 'refuse' }), (e) => e.code === 'UAR_ROUTE_UNGUARDED' && e.details.length === 1 && e.details[0].includes('/api/v1/rg/forgot') && e.remedy.length > 0);
  for (const s of open.splice(0)) await s.close();
  assert.deepEqual(findings(), []);
});
