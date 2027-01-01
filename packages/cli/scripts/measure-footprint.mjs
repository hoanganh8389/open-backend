#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:08 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN10 — gate LEAN-10 "required service count, resource footprint and workload measured and published". Measure only: no target.
//   ① service count: read from templates/tarball-app/compose.yaml (long-running = restart ≠ "no"); ② footprint of N fresh installs of the quick start
//   (measure-quickstart.mjs oneRun, release packed by tools/dong-goi.mjs, warm npm cache primed once): app RSS after the first authenticated CRUD,
//   installed node_modules size, database size; ③ the owner-approved PS-01 workload (Q-STAB-2 A) N times (lean10-ps01-run.mjs): latency, error count,
//   load-process RSS, database size. Machine profile from OB-L4's ob15-measure (read-only); a dev profile is published, never counted against a target.
//
//   node packages/cli/scripts/measure-footprint.mjs --admin-url <postgres url allowed to CREATE DATABASE> [--runs 5] [--rel <packed folder> | --release vX.Y.Z] [--out docs/receipts/LEAN-10-footprint]
// [2026-12-30 07:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — --release: the published GitHub Release (assets checked against digest + SHA256SUMS), every quick start line runs as written.
//   (TEST_DATABASE_URL is used for --admin-url and by the PS-01 runs.) Check nobody else loads the shared PostgreSQL before a run (L-219).
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { classify, conditionsMarkdown, fetchRelease, freshDb, machine, oneRun, portFree, PRE_FIX_ROLE_WARN, preFixGuard, quickstartCommands, watchConditions } from './measure-quickstart.mjs';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const COMPOSE = path.join(REPO, 'templates', 'tarball-app', 'compose.yaml');
const README = path.join(REPO, 'templates', 'tarball-app', 'README.md');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const WIN = process.platform === 'win32';
export const SCHEMA = 'lean10-footprint@1';
export const MIN_RUNS = 5;

/** Services of a compose file: name → { image, restart, build }. Only the two-space service level is read. */
export function composeServices(text) {
  const out = {}; let inServices = false; let cur = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) { inServices = line.startsWith('services:'); cur = null; continue; }
    if (!inServices) continue;
    const s = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (s) { cur = out[s[1]] = {}; continue; }
    const kv = cur && line.match(/^ {4}(image|restart|build):\s*(.*)$/);
    if (kv) cur[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}
/** { longRunning: [...], oneShot: [...] } of the template compose. */
export function serviceCount(text) {
  const svc = composeServices(text);
  const longRunning = Object.keys(svc).filter((n) => (svc[n].restart ?? 'no') !== 'no').sort();
  return { longRunning, oneShot: Object.keys(svc).filter((n) => !longRunning.includes(n)).sort(), count: longRunning.length };
}

