// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:26 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A3 — hạn mức duyệt áp cho quyền duyệt chưa khai operation; điều kiện người lập chưa tính được thì từ chối.
import assert from 'node:assert/strict';
import { test as plain, after, before } from 'node:test';
import { tenantTest, world } from './_workspace.mjs';
import { skip } from './_csdl.mjs';
const W = await world('oc_t_approve_creator');
const { db } = await import('../dist/db/client.js');
const S = await import('../dist/core/authz/scope.js');
const E = await import('../dist/core/authz/index.js');
const C = await import('../dist/core/authz/catalog.js');
const A = await import('../dist/core/auth.js');
const { assertApprovalCap } = await import('../dist/core/security/approval-cap.js');
const test = tenantTest(W);
A.registerModulePermissions('acx', [
  { key: 'acx:pay-approve', label: 'Approve a payment' }, { key: 'acx:duyet-chi', label: 'Duyệt chi' },
  { key: 'acx:approve-note', label: 'Declared as an update', operation: 'update' }, { key: 'acx:view-approve', label: 'See approvals' }, { key: 'acx:edit', label: 'Edit' },
]);
const can = async (perm, resource, user = 1) => (await S.authorizeDocument(W.auth(user), perm, { branchId: '7', ...resource })).allowed;
before(async () => {
  if (!W.url) return;
  const role = await W.role('acx', ['acx:pay-approve', 'acx:duyet-chi', 'acx:approve-note', 'acx:view-approve', 'acx:edit']);
  await W.user(1); await W.give(1, role, 'tenant', null, { max: 50_000_000 });
  await W.user(2); const own = await W.role('acx-own', []); await W.give(2, own, 'tenant');
  await W.c.query('ALTER TABLE tenant_role_rules DROP CONSTRAINT tenant_role_rules_conditions_check'); // test database only: today the schema stores no rule conditions (like ob03-r2-*)
  await W.c.query(`INSERT INTO tenant_role_rules (tenant_id, tenant_role_id, permission, effect, created_by, conditions) VALUES ($1, $2, 'acx:edit', 'allow', 'user:1', '{"creator":"branch"}')`, [W.t1, own]);
});
after(async () => { await W.c?.end(); await db.destroy(); });

test('the limit of an assignment holds for an approval permission that declares no operation', { skip }, async () => {
  for (const p of ['acx:pay-approve', 'acx:duyet-chi']) {
    assert.equal(await can(p, { amount: 50_000_000 }), true, p); assert.equal(await can(p, { amount: 50_000_001 }), false, p); assert.equal(await can(p, {}), false, `${p}: amount missing`);
  }
});

test('other permissions of the same assignment are not capped; a declared operation wins over the name', { skip }, async () => {
  for (const p of ['acx:edit', 'acx:approve-note', 'acx:view-approve']) assert.equal(await can(p, { amount: 90_000_000 }), true, p);
});

test('a capped person cannot hand out a larger limit on such a permission', { skip }, async () => {
  await assert.rejects(assertApprovalCap(db, W.t1, '1', ['acx:pay-approve'], 60_000_000, 'Role'), (e) => e.details?.amountMax === 50_000_000);
  await assertApprovalCap(db, W.t1, '1', ['acx:pay-approve'], 50_000_000, 'Role');
});

test('creator "branch": refused for single documents and lists, not treated as everyone', { skip }, async () => {
  for (const createdBy of ['user:9', 'user:2']) assert.equal(await can('acx:edit', { branchId: '7', createdBy }, 2), false, createdBy);
  const roles = new Map([['r', { id: 'r', code: 'r', label: 'r', kind: 'job', isActive: true, rules: [{ id: '1', pattern: 'acx:edit', effect: 'allow', conditions: { creator: 'branch' } }] }]]);
  const input = { principal: { kind: 'user', id: '2' }, permission: 'acx:edit', now: new Date(), authzVersion: 0, catalog: await S.permissionCatalog(), roles,
    assignments: [{ id: 'a', principalKind: 'user', principalId: '2', roleId: 'r', scopes: [{ kind: 'all' }], purposes: ['operate'] }] };
  assert.equal(E.creatorLimit(input), 'none');
  roles.get('r').rules[0].conditions.creator = 'all'; assert.equal(E.creatorLimit(input), 'any');
  roles.get('r').rules[0].conditions.creator = 'self'; assert.equal(E.creatorLimit(input), 'self');
});

plain('the stored meaning hash does not move, so a saved snapshot keeps its status', () => {
  const def = C.codePermissions().find((d) => d.key === 'acx:pay-approve');
  assert.equal(def.operation, undefined);
  const e = C.buildCatalog([def], [{ permission_key: def.key, meaning_hash: C.meaningHash(def), status: 'active' }]).get(def.key);
  assert.deepEqual([e.operation, e.status, e.hash], ['approve', 'active', C.meaningHash(def)]);
});
