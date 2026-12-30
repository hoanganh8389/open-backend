// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 11:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-CRASH — a step of the RTO drill cannot take the whole measurement down any more (OB-L0 2026-12-30: OB-L2's j4 run
//   died in a `check` step with 0xC0000409, the known Windows crash of a process ending with a pg pool open, and the run wrote no record):
//   1. a step that leaves a pool open still ends by itself, with its answer, and no forced exit (the child closes every pool it opened);
//   2. a planted crash (no answer, exit 99) is one failed attempt, recorded with its step and exit code; the drill goes on to its good runs;
//   3. when no attempt succeeds, every failed attempt is still there to write (runs + 2 attempts, then stop), and the validator checks their shape.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, csdlMoi } from '../../platform/test/_csdl.mjs';
import { rtoRun, rtoRuns, step, plantCrash, StepError, failedRunProblems, MIN_RUNS } from './ob15-measure.mjs';

const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const coDocker = !!base && spawnSync('docker', ['exec', CT, 'pg_dump', '--version'], { encoding: 'utf8' }).status === 0;
const skip = !base ? 'no TEST_DATABASE_URL' : !coDocker ? `no container ${CT} with pg_dump (set TEST_PG_CONTAINER)` : undefined;
const PROBE = fileURLToPath(new URL('./fixtures/lean05-probe.mjs', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'ob15-crash-'));
after(() => { plantCrash(null); rmSync(dir, { recursive: true, force: true }); });

test('a step that leaves a pg pool open ends by itself with its answer: no forced exit, exit 0', { skip: base ? false : 'no TEST_DATABASE_URL', timeout: 120_000 }, async () => {
  const url = await csdlMoi('oc_t_ob15_leak');
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [PROBE, JSON.stringify({ op: 'leak-pool' })], { env: { ...process.env, DATABASE_URL: url, NODE_ENV: 'test' }, encoding: 'utf8', timeout: 60_000 });
  const ms = Date.now() - t0;
  assert.equal(r.status, 0, `exit ${r.status} ${r.signal ?? ''}: ${r.stderr.slice(-400)}`);
  assert.deepEqual(JSON.parse(r.stdout), { ok: true, data: { leaked: true }, ms: JSON.parse(r.stdout).ms });
  assert.doesNotMatch(r.stderr, /forced exit/, 'nothing left open: the process ended by itself');
  assert.ok(ms < 4500, `ended in ${ms} ms, before the 5 s forced exit`);
});

test('a planted crash is one failed attempt with its step and exit code; the drill still reaches its good runs', { skip, timeout: 900_000 }, async () => {
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  const src = await csdlMoi('oc_t_ob15_crash');
  step(src, { op: 'seed' });
  plantCrash({ op: 'migrate', nth: 2, exit: 99 }); // the second run's migrate dies without an answer
  const log = [];
  const out = await rtoRuns({ runs: MIN_RUNS, fn: (i) => rtoRun({ base, src, i, dir, admin }), log: (x) => log.push(x) });
  plantCrash(null);
  assert.equal(out.runs.length, MIN_RUNS, 'the good runs are all there');
  assert.ok(out.runs.every((r) => r.ready === true && r.restorePoint.beforeKept && r.restorePoint.afterLost));
  assert.equal(out.failedRuns.length, 1, log.join('\n'));
  assert.deepEqual({ ...out.failedRuns[0], message: undefined }, { attempt: 2, step: 'migrate', exit: 99, signal: null, message: undefined });
  assert.match(out.failedRuns[0].message, /migrate: no answer/);
  assert.deepEqual(failedRunProblems(out.failedRuns), []);
  assert.ok(log.some((x) => /attempt 2 FAILED/.test(x)), 'the log says it');
});

test('no attempt succeeds: runs + 2 attempts, each kept with its step and exit; the validator checks their shape', async () => {
  let calls = 0;
  const out = await rtoRuns({ runs: 3, fn: async () => { calls += 1; throw new StepError('check', 3221226505, null, 'no answer: '); } });
  assert.equal(calls, 5); assert.equal(out.runs.length, 0); assert.equal(out.failedRuns.length, 5);
  assert.deepEqual(out.failedRuns.map((f) => [f.attempt, f.step, f.exit]), [1, 2, 3, 4, 5].map((a) => [a, 'check', 3221226505]));
  const plain = await rtoRuns({ runs: 1, extra: 0, fn: async () => { throw new Error('admin: database gone'); } });
  assert.deepEqual([plain.failedRuns[0].step, plain.failedRuns[0].exit], [null, null], 'a failure outside a step is kept too');
  assert.deepEqual(failedRunProblems([...out.failedRuns, ...plain.failedRuns]), []);
  assert.deepEqual(failedRunProblems([{ attempt: 0, step: 'check', exit: 1, message: 'x' }, { attempt: 1, step: 'check', message: 'x' }]), ['failedRuns[0]: needs attempt, step, exit / signal and message', 'failedRuns[1]: needs attempt, step, exit / signal and message']);
  assert.deepEqual(failedRunProblems(undefined), []);
});
