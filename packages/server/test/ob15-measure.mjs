// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 04:17 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — measure the operations targets that the existing drills CAN measure, and check the record:
//   RTO  = restore + migrate (grants the runtime role again) + first ready, each a separate process like the operator runs it (LEAN-05 drill steps, lean05-probe.mjs)
//   RPO  = what a restore gives back is exactly the backup's snapshot (a write before the export is kept, a write after it is lost) ⇒ RPO = export cadence + export time;
//          the measured part is the export time. The cadence is an owner number (open question), never set here.
//   latency SLO = the owner-approved PS-01 load (Q-STAB-2 A) run on this machine (fixtures/ob15-latency.mjs); it COUNTS only on linux-ref, as PS-01 says.
//   Statistics: nearest-rank median and max over ≥ 3 runs (no interpolation, like do-slo-dx / _stab-load phanVi); failed runs stop the measurement.
//   node packages/server/test/ob15-measure.mjs --runs 3            measure, print the record
//   node packages/server/test/ob15-measure.mjs --runs 3 --write    … and write docs/ops/ob15-slo-evidence.json
//   Needs TEST_DATABASE_URL, TEST_PG_CONTAINER (pg_dump / pg_restore), a clean `pnpm run build`.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const EVIDENCE = path.join(ROOT, 'docs/ops/ob15-slo-evidence.json');
const CATALOG = path.join(ROOT, 'docs/trust/stability-properties.json');
const PROBE = fileURLToPath(new URL('./fixtures/lean05-probe.mjs', import.meta.url));
const LATENCY = fileURLToPath(new URL('./fixtures/ob15-latency.mjs', import.meta.url));
export const MIN_RUNS = 3;
const ROLE = 'oc_app';
const STAT_KEYS = { backupMs: 'rto', restoreMs: 'rto', migrateMs: 'rto', firstReadyMs: 'rto', rtoMs: 'rto', p95: 'latency', p99: 'latency', errors: 'latency' };

/** Nearest-rank median (a value that was measured) and max. */
export function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return { n: s.length, median: s.length ? s[Math.ceil(s.length / 2) - 1] : null, max: s.length ? s[s.length - 1] : null };
}

/** PS-01 approved_budget (owner-approved latency SLO); the record must quote it, not choose its own numbers. */
export function approvedLatency(catalog = JSON.parse(readFileSync(CATALOG, 'utf8'))) {
  const b = catalog.properties.find((p) => p.id === 'PS-01')?.approved_budget;
  if (!b) throw new Error('PS-01 has no approved_budget');
  return { by: b.by, date: b.date, decision: b.decision, p95MsMax: b.p95_ms_max, p99MsMax: b.p99_ms_max, errorRateMax: b.error_rate_max, countsOn: b.machine, rounds: b.rounds, concurrency: b.concurrency, seedRows: b.seed_rows };
}

/** Problems of a record; [] = consistent. Checks the numbers against the runs, the profile, and that no target is "approved" without an owner approval. */
export function validateEvidence(ev, latency = approvedLatency()) {
  const bad = [];
  if (ev?.schema !== 'ob15-ops-slo@1') return ['schema is not ob15-ops-slo@1'];
  for (const k of ['profile', 'os', 'cpu', 'cores', 'memGiB', 'node', 'postgres']) if (ev.machine?.[k] == null || ev.machine[k] === '') bad.push(`machine.${k} missing`);
  if (!/^[0-9a-f]{40}$/.test(ev.commit ?? '')) bad.push('commit missing');
  const runs = { rto: ev.runs?.rto ?? [], latency: ev.runs?.latency ?? [] };
  for (const [k, list] of Object.entries(runs)) if (list.length < MIN_RUNS) bad.push(`runs.${k}: ${list.length} < ${MIN_RUNS}`);
  runs.rto.forEach((r, i) => {
    if (r.rtoMs !== r.restoreMs + r.migrateMs + r.firstReadyMs) bad.push(`runs.rto[${i}]: rtoMs ≠ restore + migrate + first ready`);
    if (r.restorePoint?.beforeKept !== true || r.restorePoint?.afterLost !== true) bad.push(`runs.rto[${i}]: restore point is not the backup snapshot`);
    if (r.ready !== true) bad.push(`runs.rto[${i}]: not ready after migrate`);
  });
  runs.latency.forEach((r, i) => { if (r.n !== latency.rounds) bad.push(`runs.latency[${i}]: ${r.n} samples ≠ approved rounds ${latency.rounds}`); });
  for (const [k, from] of Object.entries(STAT_KEYS)) {
    const want = stats(runs[from].map((r) => r[k]));
    if (JSON.stringify(ev.stats?.[k]) !== JSON.stringify(want)) bad.push(`stats.${k} does not match the runs (want ${JSON.stringify(want)})`);
  }
  const t = ev.targets ?? {};
  const lat = t.latency ?? {};
  for (const k of ['by', 'date', 'decision', 'p95MsMax', 'p99MsMax', 'errorRateMax', 'countsOn']) if (lat[k] !== latency[k]) bad.push(`targets.latency.${k} is not the approved PS-01 value (${latency[k]})`);
  const counts = ev.machine?.profile === latency.countsOn;
  if (lat.counts !== counts) bad.push(`targets.latency.counts must be ${counts} on profile ${ev.machine?.profile}`);
  const met = (ev.stats?.p95?.max ?? Infinity) <= latency.p95MsMax && (ev.stats?.p99?.max ?? Infinity) <= latency.p99MsMax && (ev.stats?.errors?.max ?? Infinity) / latency.rounds <= latency.errorRateMax;
  if (lat.metOnThisMachine !== met) bad.push(`targets.latency.metOnThisMachine must be ${met} (max over runs vs the approved SLO)`);
  for (const k of ['rto', 'rpo']) {
    const x = t[k];
    if (!x) { bad.push(`targets.${k} missing`); continue; }
    if (x.approved !== false && !(x.approved === true && x.by && x.date && x.source)) bad.push(`targets.${k}: "approved" needs by / date / source of the owner's approval`);
    if (x.approved === false && !x.question) bad.push(`targets.${k}: an unapproved target must name its open question`);
  }
  return bad;
}

