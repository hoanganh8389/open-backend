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
  // [2026-12-29 10:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-APPROVE — an approved target is the owner's number, not the record's: it must equal APPROVED,
  //   and "met" is computed from the runs (RTO: max over runs ≤ limit; RPO: the bound = cadence + the slowest export)
  for (const k of ['rto', 'rpo']) {
    const x = t[k];
    if (x?.approved !== true) continue;
    for (const f of Object.keys(APPROVED[k])) if (JSON.stringify(x[f]) !== JSON.stringify(APPROVED[k][f])) bad.push(`targets.${k}.${f} is not the owner-approved value (${JSON.stringify(APPROVED[k][f])})`);
  }
  if (t.rto?.approved === true && t.rto.metOnThisMachine !== ((ev.stats?.rtoMs?.max ?? Infinity) <= APPROVED.rto.limitMs)) bad.push(`targets.rto.metOnThisMachine must be ${(ev.stats?.rtoMs?.max ?? Infinity) <= APPROVED.rto.limitMs} (max RTO vs ${APPROVED.rto.limitMs} ms)`);
  if (t.rpo?.approved === true && t.rpo.boundMs !== APPROVED.rpo.cadenceHours * 3_600_000 + (ev.stats?.backupMs?.max ?? NaN)) bad.push('targets.rpo.boundMs must be cadence + the slowest export');
  return bad;
}

// [2026-12-29 04:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SIZE — a 1 GB restore outlives the 5-minute step limit of the small drill: the size drill raises it
let stepTimeout = 300_000;
export const setStepTimeout = (ms) => { stepTimeout = ms; };
export const step = (url, arg, role) => {
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', OTEL_SDK_DISABLED: 'true' };
  delete env.DB_SET_ROLE; delete env.APP_RUNTIME_ROLE;
  if (role) env.DB_SET_ROLE = role;
  const t = performance.now();
  const r = spawnSync(process.execPath, [PROBE, JSON.stringify(arg)], { env, encoding: 'utf8', timeout: stepTimeout });
  const wall = Math.round(performance.now() - t);
  let o; try { o = JSON.parse(r.stdout); } catch { throw new Error(`${arg.op}: no JSON (exit ${r.status}): ${(r.stderr || r.stdout).slice(-600)}`); }
  if (!o.ok) throw new Error(`${arg.op}: ${JSON.stringify(o.error)}`);
  return { ...o.data, wall };
};