/** Resident memory of another process, MB (Windows: working set; elsewhere: ps rss). */
export function rssMbOf(pid) {
  const r = WIN
    ? spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64`], { encoding: 'utf8' })
    : spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' });
  const n = Number(String(r.stdout).trim());
  if (r.status !== 0 || !Number.isFinite(n) || n <= 0) throw new Error(`no memory reading for pid ${pid}`);
  return Math.round((WIN ? n / 1048576 : n / 1024) * 10) / 10;
}
/** Bytes under a folder (files only, symlinks not followed). */
export function folderBytes(dir) {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += folderBytes(p); else if (e.isFile()) n += statSync(p).size;
  }
  return n;
}
const mb = (b) => Math.round((b / 1048576) * 10) / 10;
async function dbMb(url) { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return mb(Number((await c.query('SELECT pg_database_size(current_database()) AS b')).rows[0].b)); } finally { await c.end(); } }

// [2026-12-29 03:25 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN10 — L-219: sample other sessions on the shared PostgreSQL every 10 s during the runs; the record states what it saw (busy samples + database names).
export function watchOtherLoad(adminUrl, mine = /^(lean10_|oc_t_lean10_)/) {
  const samples = []; const seen = new Set();
  const tick = async () => {
    const c = new pg.Client({ connectionString: adminUrl });
    try {
      await c.connect();
      const r = await c.query("SELECT DISTINCT datname FROM pg_stat_activity WHERE state <> 'idle' AND datname IS NOT NULL AND datname <> 'postgres' AND pid <> pg_backend_pid()");
      const dbs = r.rows.map((x) => x.datname).filter((d) => !mine.test(d));
      dbs.forEach((d) => seen.add(d)); samples.push(dbs.length);
    } catch { samples.push(null); } finally { await c.end().catch(() => {}); }
  };
  const h = setInterval(tick, 10_000); tick();
  return () => { clearInterval(h); const ok = samples.filter((x) => x != null); return { samples: ok.length, busySamples: ok.filter((x) => x > 0).length, databases: [...seen].sort() }; };
}
/** Nearest-rank median (a value that was measured, no interpolation) and max. */
export function stat(xs) { const s = [...xs].sort((a, b) => a - b); return s.length ? { median: s[Math.ceil(s.length / 2) - 1], max: s.at(-1) } : { median: null, max: null }; }
export const INSTALL_KEYS = ['appRssMb', 'nodeModulesMb', 'dbMb'];
export const WORKLOAD_KEYS = ['p50Ms', 'p95Ms', 'p99Ms', 'errors', 'rssBeforeMb', 'rssAfterMb', 'dbMb'];
export function stats(runs, keys, pick = (r) => r) {
  const ok = runs.filter((r) => r.ok).map(pick);
  return { runs: runs.length, passed: ok.length, failed: runs.length - ok.length, ...Object.fromEntries(keys.map((k) => [k, stat(ok.map((r) => r[k]))])) };
}

export const PRECONDITIONS = [
  'A PostgreSQL server is already running and reachable with a role allowed to CREATE DATABASE; every install and every workload run gets a new empty database. PostgreSQL itself (one of the two services) is not measured here.',
  'Node.js and npm are already installed (versions in machine). The core comes from release tarballs packed from the current source before the runs; each install is a new folder outside the repository that never reads a core checkout.',
  'Installs share one npm cache filled by an uncounted priming install, so network speed does not change the footprint. Port 4100 on 127.0.0.1 is free; runs are sequential on one machine.',
  'Install footprint: resident memory of the app process (Windows working set, elsewhere ps rss), read about 2 s after the quick start first authenticated CRUD; node_modules size of the app folder; database size (pg_database_size) at that moment.',
  'Workload: the owner-approved PS-01 load (Q-STAB-2 A, 2026-12-18): seed_rows through the core import path, then rounds × concurrency on the golden module through runAction in one load process (no HTTP). Recorded: latency p50 / p95 / p99, error count, load-process RSS before and after the measured rounds, database size after.',
  'Measured only: no footprint target is set. PS-01 latency limits count only on the linux-ref profile; on any other profile the numbers are published and not counted against any target. Other load on the machine is not controlled; other sessions on the shared PostgreSQL are sampled every 10 s during the runs and reported (concurrentDbActivity).',
];

// [2026-12-30 07:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — same list, second line says the core and CLI are the published release instead of tarballs packed from source.
export const PRECONDITIONS_RELEASE = PRECONDITIONS.map((x, i) => (i === 1 ? 'Node.js and npm are already installed (versions in machine). The core and CLI come from the published GitHub Release named in artifact, downloaded once and checked against the release digest and SHA256SUMS before the runs; every quick start line runs as written; each install is a new folder outside the repository that never reads a core checkout.' : x));
export const preconditionsFor = (rep) => (rep?.artifact ? PRECONDITIONS_RELEASE : PRECONDITIONS);

/** Problems of a record (empty = good). */
export function checkRecord(rep, { composeText, commands }) {
  const out = [];
  if (rep?.schema !== SCHEMA) return [`schema ${rep?.schema}: need ${SCHEMA}`];
  if (rep.source?.dirty !== false) out.push('measured from a dirty working tree');
  if (JSON.stringify(rep.preconditions) !== JSON.stringify(preconditionsFor(rep))) out.push('preconditions missing or not the stated list');
  if (JSON.stringify(rep.commands) !== JSON.stringify(commands)) out.push('the record measured another quick start block than the README has now: rerun the measurement');
  if (rep.artifact && !(rep.artifact.source === 'github-release' && rep.artifact.tag === `v${rep.version}` && rep.artifact.assets?.length && rep.artifact.assets.every((a) => /^[0-9a-f]{64}$/.test(a.sha256) && a.sha256 === a.releaseDigest && a.sha256 === a.sums))) out.push('artifact: not a published release whose every asset matches its digest and SHA256SUMS');
  // [2026-12-30 08:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 — G15 (#1260) reads the top-level release against journeys.json › target.tag: a release measurement carries it, a source-tree one does not
  if (rep.artifact ? rep.release !== rep.artifact.tag : rep.release !== undefined) out.push('release: a release measurement carries release = artifact.tag (G15); a source-tree one has none'); // [2026-12-30 07:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918
  if (JSON.stringify(rep.services) !== JSON.stringify(serviceCount(composeText))) out.push('service count does not match templates/tarball-app/compose.yaml now');
  for (const k of ['profile', 'os', 'cpu', 'node', 'npm', 'postgres']) if (!rep.machine?.[k]) out.push(`machine.${k} missing`);
  const oc = rep.concurrentDbActivity;
  if (!oc || !(oc.samples > 0) || typeof oc.busySamples !== 'number' || !Array.isArray(oc.databases)) out.push('concurrentDbActivity missing');
  if (rep.countsAgainstTarget !== (rep.machine?.profile === 'linux-ref' ? 'ps01-latency-only' : false)) out.push('countsAgainstTarget wrong for the machine profile');
  for (const [part, keys, pick] of [['installs', INSTALL_KEYS, (r) => r.footprint], ['workload', WORKLOAD_KEYS, (r) => r.data]]) {
    const p = rep[part];
    if (!p || !Array.isArray(p.runs)) { out.push(`${part} missing`); continue; }
    if (p.runs.length < MIN_RUNS) out.push(`${part}: ${p.runs.length} runs < ${MIN_RUNS}`);
    for (const [i, r] of p.runs.entries()) {
      if (r.ok) { for (const k of keys) if (typeof pick(r)?.[k] !== 'number') out.push(`${part} run ${i + 1}: ${k} not measured`); }
      else if (!r.error) out.push(`${part} run ${i + 1}: failed run without error`);
    }
    if (!p.runs.some((r) => r.ok)) out.push(`${part}: no passing run`);
    if (JSON.stringify(p.summary) !== JSON.stringify(stats(p.runs, keys, pick))) out.push(`${part}: summary does not match its runs`);
  }
  return out;
}

// [2027-01-01 11:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 FR07 — exported for its test; a workload with no passing run has load null (FR07 attempt 3 crashed here)
export function markdown(rep) {
  const i = rep.installs.summary, w = rep.workload.summary;
  const row = (label, s, unit) => `| ${label} | ${s.median ?? '—'} ${unit} | ${s.max ?? '—'} ${unit} |`;
  return [
    `<!-- generated by packages/cli/scripts/measure-footprint.mjs — do not edit by hand -->`,
    '# LEAN-10: services, footprint and workload, measured', '',
    `Version ${rep.version}, source \`${rep.source.commit.slice(0, 12)}\`, measured ${rep.generatedAt}. Machine profile **${rep.machine.profile}** (${rep.machine.os}, ${rep.machine.cpu}, ${rep.machine.cores} cores, ${rep.machine.memGb} GB, Node ${rep.machine.node}, npm ${rep.machine.npm}, PostgreSQL ${rep.machine.postgres}). ${rep.countsAgainstTarget ? 'PS-01 latency counts on this profile.' : 'Dev profile: the numbers are published and not counted against any target.'} No footprint target is set.`, '', ...(rep.preFixRoleWarn ? [`Start state: ${rep.preFixRoleWarn}`, ''] : []),
    ...(rep.artifact ? [`Core and CLI from the published GitHub Release ${rep.artifact.tag} (${rep.artifact.assets.length} assets checked against the release digest and SHA256SUMS); every quick start line ran as written.`, ''] : []), // [2026-12-30 07:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918
    'Preconditions:', '', ...rep.preconditions.map((p) => `- ${p}`), '',
    ...conditionsMarkdown(rep.conditions), // [2026-12-30 09:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 (OB-L0 2026-12-30: measure under the not-quiet rule when other load cannot be stopped)
    '## Required services', '', `Long-running: **${rep.services.count}** (${rep.services.longRunning.join(', ')}). One-shot: ${rep.services.oneShot.join(', ') || 'none'}. Source: templates/tarball-app/compose.yaml.`, '',
    `## Footprint of a fresh install (${i.passed}/${i.runs} runs passed)`, '', '| Measure | Median | Max |', '|---|---|---|',
    row('App process memory after the first authenticated CRUD', i.appRssMb, 'MB'), row('Installed node_modules', i.nodeModulesMb, 'MB'), row('Database size', i.dbMb, 'MB'), '',
    `## Workload PS-01 (${w.passed}/${w.runs} runs passed; ${rep.workload.load ? `${rep.workload.load.rounds} rounds × ${rep.workload.load.concurrency} on ${rep.workload.load.seedRows} seed rows` : 'no run passed, so no load shape'})`, '', '| Measure | Median | Max |', '|---|---|---|',
    row('Latency p50', w.p50Ms, 'ms'), row('Latency p95', w.p95Ms, 'ms'), row('Latency p99', w.p99Ms, 'ms'), row('Errors', w.errors, ''), row('Load process memory before', w.rssBeforeMb, 'MB'), row('Load process memory after', w.rssAfterMb, 'MB'), row('Database size after', w.dbMb, 'MB'), '',
    '## Other load on the shared PostgreSQL', '', rep.concurrentDbActivity.busySamples ? `Other sessions were active in ${rep.concurrentDbActivity.busySamples} of ${rep.concurrentDbActivity.samples} samples (every 10 s): ${rep.concurrentDbActivity.databases.join(', ')}. Latency figures may be affected.` : `No other session was active in ${rep.concurrentDbActivity.samples} samples (every 10 s).`, '',
    'Every run is in the JSON record next to this file.', '',
  ].join('\n');
}

