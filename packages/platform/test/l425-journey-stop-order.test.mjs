// [2027-01-01 06:58 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-425 — journeys tooling, two defects seen in the first J06 + J08 run on v0.9.19 (run 97da6ce7):
//   (a) stopApp waited only for the group leader pid. After J06 restarts the app with `npm run up`, the leader is npm; npm exits on SIGTERM while
//       `node main.mjs` of the same group is still closing and holds the port, so J08's next start failed with EADDRINUSE 127.0.0.1:4434.
//   (b) journey-run accepted `--journeys J01,J06,J08`: J06 and J08 check state that J03 and J05 leave in the same consumer, so both failed for a
//       reason that was the run order, not the release.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JOURNEY_WORK = mkdtempSync(path.join(os.tmpdir(), 'l425-work-'));
const C = await import('../../../tools/journey-consumer.mjs');
const R = await import('../../../tools/journey-run.mjs');

// A fake process group: the leader (npm) exits on SIGTERM at once, its child (node main.mjs) a few polls later; the port is busy until the child is gone.
const fakeGroup = ({ leader = 100, childPolls = 3 } = {}) => {
  let term = false, polls = 0;
  const childAlive = () => term ? polls < childPolls : true;
  const kill = (pid, sig) => {
    if (sig === 'SIGTERM') { term = true; return true; }
    if (pid === leader) { if (term) { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; } return true; }
    if (pid === -leader) { if (!childAlive()) { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; } return true; }
    const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e;
  };
  return { kill, sleep: async () => { polls += 1; }, portFree: async () => !childAlive(), childAlive };
};

test('L-425 (a): stopGroup returns only when the whole process group is gone and the port is free', async () => {
  const g = fakeGroup();
  const r = await C.stopGroup(100, { port: 4434, kill: g.kill, sleep: g.sleep, portFree: g.portFree });
  assert.equal(g.childAlive(), false, 'the server process of the group has exited when stopGroup says stopped');
  assert.equal(r.stopped, true);
});

test('L-425 (a): a group that never exits ⇒ stopped false with a clear error, within the bound', async () => {
  const g = fakeGroup({ childPolls: Infinity });
  const r = await C.stopGroup(100, { port: 4434, kill: g.kill, sleep: g.sleep, portFree: g.portFree, timeoutMs: 2_000, stepMs: 250 });
  assert.equal(r.stopped, false);
  assert.match(String(r.error), /process group 100/);
  assert.match(String(r.error), /4434/);
});

test('L-425 (b): journey-run refuses J06 / J08 without J03 and J05 earlier in the same run, naming them', () => {
  assert.throws(() => R.checkRunOrder(['J01', 'J06', 'J08']), /J06 needs J03, J05/);
  assert.throws(() => R.checkRunOrder(['J01', 'J03', 'J08']), /J08 needs J05/);
  assert.throws(() => R.checkRunOrder(['J01', 'J06', 'J03', 'J05']), /J06 needs J03, J05 .*before/);
  assert.doesNotThrow(() => R.checkRunOrder(['J01', 'J03', 'J05', 'J06', 'J08']));
  assert.doesNotThrow(() => R.checkRunOrder(['J01', 'J04', 'J07']));
});
