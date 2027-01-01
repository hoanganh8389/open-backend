// [2027-01-01 02:42 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-393 extend-modules-off — after L-318 / L-323 a module installed in module_registry that this server did
//   not load counted as off for it, so a UAR app that loads its own modules in `extend` (open-ketoan's phân hệ "kho") got 403 MODULE_DISABLED on every request
//   (0.9.18 ok, 0.9.19 pack red). A module the server planned but could not load must stay off (L-179 / L-318 / L-323).
//   Real @bizcity/server in a child process, Postgres as oc_app.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { csdlMoi, themDonVi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_extend_modules_off');
const BOOT = fileURLToPath(new URL('./fixtures/extend-modules-off-boot.mjs', import.meta.url));
let tenant;
before(async () => { if (url) tenant = await themDonVi(url, 'rtx'); });
const runs = {};
function run(mode) {
  if (runs[mode]) return runs[mode];
  const r = spawnSync(process.execPath, [BOOT], { env: { ...process.env, DATABASE_URL: url, RT_TENANT: tenant, RT_MODE: mode, DB_SET_ROLE: 'oc_app' }, encoding: 'utf8', timeout: 150_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('JSON '));
  assert.ok(line && r.stdout.includes('END'), `child did not finish (code ${r.status}): ${(r.stdout + r.stderr).slice(-1500)}`);
  return (runs[mode] = JSON.parse(line.slice(5)));
}

test('L-393: an extend app that loads its own installed module is not MODULE_DISABLED; its screen and entity show', { skip, timeout: 300_000 }, () => {
  const r = run('extend');
  assert.deepEqual(r.own, { status: 200, code: null }, JSON.stringify(r));
  assert.ok(r.screens.includes('rtx.items') && r.entities.includes('rtx.item'), JSON.stringify(r));
});

test('L-393: a module the server planned but could not load stays off (L-179 / L-318 / L-323)', { skip, timeout: 300_000 }, () => {
  const r = run('extend');
  assert.equal(r.modules.rtc, 'not installed');
  assert.equal(r.rtcRoute, 404);
  assert.ok(!r.screens.includes('rtc.items') && !r.entities.includes('rtc.item'), JSON.stringify(r));
});

test('L-393: without extend, an installed module the server did not load stays off (L-318 edge case unchanged)', { skip, timeout: 300_000 }, () => {
  const r = run('plain');
  assert.equal(r.own.status, 404, 'nothing mounted it');
  assert.ok(!r.screens.includes('rtx.items') && !r.entities.includes('rtx.item'), JSON.stringify(r));
});
