// [2026-12-31 03:57 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-323 modules-off-per-server — the set of modules a server did not load (markModulesUnloaded) was one per
//   process: a second createServer replaced the first server's set, so A's screens, menu and entity metadata showed a module A planned but could not load, and
//   showed the other server's module. Now each server reads its own set (and, like L-318, a module only another server loaded is off for it).
//   Real @bizcity/server in child processes, Postgres as oc_app.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { csdlMoi, themDonVi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_modules_off_two');
const BOOT = fileURLToPath(new URL('./fixtures/modules-off-two-servers-boot.mjs', import.meta.url));
let tenant;
before(async () => { if (url) tenant = await themDonVi(url, 'rtm'); });

function boot(mode) {
  const r = spawnSync(process.execPath, [BOOT], { env: { ...process.env, DATABASE_URL: url, RT_TENANT: tenant, RT_MODE: mode, DB_SET_ROLE: 'oc_app' }, encoding: 'utf8', timeout: 150_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('JSON '));
  assert.ok(line && r.stdout.includes('END'), `child did not finish (code ${r.status}): ${(r.stdout + r.stderr).slice(-1500)}`);
  return JSON.parse(line.slice(5));
}
const runs = {};
const run = (mode) => (runs[mode] ??= boot(mode));

test('one server: a planned module it could not load is off in screens, menu and entities (baseline, unchanged)', { skip, timeout: 400_000 }, () => {
  const { a } = run('one');
  assert.equal(a.modules.rtc, 'not installed');
  assert.deepEqual(a.screens, ['rta.items']);
  assert.deepEqual(a.menu, ['rta.items']);
  assert.deepEqual(a.entities, ['rta.item']);
  assert.deepEqual(a.disabled, [], 'a module that is not loaded is not listed as "switched off"');
});

test('two servers: B starting does not change what A shows; each shows only its own modules', { skip, timeout: 400_000 }, () => {
  const one = run('one'), { a, b } = run('two');
  assert.equal(a.modules.rtc, 'not installed');
  assert.deepEqual(a.screens, one.a.screens, 'A\'s screens next to B = A alone (not rtc, not rtb)');
  assert.deepEqual(a.menu, one.a.menu, 'A\'s menu next to B = A alone');
  assert.deepEqual(a.entities, one.a.entities, 'A\'s entity metadata next to B = A alone');
  assert.deepEqual(a.disabled, []);
  // [2026-12-31 04:01 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-323 — B next to A = B alone with the same imports. rta (installed, loaded by A) is off for B; rtc is
  //   imported but neither planned by B nor installed, which a lone B shows too (L-179 gap for unplanned code, kept so a boot lock does not depend on start order)
  const lone = run('b-alone').b;
  assert.ok(!b.screens.includes('rta.items') && b.screens.includes('rtb.items'), JSON.stringify(b.screens));
  assert.deepEqual(b.screens, lone.screens, 'B\'s screens next to A = B alone');
  assert.deepEqual(b.menu, lone.menu, 'B\'s menu next to A = B alone');
  assert.deepEqual(b.entities, lone.entities, 'B\'s entity metadata next to A = B alone');
  assert.deepEqual(b.disabled, []);
});
