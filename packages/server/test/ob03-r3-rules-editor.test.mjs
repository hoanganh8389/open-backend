// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — the rules editor of the console (docs/ui/CONSOLE-RULES.md r1…r5): pure model (rows from access, role columns,
//   which cell may be marked and why not, the core.roles.update input, outcomes, step-up then retry) and the real path on Fastify + Postgres as oc_app:
//   high-risk grant ⇒ AUTH_STEP_UP_REQUIRED ⇒ password ⇒ core.auth.step-up ⇒ same save ⇒ saved; stale version ⇒ stale; a reader ⇒ refused; only update / get mounted.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const M = await import('../src/console/model.mjs');

const entity = { key: 'sp.ticket', access: { list: 'tk:read', view: 'tk:read', create: 'tk:create', update: null, delete: 'tk:delete' } };
const matrix = {
  roles: [
    { key: 'owner', label: 'Owner', type: 'system', admin: true, isActive: true, holders: 1 },
    { key: 'r-agent', label: 'Agent', type: 'tenant', kind: 'job', isActive: true, version: 7, holders: 6 },
    { key: 'r-block', label: 'Block', type: 'tenant', kind: 'restriction', isActive: true, version: 1, holders: 0 },
    { key: 'r-old', label: 'Old', type: 'tenant', kind: 'job', isActive: false, version: 3, holders: 0 },
  ],
  permissions: [
    { key: 'tk:read', cells: { owner: { granted: true, from: 'role', deniedBy: null }, 'r-agent': { granted: true, from: 'base', deniedBy: null }, 'r-block': { granted: false, from: null, deniedBy: null } } },
    { key: 'tk:create', cells: { owner: { granted: true, from: 'role', deniedBy: null }, 'r-agent': { granted: true, from: 'allow', deniedBy: null }, 'r-block': { granted: false, from: null, deniedBy: null } } },
    { key: 'tk:delete', cells: { owner: { granted: true, from: 'role', deniedBy: null }, 'r-agent': { granted: false, from: 'allow', deniedBy: 'tk:*' }, 'r-block': { granted: false, from: null, deniedBy: null } } },
  ],
};
const agentDetail = { key: 'r-agent', version: 7, rules: [{ id: '41', permission: 'tk:create', effect: 'allow' }, { id: '42', permission: 'tk:*', effect: 'deny' }] };

test('model: rows from access (G4), legacy collections have none; columns are active roles, system roles locked', () => {
  assert.equal(M.accessRows({ key: 'x.y', permissions: { read: 'a', write: 'b' } }), null, 'legacy permissions ⇒ no per-operation editor (r4 "No rules to edit here")');
  assert.deepEqual(M.accessRows(entity).map((r) => [r.op, r.needs]), [['list', 'tk:read'], ['view', 'tk:read'], ['create', 'tk:create'], ['update', null], ['delete', 'tk:delete']]);
  const cols = M.ruleCols(matrix);
  assert.deepEqual(cols.map((c) => [c.key, c.system, c.holders]), [['owner', true, 1], ['r-agent', false, 6], ['r-block', false, 0]]);
  assert.deepEqual(['tk:read', 'tk:create', 'tk:delete', null].map((p) => M.ruleCell(matrix, p, 'r-agent').cell), ['yes', 'yes', 'denied', 'na']);
});

