// [2026-12-28 04:59 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — kiểm hai phát hiện audit trên Postgres thật:
//   (a) "dispatcher không đếm lỗi ⇒ handler luôn ném bị thử lại mãi": ca 1 khoá hành vi đúng (đếm lần thử, dead, ngừng gọi, thấy qua core.events.status);
//       ca 2: handler làm SẬP tiến trình — từ L-259 mỗi lần sập vẫn mất một lượt (nhận + giữ chỗ trước handler) ⇒ dead sau maxAttempts.
//   (b) "notify-rules gửi trong giao dịch": giao dịch nghiệp vụ huỷ ⇒ không có sự kiện nên không gửi (ca 3, khoá hành vi đúng); nhưng trong giao dịch GIAO VIỆC
//       một người nhận sau lỗi làm mất dấu "đã gửi" của người trước ⇒ thử lại gửi lần hai (ca 4, L-258, đỏ trước khi sửa).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, skip, trongDonVi } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app'; // [2026-12-29 05:12 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OCAPP — chạy dưới vai ứng dụng (RLS thật), như mọi test lõi
const url = await csdlMoi('oc_t_ob_l3');
const { emitEvent, defineSubscriber, registerSubscribers, dispatchOnce, eventStatus } = await import('../dist/core/events.js');
const N = await import('../dist/core/notify-rules.js');
const { db } = await import('../dist/db/client.js');
// [2026-12-28 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB13 — kênh ngoài của notify-rules nay giao bằng dispatchPeersOnce (gửi ngoài giao dịch giao việc)
const { dispatchPeersOnce } = await import('../dist/core/peer-delivery.js');
const ngoai = () => dispatchPeersOnce({ channels: ['obl3.bao.webhook'] });

let goiNem = 0;
const nem = defineSubscriber({ id: 'obl3.nem', module: 'obl3', on: ['obl3.nem.da-tao'], async handle() { goiNem += 1; throw new Error('obl3 luôn hỏng'); } });
// Bên phát phải biết subscriber để emitEvent tạo việc giao; handler thật (làm sập) chạy ở tiến trình con.
const sap = defineSubscriber({ id: 'obl3.sap', module: 'obl3', on: ['obl3.sap.da-tao'], retry: { maxAttempts: 5, baseDelayMs: 0, maxDelayMs: 0 }, async handle() { throw new Error('chỉ chạy ở tiến trình con'); } });

const gui = [];
let hongLanDau = true;
N.registerNotificationChannel({
  channel: 'webhook', async configured() { return true; },
  async send(_trx, m) {
    if (m.userId === '12' && hongLanDau) { hongLanDau = false; throw new Error('nhà cung cấp tạm lỗi'); }
    gui.push(`${m.userId}|${m.idempotencyKey}`);
  },
});
const quyTac = N.defineNotificationRule({ id: 'obl3.bao', module: 'obl3', on: 'obl3.don.da-tao', to: () => ['11', '12'], title: 'Đơn mới', channels: ['webhook'] });

let t, c;
before(async () => {
  if (!url) return;
  t = await themDonVi(url, 'obl3');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const id of [11, 12]) await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'owner', true)", [id, t, `u${id}@obl3.vn`]);
  registerSubscribers([nem, sap, ...quyTac]);
});
after(async () => { await c?.end(); await db.destroy(); });

const phat = (type, subject, data) => db.transaction().execute((trx) => emitEvent(trx, { tenantId: t, type, subject, source: 'obl3', data, actor: { kind: 'system', id: 'obl3' } }));
const denHan = (consumer) => c.query("UPDATE event_deliveries SET next_at = now() - interval '1 second' WHERE consumer = $1 AND status = 'pending'", [consumer]);
const viec = async (consumer) => (await c.query('SELECT status, attempts, last_error FROM event_deliveries WHERE consumer = $1', [consumer])).rows;

test('(a) handler luôn ném: mỗi lần đếm một lượt, hết maxAttempts (mặc định 8) ⇒ dead, không gọi nữa, thấy qua core.events.status', { skip }, async () => {
  await phat('obl3.nem.da-tao', 'obl3:nem', {});
  for (let i = 0; i < 12; i++) { await dispatchOnce({ tenantId: t, consumers: ['obl3.nem'] }); await denHan('obl3.nem'); }
  assert.equal(goiNem, 8, 'gọi đúng 8 lần rồi dừng (không vòng lặp vô hạn)');
  const [v] = await viec('obl3.nem');
  assert.equal(v.status, 'dead'); assert.equal(v.attempts, 8); assert.match(v.last_error, /obl3 luôn hỏng/);
  const st = await trongDonVi(db, t, (trx) => eventStatus(trx, t));
  assert.deepEqual(st.find((x) => x.consumer === 'obl3.nem')?.dead, 1, 'việc dead hiện ở core.events.status');
});

