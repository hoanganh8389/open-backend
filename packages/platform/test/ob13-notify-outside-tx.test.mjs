// [2026-12-28 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB13 — notify-rules gửi kênh ngoài NGOÀI giao dịch giao việc (claim ⇒ gửi ⇒ chốt của peer-delivery):
//   (1) bộ gửi chậm / treo không giữ giao dịch hay khoá dòng event_deliveries; (2) lỗi + thử lại ⇒ mỗi người nhận đúng một lần gửi;
//   (3) giao dịch nghiệp vụ huỷ ⇒ không gửi gì. Postgres thật.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob13_notify');
const { emitEvent, registerSubscribers, dispatchOnce } = await import('../dist/core/events.js');
const { dispatchPeersOnce } = await import('../dist/core/peer-delivery.js');
const N = await import('../dist/core/notify-rules.js');
const { db } = await import('../dist/db/client.js');

const gui = [];
let chan = null; // { reached, release } — bộ gửi treo tới khi release()
const hong = new Set(); // userId sẽ lỗi ở lần gửi kế
N.registerNotificationChannel({
  channel: 'zalo', async configured() { return true; },
  async send(_trx, m) {
    if (chan) { chan.reached(); await chan.wait; }
    if (hong.has(m.userId)) { hong.delete(m.userId); throw new Error('nhà cung cấp tạm lỗi'); }
    gui.push(`${m.userId}|${m.eventId}`);
  },
});
const CH = 'ob13.bao.zalo';
const quyTac = N.defineNotificationRule({ id: 'ob13.bao', module: 'ob13', on: 'ob13.don.da-tao', to: (e) => e.data.to, title: 'Đơn mới', channels: ['zalo'] });

let t, c;
before(async () => {
  if (!url) return;
  t = await themDonVi(url, 'ob13');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const id of [31, 32, 33]) await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'owner', true)", [id, t, `u${id}@ob13.vn`]);
  registerSubscribers(quyTac);
});
after(async () => { await c?.end(); await db.destroy(); });

const phat = (subject, to) => db.transaction().execute((trx) => emitEvent(trx, { tenantId: t, type: 'ob13.don.da-tao', subject, source: 'ob13', data: { to }, actor: { kind: 'system', id: 'ob13' } }));
const giao = async (ev) => (await c.query('SELECT status, attempts, lease_token IS NOT NULL AS held FROM event_deliveries WHERE consumer = $1 AND event_id = $2', [CH, ev])).rows[0];

test('(1) bộ gửi treo: không giao dịch nào mở, dòng giao việc không bị khoá; xong thì chốt done', { skip }, async () => {
  const ev = await phat('ob13.don:1', ['31']);
  assert.equal((await dispatchOnce({ tenantId: t })).done, 0, 'dispatcher nội bộ không chạm kênh ngoài');
  let reached; const toi = new Promise((ok) => { reached = ok; });
  let release; chan = { reached, wait: new Promise((ok) => { release = ok; }) };
  const chay = dispatchPeersOnce({ channels: [CH] });
  await toi; // bộ gửi đang chờ nhà cung cấp
  const mo = (await c.query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state LIKE 'idle in transaction%'")).rows[0].n;
  assert.equal(mo, 0, 'không có giao dịch nào mở trong lúc gửi');
  await c.query('BEGIN');
  const khoa = await c.query("SELECT status FROM event_deliveries WHERE consumer = $1 AND event_id = $2 FOR UPDATE NOWAIT", [CH, ev]);
  assert.equal(khoa.rows[0].status, 'pending', 'dòng giao việc khoá được ngay (NOWAIT) — không ai giữ khoá dòng');
  await c.query('ROLLBACK');
  assert.equal((await giao(ev)).held, true, 'việc đang được giữ chỗ bằng lease (không bằng khoá)');
  chan = null; release();
  assert.equal((await chay).done, 1);
  assert.deepEqual(gui, [`31|${ev}`]);
  const g = await giao(ev);
  assert.equal(g.status, 'done'); assert.equal(g.held, false);
});

test('(2) người giữa lỗi ⇒ thử lại; mỗi người đúng một lần gửi, dấu sent đủ', { skip }, async () => {
  gui.length = 0;
  const ev = await phat('ob13.don:2', ['31', '32', '33']);
  await dispatchOnce({ tenantId: t });
  hong.add('32');
  const r1 = await dispatchPeersOnce({ channels: [CH] });
  assert.equal(r1.retry, 1);
  assert.deepEqual(gui, [`31|${ev}`]);
  assert.equal((await giao(ev)).status, 'pending');
  await c.query("UPDATE event_deliveries SET next_at = now() - interval '1 second' WHERE consumer = $1 AND event_id = $2", [CH, ev]);
  const r2 = await dispatchPeersOnce({ channels: [CH] });
  assert.equal(r2.done, 1);
  assert.deepEqual(gui, [`31|${ev}`, `32|${ev}`, `33|${ev}`], 'mỗi người một lần');
  // chạy lại lần nữa (như giao lại): không gửi thêm
  await c.query("UPDATE event_deliveries SET status = 'pending', next_at = now(), done_at = NULL WHERE consumer = $1 AND event_id = $2", [CH, ev]);
  assert.equal((await dispatchPeersOnce({ channels: [CH] })).done, 1);
  assert.equal(gui.length, 3);
  const dv = (await c.query("SELECT user_id::text u, status FROM notification_deliveries WHERE event_id = $1 ORDER BY user_id", [ev])).rows;
  assert.deepEqual(dv, [{ u: '31', status: 'sent' }, { u: '32', status: 'sent' }, { u: '33', status: 'sent' }]);
});

test('(3) giao dịch nghiệp vụ huỷ ⇒ không có việc giao, không gửi gì', { skip }, async () => {
  gui.length = 0;
  await assert.rejects(db.transaction().execute(async (trx) => {
    await emitEvent(trx, { tenantId: t, type: 'ob13.don.da-tao', subject: 'ob13.don:huy', source: 'ob13', data: { to: ['31'] }, actor: { kind: 'system', id: 'ob13' } });
    throw new Error('huỷ giao dịch nghiệp vụ');
  }), /huỷ giao dịch/);
  await dispatchOnce({ tenantId: t });
  const r = await dispatchPeersOnce({ channels: [CH] });
  assert.equal(r.done + r.retry + r.dead, 0);
  assert.deepEqual(gui, []);
  assert.equal((await c.query("SELECT count(*)::int n FROM event_outbox WHERE subject = 'ob13.don:huy'")).rows[0].n, 0);
});
