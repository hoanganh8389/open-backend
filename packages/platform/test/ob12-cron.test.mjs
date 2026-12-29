// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2 cron (chủ quyết 2026-12-29, PHASE-009 Q009-29): lịch `every: { cron, tz?, missed? }` trên đồng hồ +
//   dispatcher sẵn có (tickClock → event_outbox → dispatchOnce), Postgres thật, vai oc_app (csdlMoi đặt DB_SET_ROLE). Không bảng mới, không hẹn giờ mới.
//   Đỏ trước: trên mã cũ defineSchedule ném "every không rõ" ở cấp tệp ⇒ mọi ca hỏng.
//   Ca: phân tích cron + luật ngày/thứ; giờ mùa (giờ không tồn tại bỏ qua, giờ lặp chạy một lần); lượt lỡ latest / skip; hai TIẾN TRÌNH cùng tick ⇒ một lượt
//   mỗi (đơn vị, slot); gắn đơn vị mỗi lượt; tạm dừng = tắt module; core.jobs.cancel huỷ một lượt chờ (bằng chứng, lỗi có mã + cách sửa, không huỷ chéo đơn vị).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, nguoi, ma, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob12_cron');
const J = await import('../dist/core/jobs.js');
const C = await import('../dist/core/jobs-cron.js');
const A = await import('../dist/core/jobs-actions.js');
const EV = await import('../dist/core/events.js');
const { forgetTenantModules } = await import('../dist/core/module-registry.js');
const { runAction } = await import('../dist/core/actions.js');
const { db } = await import('../dist/db/client.js');

const chay = []; // [id, tenant, kind, slot, minute]
const ghi = (id) => async (ctx, run) => { chay.push([id, ctx.tenantId, run.kind, run.slot, run.minute]); };
const S = {
  moiGio: J.defineSchedule({ id: 'thucron.moi-gio', module: 'thucron', every: { cron: '0 * * * *' }, handle: ghi('thucron.moi-gio') }),
  boQua: J.defineSchedule({ id: 'thucron.bo-qua', module: 'thucron', every: { cron: '0 * * * *', missed: 'skip' }, handle: ghi('thucron.bo-qua') }),
  ny: J.defineSchedule({ id: 'thucron.new-york', module: 'thucron', every: { cron: '30 1 * * *', tz: 'America/New_York' }, handle: ghi('thucron.new-york') }),
  tat: J.defineSchedule({ id: 'thucron-tat.moi-gio', module: 'thucron-tat', every: { cron: '0 * * * *' }, handle: ghi('thucron-tat.moi-gio') }),
  huy: J.defineSchedule({ id: 'thucron.de-huy', module: 'thucron', every: { cron: '15 9 * * *' }, handle: ghi('thucron.de-huy') }),
};
J.registerJobs(Object.values(S));

let c, t1, t2;
let so = 0;
/** Mỗi ca DB một cặp đơn vị mới: lượt bù (latest) của ca trước không lẫn vào ca sau. */
const capMoi = async () => { t1 = await themDonVi(url, `cron-${++so}a`); t2 = await themDonVi(url, `cron-${so}b`); };
before(async () => { if (!url) return; c = new pg.Client({ connectionString: url }); await c.connect(); });
after(async () => { await c?.end(); await db.destroy(); });
const giao = async () => { for (let i = 0; i < 20; i++) { const r = await EV.dispatchOnce({ limit: 200 }); if (!r.done && !r.failed && !r.skipped && !r.duplicate) return; } };
const dongHo = async (isoUtc) => { await EV.tickClock(new Date(isoUtc), { tenantIds: [t1, t2] }); await giao(); };
const cua = (id, t) => chay.filter((x) => x[0] === id && x[1] === t);
const fires = async (type, t) => (await c.query('SELECT data->>\'slot\' AS slot, data->>\'kind\' AS kind FROM event_outbox WHERE type = $1 AND tenant_id = $2 ORDER BY seq', [type, t])).rows;
let k = 0;
const goi = (def, input, auth) => runAction(def, input, { auth, requestId: `r-cron-${++k}`, idempotencyKey: `khoa-cron-${String(k).padStart(4, '0')}` });

