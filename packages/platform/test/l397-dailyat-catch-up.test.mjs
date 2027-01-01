// [2027-01-01 05:34 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 — a schedule with a fixed hour ({ dailyAt }, { weekly, at }, { monthly, at }) whose hour the clock
//   never ticked (server down, tick skipped) runs once late, as 'catch-up', like a cron schedule with missed: 'latest'.
//   Before: only the current hour's bizcity.clock.hourly event is emitted, so the day's run was lost with no trace.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_l397');
const J = await import('../dist/core/jobs.js');
const EV = await import('../dist/core/events.js');
const { db } = await import('../dist/db/client.js');

const chay = []; // [id, tenant, kind, date, hour]
const ghi = (id) => async (ctx, run) => { chay.push([id, ctx.tenantId, run.kind, run.date, run.hour]); };
const S = [
  J.defineSchedule({ id: 'l397.chin-gio', module: 'l397', every: { dailyAt: 9 }, handle: ghi('l397.chin-gio') }),
  J.defineSchedule({ id: 'l397.thu-hai', module: 'l397', every: { weekly: 1, at: 8 }, handle: ghi('l397.thu-hai') }),
];
J.registerJobs(S);

let t1, c;
before(async () => { if (!url) return; t1 = await themDonVi(url, 'l397-1'); c = new pg.Client({ connectionString: url }); await c.connect(); });
after(async () => { await c?.end(); await db.destroy(); });
const giao = async () => { for (let i = 0; i < 20; i++) { const r = await EV.dispatchOnce({ limit: 200 }); if (!r.done && !r.failed && !r.skipped && !r.duplicate) return; } };
const dongHo = async (isoUtc) => { await EV.tickClock(new Date(isoUtc), { tenantIds: [t1] }); await giao(); };
const cua = (id) => chay.filter((x) => x[0] === id && x[1] === t1).map((x) => `${x[2]} ${x[3]} ${x[4]}`);

test('L-397: a dailyAt hour the clock missed runs once late (catch-up), not lost, not twice', { skip }, async () => {
  await dongHo('2026-12-08T02:00:00Z'); // 09:00 Tue (VN): on time
  await dongHo('2026-12-09T01:00:00Z'); // 08:00 Wed — before the 09:00 slot
  // Wed 09:00–09:59 never ticked (server down)
  await dongHo('2026-12-09T03:00:00Z'); // 10:00
  await dongHo('2026-12-09T03:30:00Z'); // 10:30, another tick: no second run
  assert.deepEqual(cua('l397.chin-gio'), ['clock 2026-12-08 9', 'catch-up 2026-12-09 9'], 'the missed 09:00 slot runs once, late');
});

test('L-397: on time it still runs once as clock; a slot older than 24 h is not caught up', { skip }, async () => {
  await dongHo('2026-12-10T02:00:00Z'); // 09:00 Thu
  await dongHo('2026-12-10T02:00:30Z'); // same hour, another process
  assert.deepEqual(cua('l397.chin-gio').filter((x) => x.includes('2026-12-10')), ['clock 2026-12-10 9']);
  // weekly Mon 08:00: the last slot (Mon 07/12 08:00) is 25 h before the first tick (Tue 09:00) ⇒ no catch-up
  assert.deepEqual(cua('l397.thu-hai'), []);
});

// An hourly clock event queued by the old code (schedule listened on bizcity.clock.hourly): emitted with the old dedupe key,
// with a delivery row for the schedule, as the old emitEvent made it. status 'done' = the old path already ran that slot.
const legacyHourly = async (date, hour, status) => {
  const id = await db.transaction().execute((trx) => EV.emitEvent(trx, {
    tenantId: t1, type: 'bizcity.clock.hourly', subject: 'clock', source: 'bizcity', actor: { kind: 'system', id: 'clock' },
    dedupeKey: `bizcity.clock.hourly:${date}T${String(hour).padStart(2, '0')}`, data: { date, hour, at: `${date}T0${hour - 7}:00:00Z` },
  }));
  await c.query(`INSERT INTO event_deliveries (tenant_id, consumer, event_id, status, done_at, consumed_at) VALUES ($1, 'l397.chin-gio', $2, $3, CASE WHEN $3 = 'done' THEN now() END, CASE WHEN $3 = 'done' THEN now() END)`, [t1, id, status]);
};

test('L-397 upgrade: a slot the old hourly path already ran is not run again as catch-up; an old hourly delivery still pending runs once', { skip }, async () => {
  await legacyHourly('2026-12-11', 9, 'done'); // ran on the old code at 09:00 Fri
  await dongHo('2026-12-11T03:00:00Z'); // 10:00 Fri, first tick of the new code ⇒ catch-up slot 09:00 is already done
  assert.deepEqual(cua('l397.chin-gio').filter((x) => x.includes('2026-12-11')), [], 'no second run of Fri 09:00');
  await legacyHourly('2026-12-12', 9, 'pending'); // queued by the old code, not delivered yet
  await dongHo('2026-12-12T03:00:00Z'); // 10:00 Sat: the old delivery runs, then the catch-up sees it done
  assert.deepEqual(cua('l397.chin-gio').filter((x) => x.includes('2026-12-12')), ['clock 2026-12-12 9'], 'the old delivery runs once, no catch-up on top');
});

// [2027-01-01 06:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 (option: no catch-up before the schedule is known) — a tenant whose
//   first tick comes after the slot (fresh install started at 10:00) does not run that slot late; a slot missed after the schedule
//   has received a clock event before it still runs once late.
test('L-397 fresh start: the first tick after the slot does not run it late; a later missed slot still runs once late', { skip }, async () => {
  const t2 = await themDonVi(url, 'l397-2');
  const cua2 = () => chay.filter((x) => x[0] === 'l397.chin-gio' && x[1] === t2).map((x) => `${x[2]} ${x[3]} ${x[4]}`);
  const dongHo2 = async (isoUtc) => { await EV.tickClock(new Date(isoUtc), { tenantIds: [t2] }); await giao(); };
  await dongHo2('2026-12-20T03:00:00Z'); // 10:00 Sun, first tick ever for t2
  assert.deepEqual(cua2(), [], 'no late run of a slot before the schedule was first seen');
  // Mon 09:00 never ticked
  await dongHo2('2026-12-21T03:00:00Z'); // 10:00 Mon
  assert.deepEqual(cua2(), ['catch-up 2026-12-21 9'], 'the missed Mon 09:00 runs once late');
});
