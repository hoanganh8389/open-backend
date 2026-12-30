// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:33 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-P — where a 1 GB restore spends its time, and what restore-side settings save (asked by OB-L0 before the RTO miss goes to the owner).
//   One seed + one custom-format export (same format as the product), kept inside the Postgres container; then one pg_restore --verbose per variant into a fresh database.
//   Each verbose line is stamped as it arrives; an item lasts until the next line ⇒ time per phase: schema (tables, sequences, functions, policies…) · data (COPY per table) ·
//   index · constraint (primary / unique / foreign keys, which build or check an index) · other. The copy of the file in and out of the container is timed once on its own.
//   Variants change only what the restore can set: the session (PGOPTIONS) or pg_restore flags; one is server-level (wal_level=minimal needs a restart) and is labelled so.
//   node packages/server/test/ob15-restore-phases.mjs --size 1024 [--only a,b] [--precondition "…"] --write   ⇒ docs/ops/ob15-rto-size-1024mb-phases.json
//   Needs TEST_DATABASE_URL + TEST_PG_CONTAINER of a Postgres container that is this run's own (the server-level variant restarts it).
// [2026-12-30 05:53 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-SEED — reuse one seed: --seed-only --keep-src <db> seeds once and keeps it; --src <db> measures against it and never drops it (see prepareSource in ob15-measure.mjs).
//   The record carries data.seed (database, size, row counts, seed version, checksum) and data.seedReused. Without the two flags nothing changes.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { machineProfile, preconditionsOf, APPROVED, setStepTimeout, prepareSource } from './ob15-measure.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const phasesEvidence = (mb) => path.join(ROOT, `docs/ops/ob15-rto-size-${mb}mb-phases.json`);
const FILE = '/tmp/ob15-phases.dump';

/** The variants, each alone against the baseline; `combined` = every session-level one together. */
export const VARIANTS = [
  { name: 'baseline', scope: 'none', settings: {}, flags: [] },
  { name: 'maintenance_work_mem=1GB', scope: 'session', settings: { maintenance_work_mem: '1GB' }, flags: [] },
  { name: 'max_parallel_maintenance_workers=4', scope: 'session', settings: { max_parallel_maintenance_workers: '4' }, flags: [] },
  { name: 'synchronous_commit=off', scope: 'session', settings: { synchronous_commit: 'off' }, flags: [] },
  { name: 'single-transaction', scope: 'restore flag', settings: {}, flags: ['--single-transaction'] },
  { name: 'wal_level=minimal + single-transaction', scope: 'server (restart)', settings: {}, flags: ['--single-transaction'], server: { wal_level: 'minimal', max_wal_senders: '0' } },
  { name: 'combined session (mwm 1GB + 4 maintenance workers + sync off)', scope: 'session', settings: { maintenance_work_mem: '1GB', max_parallel_maintenance_workers: '4', synchronous_commit: 'off' }, flags: [] },
];

/** Phase of one pg_restore --verbose line (null = not an item line). */
export function phaseOf(line) {
  const m = /^pg_restore: (?:creating|processing|executing) (.+)$/.exec(String(line).trim());
  if (!m) return null;
  const what = m[1];
  if (/^data for table /.test(what)) return 'data';
  if (/^INDEX /.test(what)) return 'index';
  if (/^(FK )?CONSTRAINT /.test(what)) return 'constraint';
  return 'schema';
}

/** Time per phase from stamped lines [{ t, line }] and the end time; the item named by a line lasts until the next line. Also the 5 longest items. */
export function phaseTimes(stamped, endMs, startMs = stamped[0]?.t ?? endMs) {
  const out = { schema: 0, data: 0, index: 0, constraint: 0, other: 0 };
  const items = [];
  let cur = { phase: 'other', name: '(start)', t: startMs };
  const close = (t) => { const ms = Math.max(0, t - cur.t); out[cur.phase] += ms; items.push({ phase: cur.phase, name: cur.name, ms }); };
  for (const s of stamped) {
    const p = phaseOf(s.line);
    close(s.t);
    cur = { phase: p ?? 'other', name: String(s.line).replace(/^pg_restore: /, '').slice(0, 120), t: s.t };
  }
  close(endMs);
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]);
  return { phases: out, top: items.sort((a, b) => b.ms - a.ms).slice(0, 5).map((i) => ({ ...i, ms: Math.round(i.ms) })) };
}

const CT = () => process.env.TEST_PG_CONTAINER || 'oc-test-pg';
function conn(base) { const u = new URL(base); return { user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) }; }
function sh(base, cmd, what) {
  const c = conn(base);
  const r = spawnSync('docker', ['exec', '-e', `PGPASSWORD=${c.pass}`, CT(), 'sh', '-c', cmd], { encoding: 'utf8', maxBuffer: 64 * 2 ** 20 });
  if (r.status !== 0) throw new Error(`${what}: ${(r.stderr || r.stdout || '').slice(-400)}`);
  return r.stdout;
}
const timed = (f) => { const t0 = performance.now(); const v = f(); return { ms: Math.round(performance.now() - t0), v }; };

