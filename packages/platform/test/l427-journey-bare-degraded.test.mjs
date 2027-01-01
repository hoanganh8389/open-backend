// [2027-01-01 09:52 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-427 — J06 pending-migration-refused: when `npm run up` refuses, the step starts a bare
//   `node main.mjs` to see what the app says. On v0.9.19 that bare app comes up DEGRADED ("NOT READY UAR_SCHEMA_PENDING"): it listens on the port but
//   never prints READY. The step stopped it only when it was READY, so it was left running (seen alive 2 h later, pid 265, holding 127.0.0.1:4471; one
//   SIGTERM stopped it in 1 s), the restart after the probe migration was removed failed with EADDRINUSE, and J08 then failed at restore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.JOURNEY_WORK = mkdtempSync(path.join(os.tmpdir(), 'l427-work-'));
const C = await import('../../../tools/journey-consumer.mjs');
const SRC = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../tools/journey-consumer.mjs'), 'utf8');

test('L-427: a started app that has not exited is stopped, READY or not (degraded app still holds the port)', async () => {
  const stopped = [];
  const stop = async (pid) => { stopped.push(pid); };
  assert.equal(await C.stopLeftover({ pid: 265, ready: '', exit: null }, stop), true, 'degraded (no READY, still running) ⇒ stopped');
  assert.equal(await C.stopLeftover({ pid: 266, ready: 'READY http://127.0.0.1:4471', exit: null }, stop), true);
  assert.equal(await C.stopLeftover({ pid: 267, ready: '', exit: 1 }, stop), false, 'already exited ⇒ nothing to stop');
  assert.equal(await C.stopLeftover(null, stop), false);
  assert.deepEqual(stopped, [265, 266]);
});

test('L-427: the J06 step stops the bare app whatever its READY state and checks the app starts again after the probe is removed', () => {
  const step = SRC.slice(SRC.indexOf("J.step('pending-migration-refused'"), SRC.indexOf('\n  });\n}', SRC.indexOf("J.step('pending-migration-refused'")));
  assert.doesNotMatch(step, /bare\?\.ready\)/, 'no stop gated on bare.ready');
  assert.match(step, /stopLeftover\(bare/);
  assert.match(step, /upAgain:/);
});
