// [2026-12-28 11:21 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — đường nền của bộ gửi ra ngoài dưới vai KHÔNG superuser (RLS đóng khi thiếu đơn vị, 0039):
//   kênh tự gửi trả 'more' ⇒ dòng giao được trả ngay (không bị tính lost, không giữ tới hết lease). Trước bản sửa: UPDATE chạy ngoài đơn vị ⇒ 0 dòng ⇒ lost.
//   Webhook app (payload đủ, phân hệ tắt ⇒ skipped) có ở app-webhook.test.mjs, nay chạy dưới vai oc_app.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob_b1_background');
const { emitEvent } = url ? await import('../dist/core/events.js') : {};
const P = url ? await import('../dist/core/peer-delivery.js') : {};
const { db } = url ? await import('../dist/db/client.js') : {};
after(() => db?.destroy());

const CH = 'obb1.more';
const seen = [];
if (url) P.registerOutboundChannel({ id: CH, module: 'obb1', on: ['obb1.viec.da-tao'], blockSubjectOnDead: false,
  async deliver(c) { seen.push(c.event_id); return seen.length === 1 ? { class: 'more' } : { class: 'done' }; } });

test("kênh trả 'more' ⇒ trả dòng giao ngay (không lost), lượt sau giao xong", { skip }, async () => {
  const t = await themDonVi(url, 'obb1');
  const id = await db.transaction().execute((trx) => emitEvent(trx, { tenantId: t, type: 'obb1.viec.da-tao', subject: 'obb1.viec:1', source: 'obb1', data: {}, actor: { kind: 'system', id: 'obb1' } }));
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    const r1 = await P.dispatchPeersOnce({ channels: [CH] });
    assert.equal(r1.lost, 0, JSON.stringify(r1));
    const row = (await c.query('SELECT status, lease_token IS NULL AS free, locked_until IS NULL AS unlocked, next_at <= now() AS due FROM event_deliveries WHERE consumer = $1 AND event_id = $2', [CH, id])).rows[0];
    assert.deepEqual(row, { status: 'pending', free: true, unlocked: true, due: true }, 'trả ngay, không giữ tới hết lease');
    const r2 = await P.dispatchPeersOnce({ channels: [CH] });
    assert.equal(r2.done, 1, JSON.stringify(r2));
    assert.equal((await c.query('SELECT status FROM event_deliveries WHERE consumer = $1 AND event_id = $2', [CH, id])).rows[0].status, 'done');
  } finally { await c.end(); }
});

// [2026-12-28 11:24 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — uninstallModules báo số đơn vị còn bật module: đếm gộp mọi đơn vị qua phạm vi hệ thống 'modules.uninstall-count'.
//   Trước bản sửa: đọc tenant_modules ngoài đơn vị ⇒ RLS giấu dòng "đã tắt" ⇒ đếm cả đơn vị đã tắt.
test('gỡ module: số đơn vị còn bật KHÔNG gồm đơn vị đã tắt (hai đơn vị, một tắt)', { skip }, async () => {
  const L = await import('../dist/core/module-lifecycle.js');
  const a = await themDonVi(url, 'obb1-a'); const b = await themDonVi(url, 'obb1-b');
  const mod = { manifest: { key: 'obb1u', version: '1.0.0' } };
  L.registerModules([mod]);
  assert.deepEqual((await L.installModules([mod], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url })).errors, []);
  await db.transaction().execute((trx) => L.setModuleEnabled(trx, { tenantId: b, key: 'obb1u', enabled: false, by: 'test' }, [mod]));
  const c = new pg.Client({ connectionString: url }); await c.connect();
  let total;
  try {
    total = (await c.query('SELECT count(*)::int AS n FROM tenants')).rows[0].n;
    assert.deepEqual((await c.query("SELECT tenant_id::text AS t, enabled FROM tenant_modules WHERE module_key = 'obb1u'")).rows, [{ t: String(b), enabled: false }], 'setModuleEnabled ghi đúng đơn vị');
  } finally { await c.end(); }
  // [2026-12-28 11:26 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — chiều ngược: disabledModules đọc ngoài đơn vị phải THẤY module đã tắt (đọc rỗng ⇒ "bật" ⇒ module tắt vẫn chạy)
  const { disabledModules, forgetTenantModules } = await import('../dist/core/module-registry.js');
  forgetTenantModules(b);
  assert.equal((await disabledModules(b)).has('obb1u'), true, 'ngoài ngữ cảnh, pool gốc');
  forgetTenantModules(b);
  assert.equal(await db.transaction().execute(async (trx) => (await disabledModules(b, trx)).has('obb1u')), true, 'ngoài ngữ cảnh, giao dịch không đơn vị');
  const r = await L.uninstallModules([mod], ['obb1u'], { by: 'test' });
  assert.deepEqual(r.uninstalled, ['obb1u'], JSON.stringify(r));
  assert.equal(r.enabledTenants.obb1u, total - 1, `${total} đơn vị, một đã tắt (đơn vị ${a} còn bật)`);
});

// [2026-12-28 11:55 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — runOne luôn gắn đơn vị CỦA DÒNG GIAO (c.tenant_id), không giữ đơn vị của người gọi.
//   Trước bản sửa: gọi dispatchPeersOnce trong ngữ cảnh đơn vị A ⇒ dòng giao của B chạy dưới đơn vị A ⇒ RLS giấu dòng B ⇒ lost / giao sai đơn vị.
const CH2 = 'obb1.ab';
const seenAb = [];
if (url) P.registerOutboundChannel({ id: CH2, module: 'obb1', on: ['obb1.ab.da-tao'], blockSubjectOnDead: false,
  async deliver(c) {
    const { currentRequest } = await import('../dist/core/request-context.js');
    seenAb.push({ row: String(c.tenant_id), ctx: currentRequest()?.tenantId });
    return { class: 'done' };
  } });

test('gọi bộ gửi trong ngữ cảnh đơn vị A, dòng giao của đơn vị B ⇒ B được giao đúng, dưới đơn vị B', { skip }, async () => {
  const { withRequestContext } = await import('../dist/core/request-context.js');
  const tA = await themDonVi(url, 'obb1-qa');
  const tB = await themDonVi(url, 'obb1-qb');
  const id = await db.transaction().execute((trx) => emitEvent(trx, { tenantId: tB, type: 'obb1.ab.da-tao', subject: 'obb1.ab:1', source: 'obb1', data: {}, actor: { kind: 'system', id: 'obb1' } }));
  const r = await withRequestContext({ requestId: 'obb1-a', tenantId: String(tA) }, () => P.dispatchPeersOnce({ channels: [CH2] }));
  assert.equal(r.done, 1, JSON.stringify(r));
  assert.equal(r.lost ?? 0, 0, JSON.stringify(r));
  assert.deepEqual(seenAb, [{ row: String(tB), ctx: String(tB) }]);
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { assert.equal((await c.query('SELECT status FROM event_deliveries WHERE consumer = $1 AND event_id = $2', [CH2, id])).rows[0].status, 'done'); }
  finally { await c.end(); }
});
