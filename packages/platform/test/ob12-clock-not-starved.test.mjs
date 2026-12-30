// [2026-12-31 04:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-326 — the event clock must not be starved by a long delivery. startEventRuntime ran the
//   dispatcher (every 1 s) and the clock (every 60 s) behind ONE busy flag: while a subscriber was still running (a job may run up to timeoutMs = 15 min,
//   or without a limit), every clock tick returned at once. The hourly clock event of an hour that passed in that time was never written (tickClock writes
//   only the current hour), and cron slots went late. Here the dispatcher is held inside a subscriber and the clock ticks: the hourly event must be written.
//   Timers are mocked (setInterval only); PostgreSQL is real.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob12_clock_starve');
const EV = await import('../dist/core/events.js');
const { db } = await import('../dist/db/client.js');

let t1, c;
// Read event_outbox as the owner: the app role sees no row outside a tenant scope (RLS), so a check through `db` would always read 0.
before(async () => { if (!url) return; t1 = await themDonVi(url, 'clock-starve'); c = new pg.Client({ connectionString: url }); await c.connect(); });
after(async () => { await c?.end(); await db.destroy(); });

test('clock: a subscriber still running does not stop the hourly clock event (L-326)', { skip }, async () => {
  let entered; const inHandler = new Promise((ok) => { entered = ok; });
  let release; const gate = new Promise((ok) => { release = ok; });
  const slow = EV.defineSubscriber({ id: 'thu-dong-ho.cham', module: 'thu-dong-ho', on: ['thu-dong-ho.viec.cham'], async handle() { entered(); await gate; } });
  const hourly = EV.defineSubscriber({ id: 'thu-dong-ho.moi-gio', module: 'thu-dong-ho', on: ['bizcity.clock.hourly'], async handle() {} });
  EV.registerSubscribers([slow, hourly]);
  await db.transaction().execute((trx) => EV.emitEvent(trx, { tenantId: t1, type: 'thu-dong-ho.viec.cham', subject: 'cham-1', source: 'thu-dong-ho', data: {}, actor: { kind: 'system', id: 'test' } }));
  const hourlyRows = async () => (await c.query("SELECT id FROM event_outbox WHERE tenant_id = $1 AND type = 'bizcity.clock.hourly'", [t1])).rows;
  assert.equal((await hourlyRows()).length, 0, 'no hourly clock event before the runtime starts');

  mock.timers.enable({ apis: ['setInterval'] });
  const log = { warn: () => {}, error: () => {}, info: () => {}, fatal: () => {} };
  const stop = EV.startEventRuntime(log);
  try {
    mock.timers.tick(1_000); // dispatcher pass: claims the slow delivery and stays inside its handler
    await inHandler;
    mock.timers.tick(59_000); // the clock's first tick, while the dispatcher is still busy
    let rows = [];
    for (let i = 0; i < 50 && !rows.length; i++) { await new Promise((ok) => setTimeout(ok, 100)); rows = await hourlyRows(); }
    assert.equal(rows.length, 1, 'the clock wrote the hourly event although a delivery was still running');
  } finally {
    release();
    mock.timers.reset();
    await stop();
  }
});
