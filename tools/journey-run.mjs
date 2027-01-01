#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 06:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LF-06 runner — runs journeys of docs/backend-maturity/journeys.json for real and writes
//   journey-evidence@1 records (docs/receipts/journeys/). OB-L0 2026-12-30: pinned v0.9.18 release assets (checked against the release digest,
//   SHA256SUMS and the signed manifest), installed outside every repository, each journey a separate consumer process, a fresh database, never
//   real data or credentials, never PASS on a skipped or unknown step.
//   How: a fresh Docker network with a fresh PostgreSQL 16 container (random owner role, non-superuser, CREATEROLE) and one consumer container
//   (node:24.15.0-bookworm, nothing mounted). tools/journey-consumer.mjs is copied in and run once per journey (`docker exec`); J01 installs and
//   starts the app, J04 and J07 use that running app. Everything is removed at the end.
//   Usage: node tools/journey-run.mjs [--journeys J01,J04,J07] [--write] [--record J02,J05,J06] [--keep]
// [2026-12-30 11:31 PM Johnny Chu - Chu Hoàng Anh] OB-L3 J02/J05/J06 — --record limits --write to the listed journeys (J01 still runs first to install and start the app)
// [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — `--local [--out <dir>]`: an early warning for the next release. Packs THIS working tree (tools/dong-goi.mjs, after `pnpm run build`) and
//   the consumer installs those tarballs instead of the release's, in the same fresh containers. Every report carries `local` (commit, dirty, version)
//   and artifact.source 'local-pack'; journey-evidence refuses them. They go to --out (default: a new folder under the system temp), never under
//   docs/receipts; --local with --write is refused. Checks a local pack cannot have (release digest, release signature) are left out and named.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILES, checkRecord, stepsHash } from './journey-evidence.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const IMAGE = 'node:24.15.0-bookworm';
export const PG_IMAGE = 'postgres:16-alpine';
// [2026-12-31 03:46 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J05-SECRET — skip: a step that waits on an owner decision (the J05 unit steps); it needs a reason, carries no check and never makes the record pass
export const STATUSES = new Set(['pass', 'fail', 'blocked', 'skip']);
/** The Silk J07 reuses: trust.effect-uniqueness R01 (one operation, at most one committed effect) — Idempotency-Key resend on the sample collection. */
export const J07_SILK = 'trust.effect-uniqueness';

/**
 * Build a journey-evidence@1 record from one consumer output. Refuses (throws) a step status outside pass | fail | blocked, and turns a "pass" with
 * no checks, or with any check not true, into "fail": the runner never writes PASS on a step it cannot show.
 */
export function buildRecord({ defs, journeyId, out, source, consumer, machine, notes = [], local = null }) {
  const j = defs.journeys.find((x) => x.id === journeyId);
  if (!j) throw new Error(`journey ${journeyId} is not defined`);
  const byId = new Map((out.steps ?? []).map((s) => [s.id, s]));
  const steps = j.steps.map((d) => {
    const s = byId.get(d.id);
    if (!s) return { id: d.id, status: 'blocked', detail: 'the consumer did not report this step' };
    if (!STATUSES.has(s.status)) throw new Error(`step ${d.id}: status ${s.status} is not pass | fail | blocked | skip`);
    if (s.status === 'skip' && (!String(s.detail ?? '').trim() || Object.keys(s.checks ?? {}).length)) throw new Error(`step ${d.id}: a skip needs a reason and carries no check`);
    const checks = s.checks ?? {};
    const shown = Object.keys(checks).length > 0 && Object.values(checks).every((v) => v === true);
    const status = s.status === 'pass' && !shown ? 'fail' : s.status;
    const refused = d.negative ? (status === 'pass' ? s.refused === true : false) : undefined;
    return { id: d.id, status: d.negative && status === 'pass' && !refused ? 'fail' : status, ...(d.negative ? { refused } : {}), checks, detail: s.detail ?? null, ms: s.ms ?? null };
  });
  const rel = out.release ?? {};
  return {
    schema: 'journey-evidence@1',
    journey: journeyId,
    stepsHash: stepsHash(j),
    measuredAt: new Date().toISOString(),
    // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — a local pack is named as such, never as the target release
    ...(local ? { local } : {}),
    artifact: local ? { source: 'local-pack', version: local.version, commit: local.commit, assets: (rel.assets ?? []).map((a) => ({ name: a.name, sha256: a.sha256 })) }
      : { source: 'github-release', repo: defs.target.repo, tag: defs.target.tag, publishedAt: rel.publishedAt ?? null, assets: (rel.assets ?? []).map((a) => ({ name: a.name, sha256: a.sha256, releaseDigest: a.releaseDigest })) },
    source,
    consumer,
    machine,
    steps,
    result: steps.every((s) => s.status === 'pass') ? 'pass' : 'fail',
    notes,
  };
}