export const step = (url, arg, role) => {
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true' };
  delete env.DB_SET_ROLE; delete env.APP_RUNTIME_ROLE;
  if (role) env.DB_SET_ROLE = role;
  const t = performance.now();
  const r = spawnSync(process.execPath, [PROBE, JSON.stringify(arg)], { env, encoding: 'utf8', timeout: 300_000 });
  const wall = Math.round(performance.now() - t);
  let o; try { o = JSON.parse(r.stdout); } catch { throw new Error(`${arg.op}: no JSON (exit ${r.status}): ${(r.stderr || r.stdout).slice(-600)}`); }
  if (!o.ok) throw new Error(`${arg.op}: ${JSON.stringify(o.error)}`);
  return { ...o.data, wall };
};

/** One RTO / RPO run: snapshot point, export, a later write, restore into an empty database, migrate, first ready, then what the restore holds. */
export async function rtoRun({ base, src, i, dir, admin }) {
  const tag = `ob15-${process.pid}-${i}`;
  step(src, { op: 'check', write: `${tag} before` }, ROLE);
  const file = path.join(dir, `${tag}.dump`);
  const exp = step(src, { op: 'export', file });
  step(src, { op: 'check', write: `${tag} after` }, ROLE);
  const name = `oc_t_ob15_rto_${process.pid}_${i}`;
  const tgt = Object.assign(new URL(base), { pathname: `/${name}` }).toString();
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin(`CREATE DATABASE ${name}`);
  try {
    const rest = step(tgt, { op: 'restore', file });
    const mig = step(tgt, { op: 'migrate', role: ROLE });
    const rdy = step(tgt, { op: 'ready' }, ROLE);
    const seen = step(tgt, { op: 'check' }, ROLE).titles ?? [];
    return { backupMs: exp.wall, restoreMs: rest.wall, migrateMs: mig.wall, firstReadyMs: rdy.wall, rtoMs: rest.wall + mig.wall + rdy.wall, ready: rdy.ready === true && rdy.grants === 'pass', dumpBytes: statSync(file).size, restoredRows: rest.restoredRows, restorePoint: { beforeKept: seen.includes(`${tag} before`), afterLost: !seen.includes(`${tag} after`) } };
  } finally { await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {}); }
}