test('model: a cell says why it may not be marked; marks toggle; one role per plan with a reason', () => {
  const [, agent, block] = M.ruleCols(matrix);
  const owner = M.ruleCols(matrix)[0];
  const lock = (col, needs, perms = ['tk:read', 'tk:create', 'tk:delete'], rules = agentDetail.rules) => M.cellLock('en', { col, needs, cell: M.ruleCell(matrix, needs, col.key), rules, perms })?.why ?? null;
  assert.match(lock(owner, 'tk:create'), /System role/);
  assert.match(lock(agent, 'tk:read'), /base role/, 'granted by the base role: not a rule here');
  assert.equal(lock(agent, 'tk:create'), null, 'own allow rule: may be removed');
  assert.match(lock(agent, 'tk:delete'), /deny rule tk:\*/, 'deny rules are edited on Roles (Q2)');
  assert.match(lock(agent, null), /not generated/);
  assert.match(lock(block, 'tk:create'), /Restriction role/);
  assert.match(lock({ ...agent, key: 'r-block' }, 'tk:create', ['tk:read']), /Needs tk:create/, 'an allow the editor does not hold is refused by the server too');
  assert.match(M.cellLock('en', { col: agent, needs: 'tk:create', cell: { cell: 'yes', from: 'allow' }, rules: [], perms: [] }).why, /another permission/);
  let marks = M.toggleMark({}, 'tk:create', M.ruleCell(matrix, 'tk:create', 'r-agent'));
  assert.deepEqual(marks, { 'tk:create': 'remove' });
  marks = M.toggleMark(marks, 'tk:create', M.ruleCell(matrix, 'tk:create', 'r-agent'));
  assert.deepEqual(marks, {}, 'second click clears the mark');
  assert.match(M.planChange('en', entity, agentDetail, {}, 'x').error, /Mark at least one/);
  assert.match(M.planChange('en', entity, agentDetail, { 'tk:create': 'remove' }, 'ok').error, /3 to 500/);
  const p = M.planChange('en', entity, agentDetail, { 'tk:create': 'remove', 'tk:read': 'add' }, '  Portal only  ');
  assert.deepEqual(p.input, { key: 'r-agent', version: 7, addRules: [{ permission: 'tk:read', effect: 'allow' }], removeRules: [{ ruleId: '41', reason: 'Portal only' }], reason: 'Portal only' });
  assert.deepEqual(p.changes.map((c) => [c.permission, c.change, c.ops]), [['tk:create', 'remove', ['create']], ['tk:read', 'add', ['list', 'view']]]);
});

test('model: outcomes of a save; step-up then the same save again (AUTH_STEP_UP_REQUIRED)', async () => {
  const err = (code, status, reason) => Object.assign(new Error(code), { code, status, details: reason ? { reason } : undefined });
  assert.deepEqual([err('CONFLICT', 409, 'VERSION_STALE'), err('FORBIDDEN', 403, 'AUTH_STEP_UP_REQUIRED'), err('FORBIDDEN', 403, 'AUTHZ_ROLE_EXCEEDS_GRANTOR'), err('UNAUTHORIZED', 401), err('INTERNAL_ERROR', 500)].map(M.saveOutcome),
    ['stale', 'stepUp', 'forbidden', 'session', 'error']);
  const plan = { input: { key: 'r-agent', version: 7, addRules: [{ permission: 'settings:write', effect: 'allow' }], reason: 'Needs it' } };
  const fake = (script) => { const log = []; return { log, call: async (id, input) => { log.push(id); const r = script.shift(); if (r instanceof Error) throw r; return r ?? input; } }; };
  let f = fake([{ version: 8 }]);
  assert.deepEqual(await M.saveRules(f.call, plan), { status: 'saved', role: { version: 8 } });
  f = fake([err('FORBIDDEN', 403, 'AUTH_STEP_UP_REQUIRED')]);
  assert.equal((await M.saveRules(f.call, plan)).status, 'needPassword');
  assert.deepEqual(f.log, ['core.roles.update'], 'no password ⇒ no step-up call');
  f = fake([err('FORBIDDEN', 403, 'AUTH_STEP_UP_REQUIRED'), { ok: true }, { version: 8 }]);
  assert.deepEqual(await M.saveRules(f.call, plan, { password: 'pw' }), { status: 'saved', role: { version: 8 } });
  assert.deepEqual(f.log, ['core.roles.update', 'core.auth.step-up', 'core.roles.update'], 'step-up, then the same update once more');
  f = fake([err('FORBIDDEN', 403, 'AUTH_STEP_UP_REQUIRED'), err('FORBIDDEN', 403, 'AUTH_STEP_UP_REQUIRED')]);
  const wrong = await M.saveRules(f.call, plan, { password: 'bad' });
  assert.deepEqual([wrong.status, wrong.wrongPassword], ['needPassword', true]);
  f = fake([err('CONFLICT', 409, 'VERSION_STALE')]);
  assert.equal((await M.saveRules(f.call, plan, { password: 'pw' })).status, 'stale', 'stale is not retried');
  assert.equal(M.tr('vi', 'rr.passwordHint').includes('mật khẩu'), true);
  assert.deepEqual(Object.keys(M.MSG.en).filter((k) => !(k in M.MSG.vi)), [], 'every word in both languages');
});

// ---- real Fastify + Postgres (oc_app) -------------------------------------------------------------------------------------------
const url = await csdlMoi('oc_t_ob03_r3');
const F = skip ? null : await import('./fixtures/console-fixture.mjs');
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