/** One RTO / RPO run: snapshot point, export, a later write, restore into an empty database, migrate, first ready, then what the restore holds. */
// [2026-12-29 11:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — `jobs` > 1 ⇒ the restore step runs pg_restore --jobs; the run records the flags that ran
export async function rtoRun({ base, src, i, dir, admin, jobs = 1 }) {
  const tag = `ob15-${process.pid}-${i}`;
  step(src, { op: 'check', write: `${tag} before` }, ROLE);
  const file = path.join(dir, `${tag}.dump`);
  const exp = step(src, { op: 'export', file });
  step(src, { op: 'check', write: `${tag} after` }, ROLE);
  const name = `oc_t_ob15_rto_${process.pid}_${i}`;
  const tgt = Object.assign(new URL(base), { pathname: `/${name}` }).toString();
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin(`CREATE DATABASE ${name}`);
  try {
    const rest = step(tgt, { op: 'restore', file, ...(jobs > 1 ? { jobs } : {}) });
    if (jobs > 1 && !(rest.restoreArgs ?? []).includes(`--jobs=${jobs}`)) throw new Error(`restore did not run with --jobs=${jobs}: ${JSON.stringify(rest.restoreArgs)}`);
    const mig = step(tgt, { op: 'migrate', role: ROLE });
    const rdy = step(tgt, { op: 'ready' }, ROLE);
    const seen = step(tgt, { op: 'check' }, ROLE).titles ?? [];
    return { backupMs: exp.wall, restoreMs: rest.wall, migrateMs: mig.wall, firstReadyMs: rdy.wall, rtoMs: rest.wall + mig.wall + rdy.wall, ready: rdy.ready === true && rdy.grants === 'pass', ...(jobs > 1 ? { restoreArgs: rest.restoreArgs } : {}), dumpBytes: statSync(file).size, restoredRows: rest.restoredRows, restorePoint: { beforeKept: seen.includes(`${tag} before`), afterLost: !seen.includes(`${tag} after`) } };
  } finally {
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
    // [2026-12-29 04:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SIZE — a sized dump is gigabytes: remove it as soon as its run is done
    rmSync(file, { force: true });
  }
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

// [2026-12-29 10:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-APPROVE — owner decision 2026-12-29 ("đồng ý các đề xuất", relayed by OB-L0) on Q-OB15-RTO / Q-OB15-RPO
/** The owner's approval of the RTO / RPO targets. The record copies these fields; the validator refuses any other value. */
export const APPROVED = {
  rto: { approved: true, by: 'hoanganh8389 (Johnny Chu - Chu Hoàng Anh)', date: '2026-12-29', source: 'owner decision 2026-12-29 "đồng ý các đề xuất" on Q-OB15-RTO (docs/ops/OB15-SLO-RTO-RPO.md), relayed by OB-L0', question: 'Q-OB15-RTO', limitMs: 300_000, appliesTo: 'restore start → first ready, for the database size of the small drill; larger sizes: size-scaled drill (docs/ops/ob15-rto-size-1024mb.json)' },
  rpo: { approved: true, by: 'hoanganh8389 (Johnny Chu - Chu Hoàng Anh)', date: '2026-12-29', source: 'owner decision 2026-12-29 "đồng ý các đề xuất" on Q-OB15-RPO (docs/ops/OB15-SLO-RTO-RPO.md), relayed by OB-L0', question: 'Q-OB15-RPO', cadenceHours: 24, appliesTo: 'one export every 24 h ⇒ RPO ≤ 24 h + export time; hourly exports where the business needs a tighter point' },
};

/** Owner numbers this file proposed before the decision (kept for the history of the record). */
export const PROPOSED = {
  rto: { approved: false, question: 'Q-OB15-RTO', proposed: 'RTO ≤ 5 min from "restore starts" to "first ready" for a database of the size measured here; a size-scaled drill is needed before quoting larger databases', measures: 'restore + migrate (grants) + first ready, separate processes' },
  rpo: { approved: false, question: 'Q-OB15-RPO', proposed: 'export once every 24 h ⇒ RPO ≤ 24 h + export time; hourly exports where the business needs a tighter point', measures: 'restore point = the export snapshot (write before kept, write after lost); export time' },
};

/** RTO / RPO targets of a record: the owner's approval (APPROVED), the earlier proposal, and what the runs show against it. */
export function approvedTargets(st) {
  return {
    rto: { ...APPROVED.rto, proposed: PROPOSED.rto.proposed, measures: PROPOSED.rto.measures, metOnThisMachine: st.rtoMs.max <= APPROVED.rto.limitMs },
    rpo: { ...APPROVED.rpo, proposed: PROPOSED.rpo.proposed, measures: PROPOSED.rpo.measures, boundMs: APPROVED.rpo.cadenceHours * 3_600_000 + st.backupMs.max },
  };
}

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
      ...approvedTargets(st),
    },
  };
}

