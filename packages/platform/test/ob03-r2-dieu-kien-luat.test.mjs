// [2026-12-29 02:38 AM Johnny Chu - Chu Hoàng Anh] OB03-R2-COND — điều kiện của luật lưu trong tenant_role_rules.conditions: phòng thủ nhiều lớp, KHÔNG có lộ hiện tại
//   (CHECK tenant_role_rules_conditions_check ở 0001 chỉ cho {}). Test bỏ CHECK trên CSDL thử để chứng minh: nếu ràng buộc ấy đổi, điều kiện được áp
//   (creator self, edit_window_days) chứ không lặng lẽ bỏ qua; điều kiện sai ⇒ luật Cho không cấp gì (cả tập quyền), luật Cấm vẫn cấm. Postgres thật, oc_app.
//   Trước: loadRoles không đọc cột conditions ⇒ luật "chỉ của mình" cho cả phiếu người khác.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip } from './_csdl.mjs';
import { world } from './_workspace.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const W = await world('oc_t_ob03_r2_cond');
const { registerModulePermissions } = await import('../dist/core/auth.js');
const { authorizeDocument } = W.url ? await import('../dist/core/authz/scope.js') : {};
const { loadExtraAuthz, forgetAllRoles } = W.url ? await import('../dist/core/security/role-assignments.js') : {};
const { parseRuleConditions } = await import('../dist/core/authz/store.js');
const { db } = W.url ? await import('../dist/db/client.js') : {};
const { withKnownTenant } = await import('../dist/core/security/tenant-bind.js');

registerModulePermissions('obrc', ['obrc:sua', 'obrc:xem', 'obrc:duyet', 'obrc:xoa'].map((key) => ({ key, label: key, roles: [] })));

const ngay = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
let nv;
const quyet = async (perm, resource) => { const d = await authorizeDocument(nv, perm, resource, 'operate', db); return d.allowed ? 'OK' : d.reasonCode; };

before(async () => {
  if (!W.url) return;
  await W.c.query('ALTER TABLE tenant_role_rules DROP CONSTRAINT tenant_role_rules_conditions_check'); // chỉ trên CSDL thử: mô phỏng ràng buộc đã đổi
  const vai = await W.role('obrc-vai', []);
  const them = (perm, effect, cond) => W.c.query("INSERT INTO tenant_role_rules (tenant_id, tenant_role_id, permission, effect, conditions, created_by) VALUES ($1, $2, $3, $4, $5::jsonb, 'user:1')", [W.t1, vai, perm, effect, JSON.stringify(cond)]);
  await them('obrc:sua', 'allow', { creator: 'self' });
  await them('obrc:xem', 'allow', {});
  await them('obrc:duyet', 'allow', { edit_window_days: 0 });
  await them('obrc:xoa', 'allow', { creator: 'everyone' });          // sai khuôn
  await them('documents:write', 'deny', { amount_max: 'nhiều' });   // luật Cấm sai khuôn
  await W.user(51);
  await W.give(51, vai, 'tenant');
  forgetAllRoles?.();
  nv = W.auth(51, W.t1, 'staff', ['obrc:sua', 'obrc:xem', 'obrc:duyet', 'obrc:xoa']);
});
after(async () => { await W.c?.end(); await db?.destroy(); });

test('creator self lưu trong CSDL: phiếu của mình ⇒ được; của người khác ⇒ AUTHZ-CONDITION', { skip }, async () => {
  assert.equal(await quyet('obrc:sua', { createdBy: 'user:51' }), 'OK');
  assert.equal(await quyet('obrc:sua', { createdBy: 'user:52' }), 'AUTHZ-CONDITION');
});

test('edit_window_days lưu trong CSDL: lập hôm nay ⇒ được; 3 ngày trước ⇒ AUTHZ-CONDITION; thiếu giờ lập ⇒ đóng', { skip }, async () => {
  assert.equal(await quyet('obrc:duyet', { createdBy: 'user:9', createdAt: ngay(0) }), 'OK');
  assert.equal(await quyet('obrc:duyet', { createdBy: 'user:9', createdAt: ngay(3) }), 'AUTHZ-CONDITION');
  assert.equal(await quyet('obrc:duyet', { createdBy: 'user:9' }), 'AUTHZ-CONDITION');
});

test('{} = không điều kiện, như trước', { skip }, async () => {
  assert.equal(await quyet('obrc:xem', { createdBy: 'user:52', createdAt: ngay(30) }), 'OK');
});

test('điều kiện sai khuôn ⇒ luật Cho không cấp (bộ tính và tập quyền); luật Cấm sai khuôn vẫn cấm', { skip }, async () => {
  assert.equal(await quyet('obrc:xoa', { createdBy: 'user:51' }), 'AUTHZ-NO-ALLOW');
  const extra = await withKnownTenant(db, W.t1, () => loadExtraAuthz('51', db));
  assert.ok(!extra.allow.includes('obrc:xoa'), 'không vào tập quyền');
  assert.ok(extra.allow.includes('obrc:sua'));
  assert.ok(extra.deny.includes('documents:write'), 'luật Cấm vẫn cấm');
});

test('parseRuleConditions: khuôn AuthzConditions, khoá lạ / kiểu sai ⇒ từ chối', () => {
  assert.deepEqual(parseRuleConditions({}), { ok: true });
  assert.deepEqual(parseRuleConditions(null), { ok: true });
  assert.deepEqual(parseRuleConditions({ creator: 'self', edit_window_days: 0 }), { ok: true, conditions: { creator: 'self', edit_window_days: 0 } });
  for (const bad of [[], 'x', { creator: 'everyone' }, { la: 1 }, { edit_window_days: -1 }, { amount_max: 1.5 }, { view_window_days: '3' }, { step_up_minutes: 0 }]) {
    assert.equal(parseRuleConditions(bad).ok, false, JSON.stringify(bad));
  }
});