/** [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — where local reports go: --out or a new temp folder; never under docs/receipts (throws). */
// [2027-01-01 06:59 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-425 — J06 and J08 check state that J03 and J05 leave in the same consumer (a J03 record, the J05 denials). Without them earlier in the run both
//   fail for the run order, not the release (run 97da6ce7: --journeys J01,J06,J08). Refuse such a run before any container starts.
export const RUN_NEEDS = { J06: ['J03', 'J05'], J08: ['J03', 'J05'] };
export function checkRunOrder(ids) {
  const bad = [];
  for (const [j, needs] of Object.entries(RUN_NEEDS)) {
    const at = ids.indexOf(j);
    if (at < 0) continue;
    const missing = needs.filter((n) => { const i = ids.indexOf(n); return i < 0 || i > at; });
    if (missing.length) bad.push(`${j} needs ${missing.join(', ')} before it in the same run`);
  }
  if (bad.length) throw new Error(`journey-run: ${bad.join('; ')} (e.g. --journeys J01,J03,J05,J06,J08 --record J06,J08)`);
}
export function localOutDir(arg) {
  const d = path.resolve(arg ?? mkdtempSync(path.join(os.tmpdir(), 'journey-local-')));
  const receipts = path.resolve(ROOT, 'docs', 'receipts');
  const rel = path.relative(receipts, d);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error(`local reports never go under docs/receipts (${d})`);
  return d;
}

const dk = (args, opts = {}) => { const r = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60 * 60_000, ...opts }); return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }; };
const must = (r, what) => { if (r.status !== 0) throw new Error(`${what}: ${r.err || r.out}`); return r.out; };
const git = (a) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).stdout.trim();