/** One stamped pg_restore --verbose into `db`; resolves { restoreMs, lines }. */
function restoreOnce(base, db, v) {
  const c = conn(base);
  const pgopts = Object.entries(v.settings).map(([k, val]) => `-c ${k}=${val}`).join(' ');
  const args = ['exec', '-e', `PGPASSWORD=${c.pass}`, ...(pgopts ? ['-e', `PGOPTIONS=${pgopts}`] : []), CT(),
    'pg_restore', '--verbose', '--exit-on-error', '--no-owner', '--no-acl', ...v.flags, '--host=127.0.0.1', '--port=5432', `--username=${c.user}`, `--dbname=${db}`, FILE];
  return new Promise((ok, bad) => {
    const lines = []; let buf = ''; const t0 = performance.now();
    const p = spawn('docker', args);
    p.stderr.on('data', (d) => { buf += d; const parts = buf.split('\n'); buf = parts.pop(); const t = performance.now(); for (const l of parts) if (l.trim()) lines.push({ t, line: l }); });
    p.on('close', (code) => { const t = performance.now(); if (buf.trim()) lines.push({ t, line: buf }); if (code !== 0) bad(new Error(`pg_restore exit ${code}: ${lines.slice(-3).map((x) => x.line).join(' | ')}`)); else ok({ t0, end: t, restoreMs: Math.round(t - t0), lines }); });
  });
}

async function setServer(base, admin, server, log) {
  for (const [k, v] of Object.entries(server)) await admin(`ALTER SYSTEM SET ${k} = '${v}'`);
  restart(base, log);
}
async function resetServer(base, admin, server, log) {
  for (const k of Object.keys(server)) await admin(`ALTER SYSTEM RESET ${k}`);
  restart(base, log);
}
function restart(base, log) {
  spawnSync('docker', ['restart', CT()], { encoding: 'utf8' });
  for (let i = 0; i < 60; i++) { if (spawnSync('docker', ['exec', CT(), 'pg_isready', '-U', conn(base).user], { encoding: 'utf8' }).status === 0) { log('  server restarted'); return; } spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},1000)']); }
  throw new Error('server did not come back after restart');
}