test('phân tích cron: 5 trường, khoảng / bước / danh sách, thứ 7 = Chủ nhật; ngày và thứ cùng giới hạn ⇒ khớp một trong hai; sai khuôn ⇒ ném', () => {
  const s = C.parseCron('*/20 9-17/4 1,15 * 7');
  assert.deepEqual([...s.minute.set], [0, 20, 40]);
  assert.deepEqual([...s.hour.set], [9, 13, 17]);
  assert.ok(s.dow.set.has(0) && !s.dow.set.has(7));
  const t = (day, dow) => ({ month: 6, day, hour: 9, minute: 0, dow });
  assert.equal(C.cronMatches(s, t(1, 3)), true, 'ngày 1 khớp dù không phải Chủ nhật');
  assert.equal(C.cronMatches(s, t(2, 0)), true, 'Chủ nhật khớp dù không phải ngày 1/15');
  assert.equal(C.cronMatches(s, t(2, 3)), false);
  assert.equal(C.cronMatches(C.parseCron('0 9 * * 1'), t(1, 3)), false, 'ngày là * ⇒ chỉ thứ quyết');
  for (const bad of ['* * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '*/0 * * * *', '5-1 * * * *', 'a * * * *', '@daily']) assert.throws(() => C.parseCron(bad), /cron/, bad);
  const h = async () => {};
  assert.throws(() => J.defineSchedule({ id: 'thucron.x', module: 'thucron', every: { cron: '0 * * * *', missed: 'all' }, handle: h }), /không có 'all'/);
  assert.throws(() => J.defineSchedule({ id: 'thucron.x', module: 'thucron', every: { cron: '0 * * * *', tz: 'Mars/Olympus' }, handle: h }), /múi giờ/);
  assert.throws(() => J.defineSchedule({ id: 'thucron.x', module: 'thucron', every: { cron: '0 0 0 * *' }, handle: h }), /ngoài khoảng/);
});

test('giờ mùa (America/New_York): 02:30 ngày nhảy giờ không tồn tại ⇒ không có lượt; 01:30 ngày lùi giờ xảy ra hai lần ⇒ một lượt', () => {
  const xuan = C.cronSlots(C.parseCron('30 2 * * *'), 'America/New_York', new Date('2026-03-07T12:00:00Z'), new Date('2026-03-09T12:00:00Z')).map((x) => x.slot);
  assert.deepEqual(xuan, ['2026-03-09T02:30'], '2026-03-08 02:30 không tồn tại ⇒ bỏ qua');
  const thu = C.cronSlots(C.parseCron('30 1 * * *'), 'America/New_York', new Date('2026-11-01T04:00:00Z'), new Date('2026-11-01T08:00:00Z'));
  assert.deepEqual(thu.map((x) => [x.slot, x.at.toISOString()]), [['2026-11-01T01:30', '2026-11-01T05:30:00.000Z']], 'lần đầu (EDT) thắng');
  assert.deepEqual(C.cronSlots(C.parseCron('30 1 * * *'), 'America/New_York', new Date('2026-11-01T06:00:00Z'), new Date('2026-11-01T07:00:00Z')), [], 'lần lặp (EST) một mình trong cửa sổ cũng không ra');
});

test('lượt lỡ (hàm thuần): latest bù đúng lượt gần nhất trong một chu kỳ (≤ 24 giờ) với kind catch-up; skip không bù; đúng giờ là clock', () => {
  const gio = { cron: '0 * * * *' };
  assert.deepEqual(C.cronDue(gio, new Date('2026-12-20T03:00:40Z')).map((x) => [x.slot, x.kind]), [['2026-12-20T10:00', 'clock']], 'trễ < 2 phút = đúng giờ (giờ VN)');
  assert.deepEqual(C.cronDue(gio, new Date('2026-12-20T03:30:00Z')).map((x) => [x.slot, x.kind]), [['2026-12-20T10:00', 'catch-up']]);
  assert.deepEqual(C.cronDue({ ...gio, missed: 'skip' }, new Date('2026-12-20T03:30:00Z')), []);
  const ngay = { cron: '0 9 * * *' };
  assert.deepEqual(C.cronDue(ngay, new Date('2026-12-23T01:00:00Z')).map((x) => [x.slot, x.kind]), [['2026-12-22T09:00', 'catch-up']], 'dừng 3 ngày ⇒ chỉ bù MỘT lượt gần nhất');
  assert.deepEqual(C.cronDue({ cron: '0 9 1 * *' }, new Date('2026-12-03T01:00:00Z')), [], 'lượt lỡ cũ hơn 24 giờ ⇒ không bù');
  assert.deepEqual(C.cronDue({ cron: '0 9,10 * * *' }, new Date('2026-12-20T03:50:00Z')).map((x) => [x.slot, x.kind]), [['2026-12-20T10:00', 'catch-up']]);
  assert.deepEqual(C.cronDue({ cron: '*/5 * * * *' }, new Date('2026-12-20T03:16:00Z')).map((x) => [x.slot, x.kind]), [['2026-12-20T10:15', 'clock']]);
  assert.deepEqual(C.cronDue({ cron: '*/5 * * * *' }, new Date('2026-12-20T03:23:00Z')).map((x) => [x.slot, x.kind]), [['2026-12-20T10:20', 'catch-up']], 'lỡ 3 phút, trong một chu kỳ 5 phút');
});

test('tick + dispatcher thật: mỗi (đơn vị, slot) một lượt, gắn đúng đơn vị; latest bù sau khi dừng, skip không; tick lặp không chạy lại', { skip }, async () => {
  await capMoi();
  await dongHo('2026-12-20T03:00:20Z'); // 10:00 VN
  assert.deepEqual(cua('thucron.moi-gio', t1).map((x) => [x[2], x[3], x[4]]), [['clock', '2026-12-20T10:00', 0]]);
  assert.deepEqual(cua('thucron.moi-gio', t2).map((x) => x[3]), ['2026-12-20T10:00']);
  await dongHo('2026-12-20T03:01:20Z'); // tick kế tiếp còn trong khoảng trễ ⇒ cùng slot, không chạy lại
  assert.equal(cua('thucron.moi-gio', t1).length, 1);
  // Tiến trình dừng 10:02 → 13:40: lỡ 11:00, 12:00, 13:00. latest bù đúng 13:00; skip không bù gì.
  await dongHo('2026-12-20T06:40:00Z');
  assert.deepEqual(cua('thucron.moi-gio', t1).map((x) => [x[2], x[3]]), [['clock', '2026-12-20T10:00'], ['catch-up', '2026-12-20T13:00']]);
  assert.deepEqual(cua('thucron.bo-qua', t1).map((x) => x[3]), ['2026-12-20T10:00']);
  await dongHo('2026-12-20T07:00:30Z');
  assert.deepEqual(cua('thucron.bo-qua', t1).map((x) => [x[2], x[3]]), [['clock', '2026-12-20T10:00'], ['clock', '2026-12-20T14:00']]);
  assert.deepEqual((await fires('thucron.moi-gio.fire', t1)).map((x) => x.slot), ['2026-12-20T10:00', '2026-12-20T13:00', '2026-12-20T14:00']);
});

test('giờ lặp qua tickClock thật: 01:30 New York tick ở cả hai lần (EDT, EST) ⇒ một sự kiện, một lượt chạy', { skip }, async () => {
  await capMoi();
  await dongHo('2026-11-01T05:30:10Z');
  await dongHo('2026-11-01T06:30:10Z');
  assert.deepEqual((await fires('thucron.new-york.fire', t1)).map((x) => x.slot), ['2026-11-01T01:30']);
  assert.deepEqual(cua('thucron.new-york', t1).map((x) => x[3]), ['2026-11-01T01:30']);
});

test('hai TIẾN TRÌNH cùng tick một thời điểm ⇒ mỗi (đơn vị, slot) đúng một sự kiện', { skip }, async () => {
  await capMoi();
  const startAt = Date.now() + 1500;
  const run = () => new Promise((ok, no) => {
    const p = spawn(process.execPath, [fileURLToPath(new URL('./_ob12-cron-tick.mjs', import.meta.url)), '2026-12-21T02:05:10Z', String(startAt), `${t1},${t2}`],
      { env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => (code === 0 ? ok(JSON.parse(out.trim().split('\n').at(-1)).n) : no(new Error(`tiến trình con thoát ${code}: ${err}`))));
  });
  const [a, b] = await Promise.all([run(), run()]);
  assert.equal(a + b, 2, `hai tiến trình phát tổng ${a} + ${b}; phải là 2 (một mỗi đơn vị)`);
  for (const t of [t1, t2]) assert.deepEqual((await fires('thucron.hai-tien-trinh.fire', t)).map((x) => x.slot), ['2026-12-21T09:05']);
});

test('tạm dừng = tắt module ở đơn vị: lượt có sự kiện nhưng bị bỏ qua (skipped), đơn vị khác vẫn chạy', { skip }, async () => {
  await capMoi();
  await c.query(`INSERT INTO tenant_modules (tenant_id, module_key, enabled, changed_by) VALUES ($1, 'thucron-tat', false, 'user:1')`, [t2]); forgetTenantModules();
  await dongHo('2026-12-22T01:00:10Z');
  assert.deepEqual(cua('thucron-tat.moi-gio', t1).map((x) => x[3]).at(-1), '2026-12-22T08:00');
  assert.equal(cua('thucron-tat.moi-gio', t2).length, 0);
  const st = (await c.query(`SELECT d.status FROM event_deliveries d JOIN event_outbox o ON o.id = d.event_id WHERE o.tenant_id = $1 AND d.consumer = 'thucron-tat.moi-gio'`, [t2])).rows.map((r) => r.status);
  assert.ok(st.length >= 1 && st.every((s) => s === 'skipped'), JSON.stringify(st));
});

test('core.jobs.cancel: huỷ một lượt chờ theo slot (bằng chứng), lượt đó không chạy; huỷ lại ⇒ CONFLICT có cách sửa; không huỷ được lượt của đơn vị khác', { skip }, async () => {
  await capMoi();
  await EV.tickClock(new Date('2026-12-23T02:15:10Z'), { tenantIds: [t1, t2] }); // 09:15 VN, chưa giao
  const quyen = (t) => nguoi(t, 1, 'settings:write');
  const r = await goi(A.jobsCancelAction, { id: 'thucron.de-huy', slot: '2026-12-23T09:15', reason: 'nghỉ lễ' }, quyen(t1));
  assert.equal(r.data.cancelled, true);
  const evT2 = (await c.query(`SELECT id::text FROM event_outbox WHERE tenant_id = $1 AND dedupe_key = 'thucron.de-huy.fire:2026-12-23T09:15'`, [t2])).rows[0].id;
  assert.equal(await ma(goi(A.jobsCancelAction, { id: 'thucron.de-huy', eventId: evT2 }, quyen(t1))), 'NOT_FOUND', 'đơn vị 1 không thấy / không huỷ được lượt của đơn vị 2');
  await giao();
  assert.equal(cua('thucron.de-huy', t1).length, 0, 'lượt đã huỷ không chạy');
  assert.deepEqual(cua('thucron.de-huy', t2).map((x) => x[3]), ['2026-12-23T09:15'], 'lượt của đơn vị 2 vẫn chạy');
  let loi;
  try { await goi(A.jobsCancelAction, { id: 'thucron.de-huy', slot: '2026-12-23T09:15' }, quyen(t1)); } catch (e) { loi = e; }
  assert.equal(loi?.code, 'CONFLICT');
  assert.equal(loi.details.reason, 'JOB_RUN_NOT_PENDING');
  assert.equal(loi.details.status, 'skipped');
  assert.match(loi.details.remedy, /không cần huỷ/);
  try { await goi(A.jobsCancelAction, { id: 'thucron.de-huy', slot: '2026-12-23T09:15' }, quyen(t2)); } catch (e) { loi = e; }
  assert.equal(loi?.details?.status, 'done', 'lượt đã chạy ⇒ CONFLICT với trạng thái thật, không false im lặng');
  assert.equal(await ma(goi(A.jobsCancelAction, { id: 'thucron.de-huy', slot: '2026-12-24T09:15' }, quyen(t1))), 'NOT_FOUND', 'lượt chưa đến hạn chưa có');
  assert.equal(await ma(goi(A.jobsCancelAction, { id: 'thucron.khong-co', slot: '2026-12-23T09:15' }, quyen(t1))), 'NOT_FOUND');
  assert.equal(await ma(goi(A.jobsCancelAction, { id: 'thucron.de-huy', slot: '2026-12-23T09:15', eventId: evT2 }, quyen(t1))), 'ZOD', 'slot và eventId cùng lúc ⇒ dữ liệu vào sai (HTTP: VALIDATION_ERROR)');
  assert.equal(await ma(goi(A.jobsCancelAction, { id: 'thucron.de-huy', slot: '2026-12-23T09:15' }, nguoi(t1, 1, 'documents:read'))), 'FORBIDDEN');
  const audit = (await c.query(`SELECT count(*)::int AS n FROM audit_logs WHERE tenant_id = $1 AND action = 'core.jobs.cancel'`, [t1])).rows[0].n;
  assert.ok(audit >= 1, 'huỷ thành công có dòng bằng chứng');
});
