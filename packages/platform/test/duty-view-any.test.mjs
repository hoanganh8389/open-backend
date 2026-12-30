// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:46 AM Johnny Chu - Chu Hoàng Anh] DUTY-VIEW-ANY (open-ketoan L2-02) — `DutyDef.alsoSeeWith`: một ghế chỉ có quyền ký vẫn xem, kiểm, ký được
//   nghĩa vụ của nơi mình (vd cửa hàng trưởng chỉ có quyền đóng ngày); không khai thì như cũ; ghế không có quyền nào thì vẫn bị từ chối. Dữ liệu giả.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip } from './_csdl.mjs';
import { world, tenantTest } from './_workspace.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const W = await world('oc_t_dva');
const test = tenantTest(W);
const { db } = await import('../dist/db/client.js');
const A = await import('../dist/core/actions.js');
const G = await import('../dist/core/workspace/registry.js');
const X = await import('../dist/entity/workspace.js');
const { defineMessages } = await import('../dist/core/i18n.js');

const DAY = '2026-12-20';
const b7 = { type: 'branch', id: '7' }, b8 = { type: 'branch', id: '8' };
defineMessages('dva', { vi: { 'd.day': 'Đóng ngày' } });
const base = {
  ruleVersion: 1, titleKey: 'dva:d.day', seatRole: 'lead', permission: 'wst:read', signPermission: 'wst:sign',
  expected: async () => [{ place: b7 }, { place: b8 }],
  check: async () => ({ result: 'match', madeBy: ['user:90'], sources: [{ key: 's', state: 'complete', asOf: '2026-12-20T10:00:00Z', expected: 1, actual: 1 }] }),
};
G.defineDuty({ ...base, type: 'dva.close-day', alsoSeeWith: ['wst:sign'] });
G.defineDuty({ ...base, type: 'dva.old' });

let lead, viewer, none, n = 0;
const act = (def, input, id, { perms = [], role = 'staff' } = {}) => A.runAction(def, input, { auth: W.auth(id, W.t1, role, perms), requestId: `dva-${++n}`, idempotencyKey: `dva-key-${String(n).padStart(6, '0')}` }).then((r) => r.data);
const owner = (def, input = {}) => act(def, input, 1, { perms: ['documents:write', 'users:write'], role: 'owner' });
const dutyAt = async (type, p) => String((await W.c.query('SELECT id FROM workspace_duties WHERE duty_type = $1 AND place_type = $2 AND place_id = $3', [type, p.type, p.id])).rows[0].id);
const seat = (role, p) => `tenant:${role}@${p.type}:${p.id}`;

before(async () => {
  if (!W.url) return;
  lead = await W.role('lead', ['wst:sign']);
  viewer = await W.role('viewer', ['wst:read']);
  none = await W.role('nobody', ['wst:cost']);
  for (const i of [1, 5, 6, 7]) await W.user(i, i === 1 ? 'owner' : 'staff');
  await W.give(5, lead, 'branch', 7); await W.give(5, lead, 'branch', 7, { purpose: 'approve' });
  await W.give(6, viewer, 'branch', 7, { purpose: 'report' });
  await W.give(7, none, 'branch', 7);
  await owner(X.dutySyncAction, { businessDate: DAY });
});
after(async () => { await W.c?.end(); await db.destroy(); });

test('alsoSeeWith: ghế chỉ có quyền ký xem, kiểm, ký được nghĩa vụ nơi mình', { skip }, async () => {
  const id = await dutyAt('dva.close-day', b7), s = seat(lead, b7);
  const got = await act(X.dutyGetAction, { id, seat: s }, 5);
  assert.equal(got.id, id);
  const v = await act(X.dutyCheckAction, { id, seat: s }, 5);
  assert.equal(v.run.check.result, 'match');
  const signed = await act(X.dutySignAction, { id, seat: s, revision: v.run.revision }, 5);
  assert.equal(signed.state, 'signed');
});

test('alsoSeeWith: đếm ngày chỉ thấy nơi của ghế (cửa hàng 7, không thấy 8)', { skip }, async () => {
  const d = await act(X.workspaceDayAction, { type: 'dva.close-day', seat: seat(lead, b7), businessDate: DAY }, 5);
  assert.deepEqual(d.points.map((p) => `${p.place.type}:${p.place.id}`), ['branch:7']);
});

test('alsoSeeWith không mở nơi khác: ghế cửa hàng 7 không xem, không kiểm được nghĩa vụ cửa hàng 8', { skip }, async () => {
  const id = await dutyAt('dva.close-day', b8);
  assert.equal(await W.reason(act(X.dutyGetAction, { id, seat: seat(lead, b7) }, 5)), 'WS-OUT-OF-SCOPE');
  assert.equal(await W.reason(act(X.dutyCheckAction, { id, seat: seat(lead, b7) }, 5)), 'WS-OUT-OF-SCOPE');
});

test('không khai alsoSeeWith: như cũ, ghế chỉ có quyền ký không xem được (K1)', { skip }, async () => {
  const id = await dutyAt('dva.old', b7), s = seat(lead, b7);
  assert.equal(await W.reason(act(X.dutyGetAction, { id, seat: s }, 5)), 'WS-OUT-OF-SCOPE');
  assert.equal(await W.reason(act(X.dutyCheckAction, { id, seat: s }, 5)), 'WS-OUT-OF-SCOPE');
  assert.equal(await W.reason(act(X.workspaceDayAction, { type: 'dva.old', seat: s, businessDate: DAY }, 5)), 'WS-NOT-ALLOWED');
});

test('quyền xem chính vẫn đủ; ghế không có quyền xem nào vẫn bị từ chối', { skip }, async () => {
  const id = await dutyAt('dva.close-day', b7);
  assert.equal((await act(X.dutyGetAction, { id, seat: seat(viewer, b7) }, 6)).id, id);
  assert.equal(await W.reason(act(X.dutyGetAction, { id, seat: seat(none, b7) }, 7)), 'WS-OUT-OF-SCOPE');
  assert.equal(await W.reason(act(X.workspaceDayAction, { type: 'dva.close-day', seat: seat(none, b7), businessDate: DAY }, 7)), 'WS-NOT-ALLOWED');
});

test('quyền xem không cho ký: ghế chỉ xem không ký được', { skip }, async () => {
  const id = await dutyAt('dva.close-day', b8);
  await W.give(6, viewer, 'branch', 8, { purpose: 'report' });
  const v = await act(X.dutyCheckAction, { id, seat: seat(viewer, b8) }, 6).catch((e) => e);
  const rev = v?.run?.revision ?? 1;
  assert.notEqual(await W.reason(act(X.dutySignAction, { id, seat: seat(viewer, b8), revision: rev }, 6)), 'OK');
});