function args(argv) {
  const o = { runs: MIN_RUNS, rel: null, release: null, conditions: null, out: path.join(REPO, 'docs', 'receipts', 'LEAN-10-footprint'), adminUrl: process.env.TEST_DATABASE_URL };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--runs') { o.runs = Number(v); i++; } else if (a === '--rel') { o.rel = path.resolve(v); i++; } else if (a === '--release') { o.release = v; i++; } else if (a === '--conditions') { o.conditions = path.resolve(v); i++; } else if (a === '--out') { o.out = path.resolve(v); i++; } else if (a === '--admin-url') { o.adminUrl = v; i++; } else if (a === '--accept-pre-fix-role-warn') { o.acceptPreFixRoleWarn = true; } else throw new Error(`unknown argument ${a}`);
  }
  if (!o.adminUrl) throw new Error('need --admin-url or TEST_DATABASE_URL');
  if (o.rel && o.release) throw new Error('--rel and --release are exclusive');
  if (o.release && !/^v\d+\.\d+\.\d+$/.test(o.release)) throw new Error('--release needs vX.Y.Z');
  // [2026-12-31 02:11 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER — the strict start (READY READY) with the one pre-fix allowance, same as measure-quickstart
  preFixGuard(o);
  if (!(o.runs >= MIN_RUNS)) throw new Error(`--runs must be ≥ ${MIN_RUNS}`);
  return o;
}

