// [2026-12-31 03:36 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server — the lock digest and the registry index of one createServer describe that
//   server only, also for the entries that are not actions (module, entity, screen, …): two servers loading different modules in one process each get the digest
//   a lone server with the same modules gets, and no finding about the other server's module. One server per process: the digest is unchanged (lock does not drift).
//   Real @bizcity/server in child processes (the core registries belong to the process), Postgres as oc_app.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { csdlMoi, themDonVi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_registry_two');
const BOOT = fileURLToPath(new URL('./fixtures/registry-two-servers-boot.mjs', import.meta.url));
let tenant;

before(async () => { if (url) tenant = await themDonVi(url, 'rt'); });

function boot(mode) {
  const r = spawnSync(process.execPath, [BOOT], { env: { ...process.env, DATABASE_URL: url, RT_TENANT: tenant, RT_MODE: mode, DB_SET_ROLE: 'oc_app' }, encoding: 'utf8', timeout: 150_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('JSON '));
  assert.ok(line && r.stdout.includes('END'), `child did not finish (code ${r.status}): ${(r.stdout + r.stderr).slice(-1500)}`);
  return JSON.parse(line.slice(5));
}

// [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 (a) — OB-L0 conditions: start order, the imported-not-passed edge case, byte-identical single server
const runs = {};
const run = (mode) => (runs[mode] ??= boot(mode));
const RTA = ['action:rta.thu.xem', 'entity:rta.item', 'module:rta', 'screen:rta.items'];

test('two servers with different modules in one process: each index and lock describes its own server only', { skip, timeout: 600_000 }, () => {
  const one = run('one'), two = run('two');
  assert.deepEqual(one.a.items, RTA);
  assert.deepEqual(two.a.items, RTA, 'server A lists only rta, not B\'s module, entity and screen');
  assert.deepEqual(two.b.items, ['action:rtb.thu.xem', 'entity:rtb.item', 'module:rtb', 'screen:rtb.items']);
  assert.equal(two.a.lock, one.a.lock, 'A\'s lock digest next to B = the digest of A alone');
  assert.notEqual(two.a.lock, two.b.lock);
  for (const s of [two.a, two.b, one.a]) {
    assert.equal(s.status, 200);
    assert.equal(s.meta, s.lock, 'core.meta.registry reports the digest createServer locks');
    assert.deepEqual(s.findings, [], `no finding about the other server's module: ${s.findings.join('; ')}`);
    assert.ok(!/rt[ab]/.test(s.registryCheck), `readiness registry check names no rt module: ${s.registryCheck}`);
  }
});

test('the lock does not depend on start order: A then B, and B then A, give the same two digests', { skip, timeout: 600_000 }, () => {
  const ab = run('two'), ba = run('two-rev');
  assert.equal(ba.a.lock, ab.a.lock, 'A\'s lock is the same whether A boots first or second');
  assert.equal(ba.b.lock, ab.b.lock, 'B\'s lock is the same whether B boots first or second');
  assert.deepEqual(ba.a.items, RTA);
});

test('edge case, one server: an installed module whose code is imported but not passed to createServer leaves the lock once, then stays', { skip, timeout: 600_000 }, () => {
  const one = run('one'), edge = run('edge'), again = boot('edge');
  assert.deepEqual(edge.a.items, RTA, 'rtb (installed, imported, not passed) is not in the index');
  assert.equal(edge.a.lock, one.a.lock, 'its lock = the lock of the server without rtb imported at all');
  assert.notEqual(edge.processWide, edge.a.lock, 'this is the one-time drift: the old digest still described rtb');
  assert.equal(again.a.lock, edge.a.lock, 'stable after that: the next boot gives the same lock');
});

test('every other single server: the lock is byte-identical to the digest before L-318', { skip, timeout: 600_000 }, () => {
  const one = run('one');
  assert.equal(one.a.lock, one.processWide, 'the server-scoped digest = the process-wide digest (the algorithm before this change)');
});