// [2026-12-29 04:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-SIZE — size-scaled RTO drill (for Q-OB15-RTO): the same restore steps on a tenant grown to about
//   `mb` MB of dump. Data goes into REAL core tables (business_documents + document_versions: one document and its first version snapshot per row, 8 lines each),
//   by bulk INSERT … SELECT generate_series as the login role (the deploy / import role), never into a table made for the test. Calibrated: seed 100 000
//   documents, measure the compressed dump, scale to the target. Too slow for the board check: the board keeps the small drill.
// [2026-12-29 11:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — a parallel-restore run is a SECOND record next to the first (…-j<N>.json), never an overwrite
export const sizeEvidence = (mb, jobs = 1) => path.join(ROOT, `docs/ops/ob15-rto-size-${mb}mb${jobs > 1 ? `-j${jobs}` : ''}.json`);
const SIZE_STATS = ['backupMs', 'restoreMs', 'migrateMs', 'firstReadyMs', 'rtoMs', 'dumpBytes'];
const CALIBRATE = 100_000;
const BATCH = 50_000;
const SEED_SQL = `WITH g AS MATERIALIZED (
    SELECT n, (SELECT jsonb_agg(jsonb_build_object('sku', 'SKU-' || ((n * 7 + i) % 5000), 'qty', (n + i) % 17 + 1, 'price', ((n * i) % 997) * 1000, 'note', md5((n * 31 + i)::text))) FROM generate_series(1, 8) i) AS lines
    FROM generate_series($2::bigint, $3::bigint) n),
  d AS (INSERT INTO business_documents (tenant_id, doc_ref, module, doc_type, doc_no, doc_date, title, total, status_raw, status, meta, created_by)
    SELECT $1, 'ob15.sale:OB15-' || n, 'ob15', 'ob15.sale', 'OB15-' || n, date '2026-01-01' + (n % 365)::int, 'Đơn bán ' || n || ' ' || md5(n::text), (n * 1000) % 99999999, 'approved', 'approved', jsonb_build_object('lines', lines), 'ob15-size-seed' FROM g RETURNING 1)
  INSERT INTO document_versions (tenant_id, doc_ref, version, snapshot, content_hash, created_by)
  SELECT $1, 'ob15.sale:OB15-' || n, 1, jsonb_build_object('doc_no', 'OB15-' || n, 'lines', lines), md5(lines::text), 'ob15-size-seed' FROM g`;