/** A call(id, input) over the server, shaped like the console client (fresh Idempotency-Key per write, ApiError-like failures). */
const caller = (app, headers) => {
  const R = { 'core.roles.update': ['PATCH', (i) => `/api/v1/roles/${i.key}`], 'core.roles.get': ['GET', (i) => `/api/v1/roles/${i.key}`], 'core.roles.matrix': ['GET', () => '/api/v1/roles/matrix'], 'core.auth.step-up': ['POST', () => '/api/v1/auth/step-up'] };
  let n = 0;
  return async (id, input = {}) => {
    const [method, path] = R[id];
    const { key, ...body } = input;
    const r = await app.inject({ method, url: path(input), headers: { ...headers, ...(method === 'GET' ? {} : { 'idempotency-key': `r3-${(n += 1)}-${Date.now()}` }) }, ...(method === 'GET' ? {} : { payload: id === 'core.auth.step-up' ? input : body }) });
    const j = r.json();
    if (r.statusCode >= 400) throw Object.assign(new Error(j.error?.message), { code: j.error?.code, status: r.statusCode, details: j.error?.details });
    return j.data;
  };
};

test('real path: high-risk grant asks for the password, step-up, then saved; stale version refused; a reader refused; only get + update mounted', { skip }, async () => {
  const who = await F.seedConsoleApp(url);
  // [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — auth now mounts users + roles by default; userAdmin: false keeps this test on what the console path alone mounts
  const s = await F.consoleServer({ userAdmin: false });
  handles.push(s);
  const login = async (p) => { const r = await s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: p }); assert.equal(r.statusCode, 200, r.body); return { authorization: `Bearer ${r.json().data.accessToken}` }; };
  const owner = await login(who.owner);
  const pg = (await import('node:module')).createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { await c.query("INSERT INTO tenant_roles (tenant_id, code, label, kind, created_by) SELECT id, 'r-ho-tro', 'Support', 'job', 'test' FROM tenants WHERE code = 'main'"); } finally { await c.end(); }
  const ops = Object.values((await s.app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers: owner })).json().paths).flatMap((p) => Object.values(p)).map((o) => o['x-bizcity-action']?.id);
  for (const id of ['core.roles.get', 'core.roles.update', 'core.auth.step-up']) assert.ok(ops.includes(id), `${id} mounted for the editor`);
  for (const id of ['core.roles.create', 'core.roles.assign', 'core.roles.revoke', 'core.roles.archive']) assert.ok(!ops.includes(id), `${id} stays off the console path`);
  const call = caller(s.app, owner);
  const detail = await call('core.roles.get', { key: 'r-ho-tro' });
  const ent = { key: 'x.y', access: { list: 'settings:write', view: 'settings:write' } };
  const plan = M.planChange('en', ent, detail, { 'settings:write': 'add' }, 'Support edits settings');
  assert.equal(plan.input.version, 1);
  const first = await M.saveRules(call, plan);
  assert.equal(first.status, 'needPassword', 'settings:write is high risk (L-270)');
  assert.equal((await call('core.roles.get', { key: 'r-ho-tro' })).version, 1, 'nothing saved before the password');
  const wrong = await M.saveRules(call, plan, { password: 'not-the-password-1' });
  assert.deepEqual([wrong.status, wrong.wrongPassword], ['needPassword', true]);
  const ok = await M.saveRules(call, plan, { password: who.owner.password });
  assert.equal(ok.status, 'saved', JSON.stringify(ok.error?.details ?? ok.error?.message ?? ''));
  assert.equal(ok.role.version, 2);
  const m = await call('core.roles.matrix');
  assert.deepEqual(M.ruleCell(m, 'settings:write', 'r-ho-tro'), { cell: 'yes', from: 'allow' }, 'the read view shows the new grant');
  assert.equal((await M.saveRules(call, M.planChange('en', ent, detail, { 'settings:write': 'add' }, 'Again, old version'))).status, 'stale', 'version 1 after a save ⇒ VERSION_STALE, not saved');
  const reader = await login(who.reader);
  const refused = await M.saveRules(caller(s.app, reader), M.planChange('en', ent, { key: 'r-ho-tro', version: 2, rules: [] }, { 'documents:read': 'add' }, 'Reader tries'));
  assert.equal(refused.status, 'forbidden', 'users:write is checked by the server');
});