const WORKER = fileURLToPath(new URL('./fixtures/ob-l3-crash-worker.mjs', import.meta.url));
const chayCon = () => new Promise((ok, no) => {
  const ch = spawn(process.execPath, [WORKER], { env: { ...process.env, OBL3_TENANT: t }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; ch.stdout.on('data', (b) => { out += b; }); ch.stderr.on('data', (b) => { out += b; });
  ch.on('error', no); ch.on('exit', (code) => ok({ code, out }));
});

// [2026-12-28 05:40 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-259 đã sửa (nhận + giữ chỗ trước handler): ca todo thành ca thật
test('(a′) handler làm SẬP tiến trình: mỗi lần sập mất một lượt ⇒ sau maxAttempts (5) lần sập thì dead, không chạy handler lần thứ 6 — L-259', { skip, timeout: 90_000 }, async () => {
  await phat('obl3.sap.da-tao', 'obl3:sap', {});
  let sapLan = 0; let handled = 0;
  const t0 = Date.now();
  // Mỗi lần sập để lại giữ chỗ CLAIM_LEASE_MS (1 s) ⇒ lần chạy sau đợi hết giữ chỗ mới nhận lại được (thời gian thật, không sửa tay CSDL).
  while (Date.now() - t0 < 80_000) {
    const r = await chayCon();
    if (r.out.includes('HANDLE')) handled += 1;
    if (r.code === 7) sapLan += 1;
    if ((await viec('obl3.sap'))[0].status === 'dead') break;
    if (r.code !== 7) await new Promise((ok) => setTimeout(ok, 500));
  }
  const [v] = await viec('obl3.sap');
  assert.equal(sapLan, 5, 'sập đúng maxAttempts = 5 lần rồi dừng');
  assert.equal(handled, 5, 'handler chạy đúng 5 lần (lần nhận thứ 6 chuyển dead, không chạy)');
  assert.equal(v.status, 'dead', `status=${v.status} attempts=${v.attempts}`);
  assert.equal(v.attempts, 5);
  assert.match(v.last_error, /crash/);
  const r6 = await chayCon();
  assert.equal(r6.code, 0, 'việc dead không còn làm sập tiến trình mới');
});

test('(b) giao dịch nghiệp vụ huỷ ⇒ không có sự kiện ⇒ không gửi gì', { skip }, async () => {
  await assert.rejects(db.transaction().execute(async (trx) => {
    await emitEvent(trx, { tenantId: t, type: 'obl3.don.da-tao', subject: 'obl3.don:huy', source: 'obl3', data: { id: 'huy' }, actor: { kind: 'system', id: 'obl3' } });
    throw new Error('huỷ giao dịch nghiệp vụ');
  }), /huỷ giao dịch/);
  await ngoai();
  assert.deepEqual(gui, [], 'không gửi khi giao dịch gốc huỷ');
  assert.equal((await c.query("SELECT count(*)::int n FROM event_outbox WHERE subject = 'obl3.don:huy'")).rows[0].n, 0);
});

test('(b′) người nhận thứ hai lỗi ⇒ thử lại KHÔNG gửi lại người thứ nhất (dấu "đã gửi" không bị huỷ theo giao dịch giao việc) — L-258', { skip }, async () => {
  const ev = await phat('obl3.don.da-tao', 'obl3.don:1', { id: 1 });
  const r1 = await ngoai();
  assert.equal(r1.retry, 1, 'lần đầu: người 12 lỗi ⇒ việc giao hẹn thử lại');
  assert.deepEqual(gui, [`11|obl3.bao:${ev}:11:webhook`]);
  const sauLoi = (await c.query("SELECT user_id::text u, status FROM notification_deliveries WHERE rule_id = 'obl3.bao' ORDER BY user_id")).rows;
  assert.deepEqual(sauLoi, [{ u: '11', status: 'sent' }], 'đã gửi cho 11 thì dấu "sent" phải còn dù giao dịch giao việc huỷ');
  await denHan('obl3.bao.webhook');
  const r2 = await ngoai();
  assert.equal(r2.done, 1);
  assert.deepEqual(gui, [`11|obl3.bao:${ev}:11:webhook`, `12|obl3.bao:${ev}:12:webhook`], 'mỗi người đúng một lần gửi');
  const cuoi = (await c.query("SELECT user_id::text u, status FROM notification_deliveries WHERE rule_id = 'obl3.bao' ORDER BY user_id")).rows;
  assert.deepEqual(cuoi, [{ u: '11', status: 'sent' }, { u: '12', status: 'sent' }]);
});