// [2026-12-30 05:53 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-SEED — keepSrc / src as in measureSize
export async function measurePhases({ mb, only = null, preconditions, keepSrc = null, src: srcDb = null, log = () => {} }) {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is not set');
  const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
  const admin = async (sql) => { const c = new pg.Client({ connectionString: base }); await c.connect(); try { return await c.query(sql); } finally { await c.end(); } };
  const tgt = `oc_t_ob15_phases_tgt`;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ob15-phases-'));
  const runs = [];
  let source = null;
  let data; let exportMs; let copyOutMs; let copyInMs; let dumpBytes;
  try {
    setStepTimeout(4 * 3_600_000);
    source = await prepareSource({ mb, logical: `oc_t_ob15_phases${mb}`, keepSrc, src: srcDb, log }); // the sample app + the size seed, as the size drill does
    const srcName = source.name;
    data = { ...source.data, seed: source.identity, seedReused: source.reused };
    const c = conn(base);
    exportMs = timed(() => sh(base, `pg_dump --format=custom --host=127.0.0.1 --port=5432 --username=${c.user} --file=${FILE} ${srcName}`, 'pg_dump')).ms;
    dumpBytes = Number(sh(base, `wc -c < ${FILE}`, 'size').trim());
    const host = path.join(dir, 'x.dump');
    copyOutMs = timed(() => spawnSync('docker', ['cp', `${CT()}:${FILE}`, host])).ms;
    copyInMs = timed(() => spawnSync('docker', ['cp', host, `${CT()}:/tmp/ob15-phases-copy.dump`])).ms;
    sh(base, 'rm -f /tmp/ob15-phases-copy.dump', 'rm copy');
    rmSync(host, { force: true });
    log(`export ${exportMs} ms · ${dumpBytes} B · docker cp out ${copyOutMs} ms · in ${copyInMs} ms`);
    if (!source.keep) await admin(`DROP DATABASE IF EXISTS ${srcName} WITH (FORCE)`);
    for (const v of VARIANTS.filter((x) => !only || only.includes(x.name))) {
      await admin(`DROP DATABASE IF EXISTS ${tgt} WITH (FORCE)`); await admin(`CREATE DATABASE ${tgt}`);
      if (v.server) await setServer(base, admin, v.server, log);
      try {
        const r = await restoreOnce(base, tgt, v);
        const pt = phaseTimes(r.lines, r.end, r.t0);
        const n = await admin(`SELECT 1`).then(async () => { const tu = new URL(base); tu.pathname = `/${tgt}`; const cc = new pg.Client({ connectionString: tu.toString() }); await cc.connect(); try { return Number((await cc.query('SELECT count(*) n FROM business_documents')).rows[0].n); } finally { await cc.end(); } });
        if (n !== data.tables.business_documents) throw new Error(`${v.name}: restored ${n} documents, expected ${data.tables.business_documents}`);
        runs.push({ name: v.name, scope: v.scope, settings: v.settings, flags: v.flags, ...(v.server ? { server: v.server } : {}), restoreMs: r.restoreMs, ...pt, verboseLines: r.lines.length, restoredDocuments: n });
        log(`${v.name}: ${r.restoreMs} ms ${JSON.stringify(pt.phases)}`);
      } finally {
        if (v.server) await resetServer(base, admin, v.server, log);
        await admin(`DROP DATABASE IF EXISTS ${tgt} WITH (FORCE)`).catch(() => {});
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    spawnSync('docker', ['exec', CT(), 'rm', '-f', FILE]);
    if (source && !source.keep) await admin(`DROP DATABASE IF EXISTS ${source.name} WITH (FORCE)`).catch(() => {});
  }
  const baseRun = runs.find((r) => r.name === 'baseline');
  const git = (a) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).stdout.trim();
  const limitMs = APPROVED.rto.limitMs;
  return {
    schema: 'ob15-restore-phases@1', targetDumpMB: mb, measuredAt: new Date().toISOString(), commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain', '--', 'packages']) !== '',
    machine: await machineProfile(base), ...(preconditions ? { preconditions } : {}),
    data: { ...data, dumpBytes, exportMs, dockerCopyOutMs: copyOutMs, dockerCopyInMs: copyInMs, format: 'pg_dump --format=custom (the product format), kept inside the container: restoreMs below excludes the docker cp the size drill includes' },
    runs: runs.map((r) => ({ ...r, savedVsBaselineMs: baseRun ? baseRun.restoreMs - r.restoreMs : null, savedPct: baseRun ? Math.round(((baseRun.restoreMs - r.restoreMs) / baseRun.restoreMs) * 1000) / 10 : null })),
    approvedRtoMs: limitMs,
    under5MinRestoreOnly: runs.filter((r) => r.restoreMs <= limitMs).map((r) => r.name),
    note: 'One run per variant (as asked): a single number, not a median. Restore only (no migrate / first ready, which took 3–11 s in the size drill). Server-level variants restart this run\'s own container and reset afterwards.',
  };
}

/** Problems of a phases record; [] = consistent. */
export function validatePhases(ev, mb) {
  const bad = [];
  if (ev?.schema !== 'ob15-restore-phases@1') return ['schema is not ob15-restore-phases@1'];
  if (ev.targetDumpMB !== mb) bad.push('targetDumpMB');
  if (!/^[0-9a-f]{40}$/.test(ev.commit ?? '')) bad.push('commit missing');
  if (!ev.runs?.some((r) => r.name === 'baseline')) bad.push('no baseline run');
  for (const r of ev.runs ?? []) {
    const sum = Object.values(r.phases ?? {}).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - r.restoreMs) > 50) bad.push(`${r.name}: phases add up to ${sum}, restore ${r.restoreMs}`);
    if (r.restoredDocuments !== ev.data?.tables?.business_documents) bad.push(`${r.name}: restored rows do not match the seed`);
  }
  if (JSON.stringify(ev.under5MinRestoreOnly) !== JSON.stringify((ev.runs ?? []).filter((r) => r.restoreMs <= ev.approvedRtoMs).map((r) => r.name))) bad.push('under5MinRestoreOnly does not match the runs');
  return bad;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const si = process.argv.indexOf('--size'); const mb = si > 0 ? Number(process.argv[si + 1]) : 1024;
  const oi = process.argv.indexOf('--only'); const only = oi > 0 ? process.argv[oi + 1].split('|') : null;
  const notes = process.argv.flatMap((a, i) => (a === '--precondition' && process.argv[i + 1] ? [process.argv[i + 1]] : []));
  // [2026-12-30 05:53 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-SEED — --seed-only --keep-src <db> / --src <db>
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] ?? null : null; };
  const keepSrc = arg('--keep-src'); const srcDb = arg('--src');
  if (process.argv.includes('--seed-only')) {
    if (!keepSrc) { console.error('--seed-only needs --keep-src <database>'); process.exit(2); }
    setStepTimeout(4 * 3_600_000);
    const s = await prepareSource({ mb, keepSrc, log: (x) => console.error(x) });
    console.log(JSON.stringify({ seed: s.identity, data: s.data }, null, 1));
    process.exit(0);
  }
  const ev = await measurePhases({ mb, only, keepSrc, src: srcDb, preconditions: preconditionsOf(process.env.TEST_DATABASE_URL ?? 'postgres://x@127.0.0.1:5432/x', { dedicated: process.argv.includes('--dedicated-pg'), notes }), log: (s) => console.error(s) });
  const bad = validatePhases(ev, mb);
  console.log(JSON.stringify(ev.runs.map((r) => ({ name: r.name, restoreMs: r.restoreMs, phases: r.phases, savedPct: r.savedPct })), null, 1));
  if (bad.length) { console.error(`record not consistent:\n  ${bad.join('\n  ')}`); process.exitCode = 1; }
  else if (process.argv.includes('--write')) { writeFileSync(phasesEvidence(mb), `${JSON.stringify(ev, null, 2)}\n`); console.error(`wrote ${path.relative(ROOT, phasesEvidence(mb))}`); }
  await (await import('../../platform/dist/db/client.js')).db.destroy().catch(() => {});
  process.exit(process.exitCode ?? 0);
}
