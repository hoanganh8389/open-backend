// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 09:58 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A1 — quyền toàn đơn vị + Cấm tại một nơi: đường cho phép theo nơi trả lời như requireDocument (SI-02).
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { tenantTest, world } from './_workspace.mjs';
import { skip } from './_csdl.mjs';
const W = await world('oc_t_placed_deny');
const { db } = await import('../dist/db/client.js');
const S = await import('../dist/core/authz/scope.js');
const Sh = await import('../dist/core/authz/shadow.js');
const A = await import('../dist/core/auth.js');
const { extraAuthz } = await import('../dist/core/security/role-assignments.js');
const { setSetting, getSetting } = await import('../dist/core/settings.js');
const test = tenantTest(W);
const S7 = { branchId: '7', orgPath: 'V1' }, S8 = { branchId: '8', orgPath: 'V2' };
let see, ban;
/** the caller as resolveAuth builds it: effective set read from the database */
const session = async (u) => { const x = await extraAuthz(String(u), db); return { ...W.auth(u), roles: ['staff', ...x.roles], permissions: A.effectivePermissionsWithTenantRoles(['staff'], x) }; };
const mode = (v) => W.c.query(`INSERT INTO setting_values (id, tenant_id, key, scope_type, scope_id, value, version, created_by)
  SELECT (SELECT coalesce(max(id), 0) + 1 FROM setting_values), $1, $2, 'tenant', '', $3, (SELECT coalesce(max(version), 0) + 1 FROM setting_values WHERE tenant_id = $1 AND key = $2), 'test'`, [W.t1, S.PLACED_DENY_KEY, JSON.stringify(v)]);
const guard = async (auth, places) => { let asked = 0; try { await S.requireScope('wst:read', () => { asked++; return places; })({ auth }, {}); return { ok: true, asked }; } catch (e) { return { ok: false, code: e.code, asked }; } };
before(async () => {
  if (!W.url) return;
  see = await W.role('see', ['wst:read']); ban = await W.role('ban', ['!wst:read'], 'restriction');
  await W.user(1); await W.give(1, see, 'tenant'); await W.give(1, ban, 'branch', 8);
  await W.user(2); await W.give(2, see, 'tenant');
  await W.user(3); await W.give(3, see, 'tenant'); await W.give(3, ban, 'tenant', null, { purpose: 'report' });
  await W.user(4); await W.give(4, see, 'tenant'); await W.give(4, ban, 'branch', 8, { until: new Date(Date.now() - 60_000).toISOString(), from: new Date(Date.now() - 120_000).toISOString() });
});
after(async () => { await W.c?.end(); await db.destroy(); });

test('shadow (default): old answer, the difference is recorded', { skip }, async () => {
  const a = await session(1); assert.ok(a.permissions.has('wst:read')); Sh.resetShadowStats();
  assert.equal((await S.authorizeScoped(a, 'wst:read', S8)).allowed, true);
  assert.deepEqual(await S.allowedScope(a, 'wst:read', 'operate'), { all: true });
  const st = Sh.shadowStats(W.t1);
  assert.equal(st.counters.only_legacy, 2); assert.equal(st.recent.at(-1).engineReason, 'AUTHZ-DENIED-BY-RULE');
  Sh.resetShadowStats(); await S.authorizeScoped(a, 'wst:read', S7); assert.equal(Sh.shadowStats(W.t1).counters.only_legacy, 0);
});

test('on: the denied place is refused, the others stay open, and it agrees with requireDocument', { skip }, async () => {
  await mode('on'); const a = await session(1);
  for (const [r, want] of [[S7, true], [S8, false], [{ warehouseId: '80', branchId: '8', orgPath: 'V2' }, false], [{}, false]]) {
    const d = await S.authorizeScoped(a, 'wst:read', r);
    assert.equal(d.allowed, want, JSON.stringify(r)); assert.equal((await S.authorizeDocument(a, 'wst:read', r)).allowed, want);
  }
  await assert.rejects(S.allowedScope(a, 'wst:read', 'operate'), (e) => e.code === 'VALIDATION_ERROR');
  assert.deepEqual(await guard(a, S7), { ok: true, asked: 1 });
  assert.deepEqual(await guard(a, [S7, S8]), { ok: false, code: 'FORBIDDEN', asked: 1 });
});

test('on: nobody else changes — no deny, ended deny, API key, external session', { skip }, async () => {
  for (const u of [2, 4]) { const a = await session(u); assert.deepEqual(await guard(a, S8), { ok: true, asked: 0 }); assert.deepEqual(await S.allowedScope(a, 'wst:read', 'operate'), { all: true }); }
  const key = { ...W.auth(1, W.t1, null, ['wst:read']), kind: 'apikey', actor: 'apikey:9', roles: undefined };
  assert.equal((await S.authorizeScoped(key, 'wst:read', S8)).allowed, true); assert.deepEqual(await S.allowedScope(key, 'wst:read'), { all: true });
});

test('on: a deny for reports only empties the report scope and leaves work alone', { skip }, async () => {
  const a = await session(3);
  assert.deepEqual(await S.allowedScope(a, 'wst:read', 'report'), { all: false, branchIds: [], warehouseIds: [], orgPaths: [] });
  assert.deepEqual(await S.allowedScope(a, 'wst:read', 'operate'), { all: true });
});

test('off: the old answer and nothing recorded', { skip }, async () => {
  await mode('off'); Sh.resetShadowStats();
  assert.equal((await S.authorizeScoped(await session(1), 'wst:read', S8)).allowed, true); assert.equal(Sh.shadowStats(W.t1).counters.only_legacy, 0);
});