async function main() {
  const o = args(process.argv);
  const commands = quickstartCommands(readFileSync(README, 'utf8'));
  const port = commands.map(classify).find((c) => c.kind === 'curl').port;
  const home = mkdtempSync(path.join(os.tmpdir(), 'lean10-'));
  let rel = o.rel;
  let artifact = null; // [2026-12-30 07:41 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918
  if (o.release) { artifact = await fetchRelease(o.release, path.join(home, 'release')); if (artifact.tag !== `v${VER}`) throw new Error(`--release ${o.release} is not the version of this tree (${VER})`); }
  else if (!rel) { rel = path.join(home, 'rel'); await run(process.execPath, ['tools/dong-goi.mjs', VER, rel, '--goc', `file:${rel.split(path.sep).join('/')}/`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 900_000 }); }
  const git = async (...a) => (await run('git', a, { cwd: REPO, encoding: 'utf8' })).stdout.trim();
  const { machineProfile } = await import('../../server/test/ob15-measure.mjs');
  const prof = await machineProfile(o.adminUrl);
  const m = await machine(o.adminUrl);
  const rep = { schema: SCHEMA, preconditions: artifact ? PRECONDITIONS_RELEASE : PRECONDITIONS, generatedAt: new Date().toISOString(), version: VER, source: { commit: await git('rev-parse', 'HEAD'), dirty: (await git('status', '--porcelain', '--untracked-files=no')) !== '' }, commands, ...(artifact ? { release: artifact.tag, artifact } : {}), machine: { profile: prof.profile, ...m }, countsAgainstTarget: prof.profile === 'linux-ref' ? 'ps01-latency-only' : false, services: serviceCount(readFileSync(COMPOSE, 'utf8')), ...(o.acceptPreFixRoleWarn ? { preFixRoleWarn: PRE_FIX_ROLE_WARN } : {}) };
  const stopWatch = watchOtherLoad(o.adminUrl);
  const stopConditions = o.conditions ? watchConditions(o.conditions) : null; // [2026-12-30 09:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2-0918 (OB-L0 2026-12-30: measure under the not-quiet rule when other load cannot be stopped)
  const cache = path.join(home, 'cache');
  const probe = async ({ pid, appDir, dbUrl }) => { await new Promise((r) => setTimeout(r, 2000)); return { appRssMb: rssMbOf(pid), nodeModulesMb: mb(folderBytes(path.join(appDir, 'node_modules'))), dbMb: await dbMb(dbUrl) }; };
  { const w = path.join(home, 'prime'); mkdirSync(w); const p = await oneRun({ commands, rel, dbUrl: await freshDb(o.adminUrl, 'lean10_prime'), cache, work: w, acceptPreFixRoleWarn: Boolean(o.acceptPreFixRoleWarn) }); if (!p.ok) throw new Error(`priming install failed at ${p.failedStep}: ${p.error}`); }
  const installs = [];
  for (let i = 0; i < o.runs; i++) {
    if (!(await portFree(port))) { installs.push({ ok: false, error: `port ${port} is busy` }); continue; }
    const w = path.join(home, `install-${i + 1}`); mkdirSync(w);
    const r = await oneRun({ commands, rel, dbUrl: await freshDb(o.adminUrl, `lean10_install_${i + 1}`), cache, work: w, probe, acceptPreFixRoleWarn: Boolean(o.acceptPreFixRoleWarn) });
    installs.push(r.ok ? { ok: true, totalS: r.total, footprint: r.footprint } : { ok: false, failedStep: r.failedStep, error: r.error });
    console.error(`install ${i + 1}/${o.runs}: ${r.ok ? JSON.stringify(r.footprint) : `FAILED at ${r.failedStep}: ${r.error}`}`);
  }
  rep.installs = { runs: installs, summary: stats(installs, INSTALL_KEYS, (r) => r.footprint) };
  const work = [];
  for (let i = 0; i < o.runs; i++) {
    const r = spawnSync(process.execPath, [path.join(HERE, 'lean10-ps01-run.mjs'), String(20261229 + i)], { encoding: 'utf8', env: { ...process.env, TEST_DATABASE_URL: o.adminUrl }, maxBuffer: 1 << 26, timeout: 900_000 });
    let x; try { x = JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch { x = { ok: false, error: `no JSON (exit ${r.status}): ${(r.stderr || '').slice(-400)}` }; }
    work.push(x);
    console.error(`workload ${i + 1}/${o.runs}: ${x.ok ? JSON.stringify(x.data) : `FAILED: ${x.error}`}`);
  }
  rep.concurrentDbActivity = stopWatch();
  if (stopConditions) rep.conditions = await stopConditions();
  console.error('TIMING DONE');
  const first = work.find((x) => x.ok)?.data;
  rep.workload = { name: 'PS-01', approved: 'owner 2026-12-18, Q-STAB-2 A', load: first ? { rounds: first.rounds, concurrency: first.concurrency, seedRows: first.seedRows } : null, runs: work, summary: stats(work, WORKLOAD_KEYS, (r) => r.data) };
  const bad = checkRecord(rep, { composeText: readFileSync(COMPOSE, 'utf8'), commands });
  mkdirSync(path.dirname(o.out), { recursive: true });
  writeFileSync(`${o.out}.json`, `${JSON.stringify(rep, null, 2)}\n`);
  writeFileSync(`${o.out}.md`, markdown(rep));
  rmSync(home, { recursive: true, force: true });
  console.log(`wrote ${path.relative(REPO, o.out)}.{json,md}`);
  if (bad.length) { console.error(`record has problems:\n  ${bad.join('\n  ')}`); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
