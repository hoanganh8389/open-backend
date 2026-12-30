// [2026-12-29 03:08 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN10 — LEAN-10: the published record of required services, footprint and the PS-01 workload is a real, complete measurement that still matches
//   the template (compose + README quick start). It does not measure again (that is packages/cli/scripts/measure-footprint.mjs); it guards the published numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRecord, INSTALL_KEYS, MIN_RUNS, PRECONDITIONS, preconditionsFor, SCHEMA, serviceCount, stat, stats } from '../scripts/measure-footprint.mjs';
import { quickstartCommands } from '../scripts/measure-quickstart.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => readFileSync(path.join(REPO, p), 'utf8');
const ctx = () => ({ composeText: read('templates/tarball-app/compose.yaml'), commands: quickstartCommands(read('templates/tarball-app/README.md')) });
const R = JSON.parse(read('docs/receipts/LEAN-10-footprint.json'));
const clone = () => JSON.parse(JSON.stringify(R));

test('the committed LEAN-10 record passes its check; its commit exists; the markdown carries the numbers', () => {
  assert.deepEqual(checkRecord(R, ctx()), []);
  assert.equal(spawnSync('git', ['cat-file', '-e', `${R.source.commit}^{commit}`], { cwd: REPO }).status, 0, 'measured commit must be in the repository');
  assert.equal(R.services.count, 2);
  assert.deepEqual(R.services.longRunning, ['app', 'db']);
  assert.ok(R.installs.runs.length >= MIN_RUNS && R.workload.runs.length >= MIN_RUNS);
  const md = read('docs/receipts/LEAN-10-footprint.md');
  assert.match(md, new RegExp(`App process memory after the first authenticated CRUD \\| ${R.installs.summary.appRssMb.median} MB`));
  assert.match(md, new RegExp(`Latency p95 \\| ${R.workload.summary.p95Ms.median} ms`));
  for (const p of preconditionsFor(R)) assert.ok(md.includes(p), 'precondition in markdown');
  if (R.machine.profile !== 'linux-ref') assert.match(md, /not counted against any target/);
});

test('stat is nearest-rank (a measured value), stats counts passed / failed', () => {
  assert.deepEqual(stat([5, 1, 3, 2, 4]), { median: 3, max: 5 });
  assert.deepEqual(stat([1, 2, 3, 4]), { median: 2, max: 4 });
  const s = stats([{ ok: true, footprint: { appRssMb: 2, nodeModulesMb: 1, dbMb: 1 } }, { ok: false, error: 'x' }], INSTALL_KEYS, (r) => r.footprint);
  assert.deepEqual([s.runs, s.passed, s.failed, s.appRssMb.median], [2, 1, 1, 2]);
});

test('the check refuses a record that is old, incomplete, edited or no longer matches the template', () => {
  const bad = (mut, re) => { const r = clone(); mut(r); assert.ok(checkRecord(r, ctx()).some((e) => re.test(e)), `expected ${re}`); };
  bad((r) => { r.schema = 'lean10-footprint@0'; }, /schema/);
  bad((r) => { r.source.dirty = true; }, /dirty/);
  bad((r) => { r.preconditions = r.preconditions.slice(1); }, /preconditions/);
  bad((r) => { r.services.count = 1; }, /service count/);
  bad((r) => { r.commands = r.commands.slice(1); }, /quick start block/);
  bad((r) => { delete r.machine.postgres; }, /machine.postgres/);
  bad((r) => { r.countsAgainstTarget = 'ps01-latency-only'; r.machine.profile = 'windows-dev'; }, /countsAgainstTarget/);
  bad((r) => { r.installs.runs = r.installs.runs.slice(0, MIN_RUNS - 1); }, /installs: \d+ runs/);
  bad((r) => { r.installs.summary.appRssMb.median += 1; }, /installs: summary/);
  bad((r) => { r.workload.runs[0] = { ok: true, data: { ...r.workload.runs[0].data, p95Ms: undefined } }; }, /workload run 1: p95Ms/);
  bad((r) => { r.workload.runs[0] = { ok: false }; }, /without error/);
  bad((r) => { delete r.concurrentDbActivity; }, /concurrentDbActivity/);
  assert.equal(SCHEMA, 'lean10-footprint@1');
  assert.deepEqual(serviceCount(ctx().composeText).longRunning, ['app', 'db']);
});

// [2026-12-30 07:42 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — the 0.9.17 record stays as history; the current record is
//   measured on the published GitHub Release that the template README pins (not on tarballs packed from source).
test('LEAN-10: the 0.9.17 record stays as history, the current one measures the published release the README pins', () => {
  assert.equal(JSON.parse(read('docs/receipts/LEAN-10-footprint-0.9.17.json')).version, '0.9.17');
  const pin = /releases\/download\/(v\d+\.\d+\.\d+)\//.exec(read('templates/tarball-app/README.md'))?.[1];
  assert.equal(R.artifact?.source, 'github-release');
  assert.equal(R.artifact.tag, pin);
  assert.equal(R.release, pin, 'G15 (#1260): top-level release = target tag');
  assert.equal(R.version, pin.slice(1));
});
