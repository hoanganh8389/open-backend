// [2027-01-01 04:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-396 — a handler that fails after the 1 s claim lease (CLAIM_LEASE_MS) has expired must still have its
//   failure recorded (attempts, last_error, back-off next_at). Before the fix the delivery transaction rolled back FIRST (row lock released), and only then was the
//   failure written, guarded by the lease token: a second dispatcher that claimed the row in that gap got a new token, the write matched 0 rows, the error and the
//   back-off were lost and the handler ran again at once. The competing claim is made deterministic: the test's event logger (called right before the failure is
//   written) runs the claim a second dispatcher would make in a child process with spawnSync, so it completes before the dispatcher continues.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app'; // chạy dưới vai ứng dụng (RLS thật), như mọi test lõi
const url = await csdlMoi('oc_t_l396');
const { emitEvent, defineSubscriber, registerSubscribers, dispatchOnce, setEventLogger, CLAIM_LEASE_MS } = await import('../dist/core/events.js');
const { db } = await import('../dist/db/client.js');
const PLATFORM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let calls = 0;
const cham = defineSubscriber({
  id: 'l396.cham', module: 'l396', on: ['l396.viec.da-tao'], retry: { maxAttempts: 5, baseDelayMs: 60_000, maxDelayMs: 60_000 },
  async handle() { calls += 1; await new Promise((r) => setTimeout(r, CLAIM_LEASE_MS + 300)); throw new Error('l396 hỏng sau khi hết giữ chỗ'); },
});

/** The claim a second dispatcher makes (claimDelivery: pending, lease expired ⇒ started_attempts + 1, new lease token), run to its end in a child process. */
function competitorClaim() {
  const src = `const pg = require('pg'); const c = new pg.Client({ connectionString: process.env.U });
    c.connect().then(() => c.query(\`WITH x AS (SELECT consumer, event_id FROM event_deliveries WHERE consumer = 'l396.cham' AND status = 'pending'
        AND (locked_until IS NULL OR locked_until <= now()) FOR UPDATE SKIP LOCKED)
      UPDATE event_deliveries d SET started_attempts = d.started_attempts + 1, locked_until = now() + interval '1 second', lease_token = gen_random_uuid()
        FROM x WHERE d.consumer = x.consumer AND d.event_id = x.event_id\`)).then((r) => { process.stdout.write(String(r.rowCount)); return c.end(); })
      .catch((e) => { process.stderr.write(e.message); process.exit(2); });`;
  const r = spawnSync(process.execPath, ['-e', src], { cwd: PLATFORM, env: { ...process.env, U: url }, encoding: 'utf8', timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  return Number(r.stdout);
}

let c, t;
const claims = [];
before(async () => {
  if (!url) return;
  t = await themDonVi(url, 'l396');
  c = new pg.Client({ connectionString: url }); await c.connect();
  registerSubscribers([cham]);
  const quiet = () => {};
  setEventLogger({ trace: quiet, debug: quiet, info: quiet, error: quiet, fatal: quiet, child() { return this; },
    warn(line) { if (line?.fn === 'l396.cham') claims.push(competitorClaim()); } });
});
after(async () => { setEventLogger(null); await c?.end(); await db.destroy(); });

test('L-396: a failure after the claim lease expired is still recorded (attempts, last_error, back-off), even when another dispatcher claims at that moment', { skip, timeout: 60_000 }, async () => {
  await db.transaction().execute((trx) => emitEvent(trx, { tenantId: t, type: 'l396.viec.da-tao', subject: 'l396:1', source: 'l396', data: {}, actor: { kind: 'system', id: 'l396' } }));
  await dispatchOnce({ tenantId: t, consumers: ['l396.cham'] });
  assert.equal(calls, 1, 'the handler ran once');
  assert.equal(claims.length, 1, 'the competing claim ran at the moment the failure is written');
  const [v] = (await c.query("SELECT status, attempts, last_error, next_at > now() + interval '30 seconds' AS backed_off FROM event_deliveries WHERE consumer = 'l396.cham'")).rows;
  assert.match(String(v.last_error), /l396 hỏng sau khi hết giữ chỗ/, `the failure is recorded (competing claim took ${claims[0]} row(s))`);
  assert.equal(v.attempts, 1, 'the attempt is counted');
  assert.equal(v.backed_off, true, 'the retry waits for the back-off, not at once');
  assert.equal(v.status, 'pending');
});
