// [2026-12-29 01:46 AM Johnny Chu - Chu Hoàng Anh] OB-B1 — lý do phạm vi hệ thống do app đăng ký (app:<module>.<việc>): kiểm khuôn khi đăng ký,
//   lý do chưa đăng ký / lạ bị từ chối TRƯỚC khi mở (không đếm), đếm riêng với lý do của lõi. Trước: withSystemScope nhận chuỗi bất kỳ lúc chạy,
//   app mượn lý do của lõi ('auth.api-key', 'events.metrics') làm số đếm / span nói sai ai mở phạm vi.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob_b1_app_reasons');
const S = url ? await import('../dist/core/security/system-scope.js') : {};
const { db } = url ? await import('../dist/db/client.js') : {};
after(() => db?.destroy());
const { sql } = await import('kysely');

const rejects = (fn, reason) => assert.rejects(fn, (e) => e?.details?.reason === reason, `phải từ chối với ${reason}`);

test('lý do chưa đăng ký / lạ ⇒ từ chối trước khi mở, không đếm', { skip }, async () => {
  const before = JSON.stringify([S.systemScopeUses(), S.appSystemScopeUses?.()]);
  let ran = false;
  for (const r of ['app:obb1.chua-dang-ky', 'auth.whatever', '']) {
    await rejects(() => S.withSystemScope(db, r, async () => { ran = true; }), 'SYSTEM_SCOPE_REASON_UNREGISTERED');
  }
  assert.equal(ran, false, 'fn không chạy');
  assert.equal(JSON.stringify([S.systemScopeUses(), S.appSystemScopeUses?.()]), before, 'không đếm');
});

test('đăng ký sai khuôn ⇒ ném ngay; đúng khuôn ⇒ trả lại chính lý do, đăng ký lại không sao', { skip }, async () => {
  for (const bad of ['auth.api-key', 'app:', 'app:obb1', 'app:Obb1.x', 'app:obb1.', 'app:.x', 'app:obb1.x y', 'apps:obb1.x']) {
    assert.throws(() => S.registerSystemScopeReason(bad), (e) => e?.details?.reason === 'SYSTEM_SCOPE_REASON_INVALID', bad);
  }
  assert.equal(S.registerSystemScopeReason('app:obb1.lookup'), 'app:obb1.lookup');
  assert.equal(S.registerSystemScopeReason('app:obb1.lookup'), 'app:obb1.lookup');
});

test('lý do app đã đăng ký mở phạm vi hệ thống (vai oc_app thấy mọi đơn vị), đếm riêng với lõi', { skip }, async () => {
  const a = await themDonVi(url, 'obb1-ra'); const b = await themDonVi(url, 'obb1-rb');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { for (const t of [a, b]) await c.query("INSERT INTO notifications (tenant_id, source, title, audience_permission) VALUES ($1, 'obb1', 'x', 'obb1:doc')", [t]); }
  finally { await c.end(); }
  const count = (tx) => sql`SELECT count(*)::int AS n FROM notifications WHERE source = 'obb1'`.execute(tx).then((r) => r.rows[0].n);
  assert.equal(await db.transaction().execute(count), 0, 'ngoài phạm vi: RLS đóng');
  S.registerSystemScopeReason('app:obb1.count');
  assert.equal(await S.withSystemScope(db, 'app:obb1.count', count), 2);
  await S.withSystemScope(db, 'events.metrics', async () => undefined);
  assert.equal(S.appSystemScopeUses()['app:obb1.count'], 1);
  assert.equal(S.systemScopeUses()['app:obb1.count'], undefined, 'không lẫn vào số của lõi');
  assert.ok(S.systemScopeUses()['events.metrics'] >= 1);
  assert.equal(S.appSystemScopeUses()['events.metrics'], undefined);
});
