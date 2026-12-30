// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 04:20 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — operations targets only where a drill MEASURES them (ob15-measure.mjs):
//   1. the recorded evidence (docs/ops/ob15-slo-evidence.json) is consistent: ≥ 3 runs, median / max recomputed from the runs, machine profile, the latency SLO is
//      the owner-approved PS-01 one (counts only on linux-ref), RTO / RPO carry the owner's approval (2026-12-29) and nothing else, unapproved targets name their open question;
//   2. the validator refuses the ways a record can lie (negative cases);
//   3. one live restore drill: what a restore gives back is exactly the export's snapshot (the RPO property) and the server is ready after restore + migrate.
//   Re-measure and record: node packages/server/test/ob15-measure.mjs --runs 3 --write
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { base, csdlMoi } from '../../platform/test/_csdl.mjs';
import { EVIDENCE, MIN_RUNS, stats, validateEvidence, rtoRun, step, sizeEvidence, validateSizeEvidence } from './ob15-measure.mjs';

const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const coDocker = !!base && spawnSync('docker', ['exec', CT, 'pg_dump', '--version'], { encoding: 'utf8' }).status === 0;
const skip = !base ? 'no TEST_DATABASE_URL' : !coDocker ? `no container ${CT} with pg_dump (set TEST_PG_CONTAINER)` : undefined;
const dir = mkdtempSync(path.join(tmpdir(), 'ob15-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('OB15-R2 evidence: RTO / RPO / latency recorded from ≥ 3 measured runs, consistent, targets = the owner\'s approval', () => {
  assert.ok(existsSync(EVIDENCE), `no record yet: run node packages/server/test/ob15-measure.mjs --runs ${MIN_RUNS} --write`);
  const ev = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
  assert.deepEqual(validateEvidence(ev), []);
  // [2026-12-29 10:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-APPROVE — owner decision 2026-12-29: RTO ≤ 5 min (measured size), one export every 24 h
  assert.deepEqual([ev.targets.rto.approved, ev.targets.rto.limitMs, ev.targets.rto.date], [true, 300_000, '2026-12-29'], 'RTO: the owner-approved target');
  assert.deepEqual([ev.targets.rpo.approved, ev.targets.rpo.cadenceHours, ev.targets.rpo.date], [true, 24, '2026-12-29'], 'RPO: the owner-approved cadence');
  assert.equal(ev.targets.rto.metOnThisMachine, true, 'the small drill meets the approved RTO');
  console.log(`OB15-R2 on ${ev.machine.profile} (${ev.machine.cpu}, ${ev.machine.cores} cores, ${ev.machine.memGiB} GiB, PG ${ev.machine.postgres}), ${ev.runs.rto.length} runs: `
    + `RTO median ${ev.stats.rtoMs.median} ms / max ${ev.stats.rtoMs.max} ms · export median ${ev.stats.backupMs.median} ms / max ${ev.stats.backupMs.max} ms · `
    + `PS-01 p95 median ${ev.stats.p95.median} / max ${ev.stats.p95.max} ms (SLO ${ev.targets.latency.p95MsMax}, counts: ${ev.targets.latency.counts})`);
});

test('OB15-R2 negative: the validator refuses fewer runs, edited stats, a missing profile, a self-approved target, another latency SLO', () => {
  if (!existsSync(EVIDENCE)) assert.fail('no record to mutate');
  const good = JSON.parse(readFileSync(EVIDENCE, 'utf8'));
  const mut = (f) => { const e = structuredClone(good); f(e); return validateEvidence(e); };
  const has = (bad, re) => assert.ok(bad.some((b) => re.test(b)), `expected ${re} in ${JSON.stringify(bad)}`);
  has(mut((e) => { e.runs.rto = e.runs.rto.slice(0, 2); }), /runs\.rto: 2 < 3/);
  has(mut((e) => { e.stats.rtoMs.median -= 1; }), /stats\.rtoMs does not match/);
  has(mut((e) => { e.runs.rto[0].restoreMs += 1; }), /rtoMs ≠ restore \+ migrate \+ first ready/);
  has(mut((e) => { delete e.machine.cpu; }), /machine\.cpu missing/);
  has(mut((e) => { delete e.targets.rto.by; }), /targets\.rto: "approved" needs by/);
  has(mut((e) => { e.targets.rpo.approved = false; delete e.targets.rpo.question; }), /targets\.rpo: an unapproved target must name its open question/);
  has(mut((e) => { e.targets.rto.limitMs = 900_000; }), /targets\.rto\.limitMs is not the owner-approved value/);
  has(mut((e) => { e.targets.rto.metOnThisMachine = !e.targets.rto.metOnThisMachine; }), /targets\.rto\.metOnThisMachine must be/);
  has(mut((e) => { e.targets.rpo.boundMs += 1; }), /targets\.rpo\.boundMs must be cadence/);
  has(mut((e) => { e.targets.latency.p95MsMax = 200; }), /targets\.latency\.p95MsMax is not the approved PS-01 value/);
  has(mut((e) => { e.targets.latency.counts = !e.targets.latency.counts; }), /targets\.latency\.counts must be/);
  has(mut((e) => { e.targets.latency.metOnThisMachine = !e.targets.latency.metOnThisMachine; }), /metOnThisMachine must be/);
  has(mut((e) => { e.runs.rto[0].restorePoint.afterLost = false; }), /restore point is not the backup snapshot/);
  assert.deepEqual(stats([5, 1, 9, 3]), { n: 4, median: 3, max: 9 }, 'nearest-rank median is a measured value');
});

// [2026-12-29 04:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SIZE — the size-scaled drill (1 GB dump) is too slow for the board: the board only checks its record
//   (≥ 3 runs, stats recomputed, dump really about 1 GB, restore point, machine profile). Re-measure: node packages/server/test/ob15-measure.mjs --size 1024 --runs 3 --write
test('OB15-R2 size record: RTO on a ~1 GB dump, ≥ 3 runs, consistent (measured off the board)', () => {
  const f = sizeEvidence(1024);
  assert.ok(existsSync(f), 'no 1 GB record yet: run node packages/server/test/ob15-measure.mjs --size 1024 --runs 3 --write');
  const ev = JSON.parse(readFileSync(f, 'utf8'));
  assert.deepEqual(validateSizeEvidence(ev, 1024), []);
  const e = structuredClone(ev); e.runs[0].dumpBytes = 1000;
  assert.ok(validateSizeEvidence(e, 1024).some((b) => /is not about 1024 MB/.test(b)), 'a record whose dump is not ~1 GB is refused');
  const f2 = structuredClone(ev); f2.rtoVsApproved.maxMet = !f2.rtoVsApproved.maxMet;
  assert.ok(validateSizeEvidence(f2, 1024).some((b) => /rtoVsApproved must be/.test(b)), 'the comparison with the approved RTO is computed, not written by hand');
  console.log(`OB15-R2 size 1 GB on ${ev.machine.profile}: ${ev.data.tables.business_documents} documents, dump median ${(ev.stats.dumpBytes.median / 2 ** 20).toFixed(0)} MB · RTO median ${ev.stats.rtoMs.median} ms / max ${ev.stats.rtoMs.max} ms · export median ${ev.stats.backupMs.median} ms`);
});

test('OB15-R2 live: one restore drill gives back exactly the export snapshot and is ready after restore + migrate', { skip, timeout: 600_000 }, async () => {
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  const src = await csdlMoi('oc_t_ob15_live');
  step(src, { op: 'seed' });
  const r = await rtoRun({ base, src, i: 0, dir, admin });
  assert.deepEqual(r.restorePoint, { beforeKept: true, afterLost: true }, 'RPO property: the restore point is the export snapshot');
  assert.equal(r.ready, true, 'ready (grants pass) after restore + migrate');
  assert.equal(r.rtoMs, r.restoreMs + r.migrateMs + r.firstReadyMs);
  console.log(`OB15-R2 live drill: RTO ${r.rtoMs} ms (restore ${r.restoreMs} · migrate ${r.migrateMs} · first ready ${r.firstReadyMs}) · export ${r.backupMs} ms · dump ${r.dumpBytes} B`);
});

// [2026-12-29 11:47 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — parallel restore (pg_restore --jobs) through restoreInstance({ jobs }) / `bizcity instance restore --jobs N`:
//   same snapshot and same checks as the serial restore; a bad jobs value is refused before the target is touched; a size record says how many connections it used
test('OB15-R2 parallel restore: jobs 4 runs pg_restore --jobs=4 and gives back the same snapshot; a bad jobs value is refused before anything is touched', { skip, timeout: 600_000 }, async () => {
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  const src = await csdlMoi('oc_t_ob15_jobs');
  step(src, { op: 'seed' });
  const r = await rtoRun({ base, src, i: 0, dir, admin, jobs: 4 });
  assert.ok(r.restoreArgs.includes('--jobs=4'), JSON.stringify(r.restoreArgs));
  assert.deepEqual(r.restorePoint, { beforeKept: true, afterLost: true }, 'the parallel restore gives back the export snapshot too');
  assert.equal(r.ready, true);
  // a bad jobs value: refused, and the target database stays empty
  const file = path.join(dir, 'jobs-bad.dump');
  step(src, { op: 'export', file });
  const name = `oc_t_ob15_jobs_bad_${process.pid}`;
  const tgt = Object.assign(new URL(base), { pathname: `/${name}` }).toString();
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin(`CREATE DATABASE ${name}`);
  try {
    for (const jobs of [0, 17, 1.5]) assert.throws(() => step(tgt, { op: 'restore', file, jobs }), /UAR_STATE.*jobs must be a whole number from 1 to 16/, `jobs ${jobs}`);
    const c = new pg.Client({ connectionString: tgt }); await c.connect();
    try { assert.equal((await c.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'")).rows[0].n, 0, 'nothing was restored'); } finally { await c.end(); }
  } finally { await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {}); }
  console.log(`OB15-R2 parallel restore (small): restore ${r.restoreMs} ms with --jobs=4`);
});

test('OB15-R2 size record with jobs: restoreJobs and --jobs in every run, or the record is refused', () => {
  const ev = JSON.parse(readFileSync(sizeEvidence(1024), 'utf8'));
  assert.equal(path.basename(sizeEvidence(1024, 4)), 'ob15-rto-size-1024mb-j4.json', 'a parallel record sits next to the serial one');
  assert.equal(sizeEvidence(1024, 1), sizeEvidence(1024));
  assert.ok(validateSizeEvidence(ev, 1024, 4).some((b) => /restoreJobs 1 ≠ 4/.test(b)), 'the serial record is not a jobs-4 record');
  const j = structuredClone(ev); j.restoreJobs = 4;
  assert.ok(validateSizeEvidence(j, 1024, 4).some((b) => /runs\[0\]: restore did not run with --jobs=4/.test(b)), 'every run must show pg_restore ran with --jobs');
  j.runs.forEach((r) => { r.restoreArgs = ['--jobs=4']; });
  assert.deepEqual(validateSizeEvidence(j, 1024, 4), []);
});

// [2026-12-29 08:39 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — a size record may say what it shared (container, port, own container or not, notes); a half-filled one is refused
test('OB15-R2 size record preconditions: container, port, dedicated flag and notes, or the record is refused', async () => {
  const { preconditionsOf } = await import('./ob15-measure.mjs');
  const pc = preconditionsOf('postgres://u:p@127.0.0.1:55631/x', { dedicated: true, notes: ['other lanes share CPU and disk'] });
  assert.deepEqual({ ...pc, pgContainer: 'c' }, { pgContainer: 'c', pgHost: '127.0.0.1', pgPort: 55631, dedicatedPg: true, notes: ['other lanes share CPU and disk'] });
  const ev = JSON.parse(readFileSync(sizeEvidence(1024), 'utf8'));
  assert.deepEqual(validateSizeEvidence({ ...ev, preconditions: pc }, 1024), [], 'a full preconditions block is accepted');
  assert.deepEqual(validateSizeEvidence(ev, 1024), [], 'the serial record (no preconditions) stays valid');
  assert.ok(validateSizeEvidence({ ...ev, preconditions: { pgContainer: 'c' } }, 1024).some((b) => /preconditions must name/.test(b)));
});