export function latencyRun(seed) {
  const r = spawnSync(process.execPath, [LATENCY, String(seed)], { env: { ...process.env, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true' }, encoding: 'utf8', timeout: 900_000, maxBuffer: 16 * 1024 * 1024 });
  const line = (r.stdout || '').trim().split('\n').pop();
  let o; try { o = JSON.parse(line); } catch { throw new Error(`latency run: no JSON (exit ${r.status}): ${(r.stderr || '').slice(-600)}`); }
  if (!o.ok) throw new Error(`latency run: ${o.error}`);
  const d = o.data;
  return { n: d.n, errors: d.errors, p50: Math.round(d.p50 * 10) / 10, p95: Math.round(d.p95 * 10) / 10, p99: Math.round(d.p99 * 10) / 10 };
}

/** The machine the numbers belong to. linux-ref only when _stab-load says so (cgroup 2 CPU / 4 GiB); otherwise the OS name + "-dev". */
export async function machineProfile(base) {
  const { laLinuxRef } = await import('../../platform/test/_stab-load.mjs');
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const c = new pg.Client({ connectionString: base }); await c.connect();
  let postgres; try { postgres = (await c.query('SHOW server_version')).rows[0].server_version; } finally { await c.end(); }
  const cpus = os.cpus();
  return { profile: laLinuxRef() ? `${process.platform === 'win32' ? 'windows' : process.platform}-dev` : 'linux-ref', os: `${os.type()} ${os.release()}`, arch: process.arch, cpu: cpus[0]?.model?.trim() ?? 'unknown', cores: cpus.length, memGiB: Math.round(os.totalmem() / 2 ** 30), node: process.version, postgres, pgTools: `docker exec ${process.env.TEST_PG_CONTAINER || 'oc-test-pg'} (pg_dump / pg_restore)` };
}

/** Owner numbers this file proposes; never marked approved here. */
export const PROPOSED = {
  rto: { approved: false, question: 'Q-OB15-RTO', proposed: 'RTO ≤ 5 min from "restore starts" to "first ready" for a database of the size measured here; a size-scaled drill is needed before quoting larger databases', measures: 'restore + migrate (grants) + first ready, separate processes' },
  rpo: { approved: false, question: 'Q-OB15-RPO', proposed: 'export once every 24 h ⇒ RPO ≤ 24 h + export time; hourly exports where the business needs a tighter point', measures: 'restore point = the export snapshot (write before kept, write after lost); export time' },
};

export async function measure({ runs = MIN_RUNS, log = () => {} } = {}) {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is not set');
  const { csdlMoi } = await import('../../platform/test/_csdl.mjs');
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  const src = await csdlMoi('oc_t_ob15_src');
  step(src, { op: 'seed' });
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ob15-'));
  const rto = []; const latency = [];
  try {
    for (let i = 0; i < runs; i++) { const r = await rtoRun({ base, src, i, dir, admin }); rto.push(r); log(`rto run ${i + 1}/${runs}: ${JSON.stringify(r)}`); }
    for (let i = 0; i < runs; i++) { const r = latencyRun(20261218 + i); latency.push(r); log(`latency run ${i + 1}/${runs}: ${JSON.stringify(r)}`); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const machine = await machineProfile(base);
  const st = Object.fromEntries(Object.entries(STAT_KEYS).map(([k, from]) => [k, stats((from === 'rto' ? rto : latency).map((r) => r[k]))]));
  const lat = approvedLatency();
  const git = (a) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).stdout.trim();
  return {
    schema: 'ob15-ops-slo@1', measuredAt: new Date().toISOString(), commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain', '--', 'packages']) !== '', machine,
    data: { app: 'console-fixture sample app (2 tenants, a few notes)', dumpBytes: stats(rto.map((r) => r.dumpBytes)), latencyLoad: `PS-01 approved load: ${lat.rounds} rounds × ${lat.concurrency} workers, ${lat.seedRows} seed rows` },
    runs: { rto, latency }, stats: st,
    targets: {
      latency: { by: lat.by, date: lat.date, decision: lat.decision, p95MsMax: lat.p95MsMax, p99MsMax: lat.p99MsMax, errorRateMax: lat.errorRateMax, countsOn: lat.countsOn, approved: true, source: 'docs/trust/stability-properties.json PS-01 approved_budget', counts: machine.profile === lat.countsOn, metOnThisMachine: st.p95.max <= lat.p95MsMax && st.p99.max <= lat.p99MsMax && st.errors.max / lat.rounds <= lat.errorRateMax },
      ...PROPOSED,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ri = process.argv.indexOf('--runs');
  const runs = ri > 0 ? Number(process.argv[ri + 1]) : MIN_RUNS;
  if (!(runs >= MIN_RUNS)) { console.error(`--runs must be ≥ ${MIN_RUNS}`); process.exit(2); }
  const ev = await measure({ runs, log: (s) => console.error(s) });
  const bad = validateEvidence(ev);
  console.log(JSON.stringify(ev.stats, null, 1));
  if (bad.length) { console.error(`record not consistent:\n  ${bad.join('\n  ')}`); process.exitCode = 1; }
  else if (process.argv.includes('--write')) { writeFileSync(EVIDENCE, `${JSON.stringify(ev, null, 2)}\n`); console.error(`wrote ${path.relative(ROOT, EVIDENCE)}`); }
  await (await import('../../platform/dist/db/client.js')).db.destroy().catch(() => {});
}