/** Compressed custom-format dump size of a database, measured in the test container (nothing kept). */
function dumpSize(url) {
  const u = new URL(url);
  const r = spawnSync('docker', ['exec', '-e', `PGPASSWORD=${decodeURIComponent(u.password)}`, process.env.TEST_PG_CONTAINER || 'oc-test-pg', 'sh', '-c',
    `pg_dump --format=custom --host=127.0.0.1 --port=5432 --username=${decodeURIComponent(u.username)} ${decodeURIComponent(u.pathname.slice(1))} | wc -c`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`dump size: ${(r.stderr || '').slice(-300)}`);
  return Number(r.stdout.trim());
}

/** Grow tenant "main" of `url` to about `mb` MB of dump. Returns what was written. */
export async function seedSize(url, mb, log = () => {}) {
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  const t0 = performance.now();
  try {
    const tenant = (await c.query("SELECT id FROM tenants WHERE code = 'main'")).rows[0].id;
    const seed = async (from, to) => { for (let a = from; a <= to; a += BATCH) await c.query(SEED_SQL, [tenant, a, Math.min(to, a + BATCH - 1)]); };
    const base = dumpSize(url);
    await seed(1, CALIBRATE);
    const perDoc = (dumpSize(url) - base) / CALIBRATE;
    const docs = Math.max(CALIBRATE, Math.round((mb * 2 ** 20 - base) / perDoc));
    log(`size seed: ${Math.round(perDoc)} B of dump per document ⇒ ${docs} documents for ${mb} MB`);
    for (let a = CALIBRATE + 1; a <= docs; a += 10 * BATCH) { await seed(a, Math.min(docs, a + 10 * BATCH - 1)); log(`  seeded ${Math.min(docs, a + 10 * BATCH - 1)} / ${docs}`); }
    await c.query('ANALYZE business_documents; ANALYZE document_versions');
    const dbBytes = Number((await c.query('SELECT pg_database_size(current_database()) b')).rows[0].b);
    return { tables: { business_documents: docs, document_versions: docs }, linesPerDocument: 8, perDocDumpBytes: Math.round(perDoc), seedMs: Math.round(performance.now() - t0), dbBytes };
  } finally { await c.end(); }
}

/** Problems of a size record; [] = consistent. */
export function validateSizeEvidence(ev, mb, jobs = 1) {
  const bad = [];
  if (ev?.schema !== 'ob15-ops-rto-size@1') return ['schema is not ob15-ops-rto-size@1'];
  // [2026-12-29 11:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — the record says how many restore connections it used, and every run shows pg_restore ran with them
  if ((ev.restoreJobs ?? 1) !== jobs) bad.push(`restoreJobs ${ev.restoreJobs ?? 1} ≠ ${jobs}`);
  if (jobs > 1) (ev.runs ?? []).forEach((r, i) => { if (!(r.restoreArgs ?? []).includes(`--jobs=${jobs}`)) bad.push(`runs[${i}]: restore did not run with --jobs=${jobs}`); });
  // [2026-12-29 08:39 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — a record that names its preconditions names the container and port it used
  if (ev.preconditions !== undefined && !(ev.preconditions?.pgContainer && Number.isInteger(ev.preconditions?.pgPort) && typeof ev.preconditions?.dedicatedPg === 'boolean' && Array.isArray(ev.preconditions?.notes))) bad.push('preconditions must name pgContainer, pgPort, dedicatedPg and notes[]');
  if (ev.targetDumpMB !== mb) bad.push(`targetDumpMB ${ev.targetDumpMB} ≠ ${mb}`);
  for (const k of ['profile', 'os', 'cpu', 'cores', 'memGiB', 'node', 'postgres']) if (ev.machine?.[k] == null || ev.machine[k] === '') bad.push(`machine.${k} missing`);
  if (!/^[0-9a-f]{40}$/.test(ev.commit ?? '')) bad.push('commit missing');
  const runs = ev.runs ?? [];
  if (runs.length < MIN_RUNS) bad.push(`runs: ${runs.length} < ${MIN_RUNS}`);
  runs.forEach((r, i) => {
    if (r.rtoMs !== r.restoreMs + r.migrateMs + r.firstReadyMs) bad.push(`runs[${i}]: rtoMs ≠ restore + migrate + first ready`);
    if (r.ready !== true) bad.push(`runs[${i}]: not ready after migrate`);
    if (r.restorePoint?.beforeKept !== true || r.restorePoint?.afterLost !== true) bad.push(`runs[${i}]: restore point is not the backup snapshot`);
    const ratio = r.dumpBytes / (mb * 2 ** 20);
    if (!(ratio >= 0.75 && ratio <= 1.5)) bad.push(`runs[${i}]: dump ${r.dumpBytes} B is not about ${mb} MB (×${ratio.toFixed(2)})`);
  });
  for (const k of SIZE_STATS) { const want = stats(runs.map((r) => r[k])); if (JSON.stringify(ev.stats?.[k]) !== JSON.stringify(want)) bad.push(`stats.${k} does not match the runs (want ${JSON.stringify(want)})`); }
  if (!(ev.data?.tables?.business_documents > 0)) bad.push('data.tables missing');
  // [2026-12-29 10:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-APPROVE — the size record says plainly how this size compares with the approved RTO (it does not change the target)
  if (JSON.stringify(ev.rtoVsApproved) !== JSON.stringify(rtoVsApproved(ev.stats ?? {}))) bad.push(`rtoVsApproved must be ${JSON.stringify(rtoVsApproved(ev.stats ?? {}))}`);
  return bad;
}

/** How a size record compares with the approved RTO (computed from its stats). */
export const rtoVsApproved = (st) => ({ limitMs: APPROVED.rto.limitMs, approvedFor: APPROVED.rto.appliesTo, medianMet: (st.rtoMs?.median ?? Infinity) <= APPROVED.rto.limitMs, maxMet: (st.rtoMs?.max ?? Infinity) <= APPROVED.rto.limitMs });

// [2026-12-29 08:39 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — what the run shared: the Postgres container + host port it used, whether that container was its own, and free-text notes (other lanes' load …)
export function preconditionsOf(base, { dedicated = false, notes = [] } = {}) {
  const u = new URL(base);
  return { pgContainer: process.env.TEST_PG_CONTAINER || 'oc-test-pg', pgHost: u.hostname, pgPort: Number(u.port || 5432), dedicatedPg: !!dedicated, notes: [...notes] };
}

export async function measureSize({ mb, runs = MIN_RUNS, jobs = 1, preconditions, log = () => {} }) {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is not set');
  setStepTimeout(4 * 3_600_000);
  const { csdlMoi } = await import('../../platform/test/_csdl.mjs');
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };
  const src = await csdlMoi(`oc_t_ob15_size${mb}`);
  const srcName = decodeURIComponent(new URL(src).pathname.slice(1));
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ob15-size-'));
  const list = [];
  let data;
  try {
    step(src, { op: 'seed' });
    data = await seedSize(src, mb, log);
    log(`size seed done: ${JSON.stringify(data)}`);
    for (let i = 0; i < runs; i++) { const r = await rtoRun({ base, src, i, dir, admin, jobs }); list.push(r); log(`size run ${i + 1}/${runs}: ${JSON.stringify(r)}`); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await admin(`DROP DATABASE IF EXISTS ${srcName} WITH (FORCE)`).catch((e) => log(`could not drop ${srcName}: ${e.message}`));
  }
  const git = (a) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).stdout.trim();
  return {
    schema: 'ob15-ops-rto-size@1', targetDumpMB: mb, ...(jobs > 1 ? { restoreJobs: jobs } : {}), measuredAt: new Date().toISOString(), commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain', '--', 'packages']) !== '',
    machine: await machineProfile(base),
    ...(preconditions ? { preconditions } : {}),
    data: { ...data, how: 'bulk INSERT … SELECT generate_series as the login role into business_documents + document_versions (real core tables) of tenant "main" of the sample app' },
    runs: list, stats: Object.fromEntries(SIZE_STATS.map((k) => [k, stats(list.map((r) => r[k]))])),
    get rtoVsApproved() { return rtoVsApproved(this.stats); },
    note: 'RTO = restore + migrate (grants) + first ready, separate processes; the dump file is copied into the PostgreSQL container and back (docker cp) as part of export / restore',
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ri = process.argv.indexOf('--runs');
  const runs = ri > 0 ? Number(process.argv[ri + 1]) : MIN_RUNS;
  if (!(runs >= MIN_RUNS)) { console.error(`--runs must be ≥ ${MIN_RUNS}`); process.exit(2); }
  const si = process.argv.indexOf('--size');
  if (si > 0) {
    const mb = Number(process.argv[si + 1]);
    if (!(mb >= 1)) { console.error('--size takes the target dump size in MB (for example 1024)'); process.exit(2); }
    // [2026-12-29 11:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — --jobs N: parallel pg_restore, recorded next to the serial record
    const ji = process.argv.indexOf('--jobs');
    const jobs = ji > 0 ? Number(process.argv[ji + 1]) : 1;
    if (!(Number.isInteger(jobs) && jobs >= 1 && jobs <= 16)) { console.error('--jobs takes 1…16 restore connections'); process.exit(2); }
    // [2026-12-29 08:39 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — --dedicated-pg: the container is this run's own; --precondition "…" (repeatable): what else shared the machine
    const notes = process.argv.flatMap((a, i) => (a === '--precondition' && process.argv[i + 1] ? [process.argv[i + 1]] : []));
    const preconditions = preconditionsOf(process.env.TEST_DATABASE_URL ?? 'postgres://x@127.0.0.1:5432/x', { dedicated: process.argv.includes('--dedicated-pg'), notes });
    const ev = await measureSize({ mb, runs, jobs, preconditions, log: (s) => console.error(s) });
    const bad = validateSizeEvidence(ev, mb, jobs);
    console.log(JSON.stringify({ data: ev.data, stats: ev.stats }, null, 1));
    if (bad.length) { console.error(`record not consistent:\n  ${bad.join('\n  ')}`); process.exitCode = 1; }
    else if (process.argv.includes('--write')) { writeFileSync(sizeEvidence(mb, jobs), `${JSON.stringify(ev, null, 2)}\n`); console.error(`wrote ${path.relative(ROOT, sizeEvidence(mb, jobs))}`); }
    await (await import('../../platform/dist/db/client.js')).db.destroy().catch(() => {});
    process.exit(process.exitCode ?? 0);
  }
  const ev = await measure({ runs, log: (s) => console.error(s) });
  const bad = validateEvidence(ev);
  console.log(JSON.stringify(ev.stats, null, 1));
  if (bad.length) { console.error(`record not consistent:\n  ${bad.join('\n  ')}`); process.exitCode = 1; }
  else if (process.argv.includes('--write')) { writeFileSync(EVIDENCE, `${JSON.stringify(ev, null, 2)}\n`); console.error(`wrote ${path.relative(ROOT, EVIDENCE)}`); }
  await (await import('../../platform/dist/db/client.js')).db.destroy().catch(() => {});
}