/** The Silk reference handed to the consumer, from the repository's own tag object (not from the network). */
export function silkRefAt(tag, id) {
  const ix = JSON.parse(spawnSync('git', ['-C', ROOT, 'show', `${tag}:docs/silk/index.json`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).stdout);
  const item = ix.items.find((i) => i.id === id);
  const bytes = spawnSync('git', ['-C', ROOT, 'show', `${tag}:${item.path}`], { maxBuffer: 16 * 1024 * 1024 }).stdout;
  return `${item.repo}:${item.id}@${item.version}#sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

// [2027-01-01 10:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-428 — every argument is checked before anything starts: an unknown flag, a flag without its value or a
//   stray word is a usage error (exit 2, nothing started); --help / -h prints the usage. Before, anything unknown ran the default journeys in Docker.
export const USAGE = 'Usage: node tools/journey-run.mjs [--journeys J01,J04,J07] [--write] [--record J02,J05,J06] [--keep] [--local [--out <dir>]] [--help]';
const VALUE_FLAGS = new Set(['--journeys', '--record', '--out']);
const BOOL_FLAGS = new Set(['--write', '--keep', '--local']);
export function parseArgs(argv) {
  const bad = (msg) => Object.assign(new Error(`journey-run: ${msg}\n${USAGE}`), { usage: true });
  const o = { ids: ['J01', 'J04', 'J07'], record: null, out: null, write: false, keep: false, local: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { o.help = true; continue; }
    if (BOOL_FLAGS.has(a)) { o[a.slice(2)] = true; continue; }
    if (VALUE_FLAGS.has(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw bad(`${a} needs a value`);
      i += 1;
      if (a === '--journeys') o.ids = v.split(','); else if (a === '--record') o.record = v.split(','); else o.out = v;
      continue;
    }
    throw bad(a.startsWith('-') ? `unknown option ${a}` : `unexpected argument ${a}`);
  }
  return o;
}

async function main() {
  const argv = process.argv.slice(2);
  let opts;
  try { opts = parseArgs(argv); } catch (e) { if (!e.usage) throw e; console.error(e.message); process.exit(2); }
  if (opts.help) { console.log(USAGE); return; }
  const ids = opts.ids;
  checkRunOrder(ids); // [2027-01-01 06:59 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-425
  const defs = JSON.parse(readFileSync(path.join(ROOT, FILES.defs), 'utf8'));
  const commit = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain']) !== '';
  const tag = defs.target.tag;
  const run = randomBytes(4).toString('hex');
  const net = `ob-journey-${run}`, pg = `ob-journey-pg-${run}`, box = `ob-journey-node-${run}`;
  const owner = `j_owner_${run}`, ownerPw = randomBytes(18).toString('hex'), db = `j_app_${run}`, superPw = randomBytes(18).toString('hex');
  const log = (s) => console.error(`[journey-run ${run}] ${s}`);
  // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL — local mode: pack this tree first; refuse --write
  const isLocal = argv.includes('--local');
  let local = null, outDir = null, packDir = null;
  if (isLocal) {
    if (argv.includes('--write')) throw new Error('--local reports are never written to docs/receipts: drop --write (use --out <dir>)');
    const oi = argv.indexOf('--out'); outDir = localOutDir(oi >= 0 ? argv[oi + 1] : undefined); mkdirSync(outDir, { recursive: true });
    const version = JSON.parse(readFileSync(path.join(ROOT, 'packages/server/package.json'), 'utf8')).version;
    packDir = mkdtempSync(path.join(os.tmpdir(), 'journey-pack-'));
    const p = spawnSync(process.execPath, [path.join(ROOT, 'tools/dong-goi.mjs'), version, packDir, '--goc', 'file:/work/rel/'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (p.status !== 0) throw new Error(`pack failed: ${(p.stderr || p.stdout).slice(-800)}`);
    local = { commit, dirty, version, packedAt: new Date().toISOString() };
    log(`local pack of ${commit.slice(0, 12)}${dirty ? ' (dirty)' : ''} version ${version} → reports in ${outDir}`);
  }
  const records = [];
  try {
    // [2026-12-31 12:05 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J03 — Docker's default address pools can be used up by other projects on the machine ("fully subnetted"):
    //   then the run takes an explicit private /24 of its own instead of failing; the network is still removed at the end
    let nr = dk(['network', 'create', net]);
    for (let i = 0; nr.status !== 0 && /fully subnetted/.test(nr.err) && i < 8; i++) nr = dk(['network', 'create', '--subnet', `10.213.${Math.floor(Math.random() * 250) + 2}.0/24`, net]);
    must(nr, 'network');
    must(dk(['run', '-d', '--name', pg, '--network', net, '--network-alias', 'pg', '-e', `POSTGRES_PASSWORD=${superPw}`, PG_IMAGE]), 'postgres');
    for (let i = 0; i < 60 && dk(['exec', pg, 'pg_isready', '-U', 'postgres']).status !== 0; i++) await new Promise((r) => setTimeout(r, 1000));
    await new Promise((r) => setTimeout(r, 2000));
    const psql = (sql) => must(dk(['exec', pg, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql]), `psql ${sql.slice(0, 40)}`);
    psql(`CREATE ROLE ${owner} LOGIN CREATEROLE PASSWORD '${ownerPw}'`);
    psql(`CREATE DATABASE ${db} OWNER ${owner}`);
    // [2026-12-31 01:41 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08 — two empty databases the operator makes for the restore (the owner role may not CREATE DATABASE): the restore target and a second one the changed backup must leave empty
    psql(`CREATE DATABASE ${db}_restore OWNER ${owner}`);
    psql(`CREATE DATABASE ${db}_foreign OWNER ${owner}`);
    const postgres = psql('SHOW server_version');
    const ownerRole = psql(`SELECT 'superuser=' || rolsuper || ' createrole=' || rolcreaterole || ' bypassrls=' || rolbypassrls FROM pg_roles WHERE rolname = '${owner}'`);
    must(dk(['run', '-d', '--init', '--name', box, '--network', net, '--memory', '4g', '-w', '/work', IMAGE, 'sleep', 'infinity']), 'consumer container');
    must(dk(['exec', box, 'mkdir', '-p', '/work/out']), 'mkdir');
    must(dk(['cp', path.join(ROOT, 'tools/journey-consumer.mjs'), `${box}:/work/consumer.mjs`]), 'copy consumer');
    const silkRef = silkRefAt(tag, J07_SILK);
    const port = 4100 + Math.floor(Math.random() * 500);
    if (isLocal) { must(dk(['exec', box, 'mkdir', '-p', '/work/rel']), 'mkdir rel'); must(dk(['cp', `${packDir}/.`, `${box}:/work/rel`]), 'copy local pack'); } // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL
    for (const id of ids) {
      log(`run ${id} as its own process in ${box}`);
      const env = [...(isLocal ? ['-e', 'JOURNEY_LOCAL=1'] : []), '-e', `JOURNEY_REPO=${defs.target.repo}`, '-e', `JOURNEY_TAG=${tag}`, '-e', `JOURNEY_PORT=${port}`, '-e', `JOURNEY_APP_NAME=app_${run}`, '-e', `JOURNEY_SILK_REF=${silkRef}`,
        '-e', `DATABASE_URL=postgres://${owner}:${ownerPw}@pg:5432/${db}`,
        '-e', `J08_RESTORE_DATABASE_URL=postgres://${owner}:${ownerPw}@pg:5432/${db}_restore`, '-e', `J08_FOREIGN_DATABASE_URL=postgres://${owner}:${ownerPw}@pg:5432/${db}_foreign`,
        // [2026-12-31 03:10 AM Johnny Chu - Chu Hoàng Anh] OB-L3 J08-GUIDE — the README's BACKUP_ADMIN_URL: a login allowed to CREATE DATABASE (verify's scratch copy, the restore target)
        '-e', `BACKUP_ADMIN_URL=postgres://postgres:${superPw}@pg:5432/postgres`];
      const r = dk(['exec', ...env, box, 'node', '/work/consumer.mjs', id]);
      log(`${id}: exit ${r.status} ${r.out.split('\n').pop()}${r.status ? ` ${r.err.slice(-400)}` : ''}`);
      const out = JSON.parse(must(dk(['exec', box, 'cat', `/work/out/${id}.json`]), `read ${id} output`));
      const rec = buildRecord({
        defs, journeyId: id, out,
        source: { commit, dirty, runner: 'tools/journey-run.mjs', consumerScript: 'tools/journey-consumer.mjs' },
        consumer: { mode: 'container', outsideRepo: out.consumer.outsideRepo === true, coreCheckout: out.consumer.coreCheckout === true, image: IMAGE, how: 'one container with nothing mounted; this journey ran as its own `node consumer.mjs` process; PostgreSQL in a separate fresh container' },
        machine: { ...out.machine, postgres, postgresImage: PG_IMAGE, dbRole: ownerRole, host: `${os.type()} ${os.release()} (Docker Desktop)` },
        local, // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL
        notes: id === 'J07' ? [`Silk reference handed to the consumer, computed from git ${tag}:docs/silk (repository tag object); the consumer downloads the file from GitHub and compares`] : [],
      });
      if (id === 'J07') { const rc = dk(['exec', box, 'cat', '/work/out/J07-receipt.json']); if (rc.status === 0) rec.receipt = JSON.parse(rc.out); }
      const bad = checkRecord(rec, defs);
      log(`${id}: ${rec.result} — ${bad.length ? bad.join('; ') : 'record valid'}`);
      records.push(rec);
    }
    if (isLocal) { // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL
      for (const rec of records) writeFileSync(path.join(outDir, `${rec.journey}-local.json`), `${JSON.stringify(rec, null, 2)}\n`);
      log(`wrote ${records.length} local report(s) to ${outDir} (never evidence)`);
    }
    if (argv.includes('--write') && !isLocal) {
      const dir = path.join(ROOT, FILES.records); mkdirSync(dir, { recursive: true });
      const ri = argv.indexOf('--record'); const only = ri >= 0 ? new Set(argv[ri + 1].split(',')) : null;
      for (const rec of records.filter((x) => !only || only.has(x.journey))) { const f = path.join(dir, `${rec.journey}-${tag}.json`); writeFileSync(f, `${JSON.stringify(rec, null, 2)}\n`); log(`wrote ${path.relative(ROOT, f)}`); }
    }
    console.log(JSON.stringify(records.map((r) => ({ journey: r.journey, result: r.result, steps: r.steps.map((s) => `${s.id}=${s.status}`).join(' '), valid: checkRecord(r, defs).length === 0 })), null, 1));
  } finally {
    if (!argv.includes('--keep')) { dk(['rm', '-f', box, pg]); dk(['network', 'rm', net]); }
    if (packDir) (await import('node:fs')).rmSync(packDir, { recursive: true, force: true }); // [2026-12-31 01:48 AM Johnny Chu - Chu Hoàng Anh] OB-L3 JOURNEY-LOCAL
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
