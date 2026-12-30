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
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILES, checkRecord, stepsHash } from './journey-evidence.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const IMAGE = 'node:24.15.0-bookworm';
export const PG_IMAGE = 'postgres:16-alpine';
export const STATUSES = new Set(['pass', 'fail', 'blocked']);
/** The Silk J07 reuses: trust.effect-uniqueness R01 (one operation, at most one committed effect) — Idempotency-Key resend on the sample collection. */
export const J07_SILK = 'trust.effect-uniqueness';

/**
 * Build a journey-evidence@1 record from one consumer output. Refuses (throws) a step status outside pass | fail | blocked, and turns a "pass" with
 * no checks, or with any check not true, into "fail": the runner never writes PASS on a step it cannot show.
 */
export function buildRecord({ defs, journeyId, out, source, consumer, machine, notes = [] }) {
  const j = defs.journeys.find((x) => x.id === journeyId);
  if (!j) throw new Error(`journey ${journeyId} is not defined`);
  const byId = new Map((out.steps ?? []).map((s) => [s.id, s]));
  const steps = j.steps.map((d) => {
    const s = byId.get(d.id);
    if (!s) return { id: d.id, status: 'blocked', detail: 'the consumer did not report this step' };
    if (!STATUSES.has(s.status)) throw new Error(`step ${d.id}: status ${s.status} is not pass | fail | blocked`);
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
    artifact: { source: 'github-release', repo: defs.target.repo, tag: defs.target.tag, publishedAt: rel.publishedAt ?? null, assets: (rel.assets ?? []).map((a) => ({ name: a.name, sha256: a.sha256, releaseDigest: a.releaseDigest })) },
    source,
    consumer,
    machine,
    steps,
    result: steps.every((s) => s.status === 'pass') ? 'pass' : 'fail',
    notes,
  };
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

async function main() {
  const argv = process.argv.slice(2);
  const ji = argv.indexOf('--journeys');
  const ids = ji >= 0 ? argv[ji + 1].split(',') : ['J01', 'J04', 'J07'];
  const defs = JSON.parse(readFileSync(path.join(ROOT, FILES.defs), 'utf8'));
  const commit = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain']) !== '';
  const tag = defs.target.tag;
  const run = randomBytes(4).toString('hex');
  const net = `ob-journey-${run}`, pg = `ob-journey-pg-${run}`, box = `ob-journey-node-${run}`;
  const owner = `j_owner_${run}`, ownerPw = randomBytes(18).toString('hex'), db = `j_app_${run}`, superPw = randomBytes(18).toString('hex');
  const log = (s) => console.error(`[journey-run ${run}] ${s}`);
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
    for (const id of ids) {
      log(`run ${id} as its own process in ${box}`);
      const env = ['-e', `JOURNEY_REPO=${defs.target.repo}`, '-e', `JOURNEY_TAG=${tag}`, '-e', `JOURNEY_PORT=${port}`, '-e', `JOURNEY_APP_NAME=app_${run}`, '-e', `JOURNEY_SILK_REF=${silkRef}`,
        '-e', `DATABASE_URL=postgres://${owner}:${ownerPw}@pg:5432/${db}`,
        '-e', `J08_RESTORE_DATABASE_URL=postgres://${owner}:${ownerPw}@pg:5432/${db}_restore`, '-e', `J08_FOREIGN_DATABASE_URL=postgres://${owner}:${ownerPw}@pg:5432/${db}_foreign`];
      const r = dk(['exec', ...env, box, 'node', '/work/consumer.mjs', id]);
      log(`${id}: exit ${r.status} ${r.out.split('\n').pop()}${r.status ? ` ${r.err.slice(-400)}` : ''}`);
      const out = JSON.parse(must(dk(['exec', box, 'cat', `/work/out/${id}.json`]), `read ${id} output`));
      const rec = buildRecord({
        defs, journeyId: id, out,
        source: { commit, dirty, runner: 'tools/journey-run.mjs', consumerScript: 'tools/journey-consumer.mjs' },
        consumer: { mode: 'container', outsideRepo: out.consumer.outsideRepo === true, coreCheckout: out.consumer.coreCheckout === true, image: IMAGE, how: 'one container with nothing mounted; this journey ran as its own `node consumer.mjs` process; PostgreSQL in a separate fresh container' },
        machine: { ...out.machine, postgres, postgresImage: PG_IMAGE, dbRole: ownerRole, host: `${os.type()} ${os.release()} (Docker Desktop)` },
        notes: id === 'J07' ? [`Silk reference handed to the consumer, computed from git ${tag}:docs/silk (repository tag object); the consumer downloads the file from GitHub and compares`] : [],
      });
      if (id === 'J07') { const rc = dk(['exec', box, 'cat', '/work/out/J07-receipt.json']); if (rc.status === 0) rec.receipt = JSON.parse(rc.out); }
      const bad = checkRecord(rec, defs);
      log(`${id}: ${rec.result} — ${bad.length ? bad.join('; ') : 'record valid'}`);
      records.push(rec);
    }
    if (argv.includes('--write')) {
      const dir = path.join(ROOT, FILES.records); mkdirSync(dir, { recursive: true });
      const ri = argv.indexOf('--record'); const only = ri >= 0 ? new Set(argv[ri + 1].split(',')) : null;
      for (const rec of records.filter((x) => !only || only.has(x.journey))) { const f = path.join(dir, `${rec.journey}-${tag}.json`); writeFileSync(f, `${JSON.stringify(rec, null, 2)}\n`); log(`wrote ${path.relative(ROOT, f)}`); }
    }
    console.log(JSON.stringify(records.map((r) => ({ journey: r.journey, result: r.result, steps: r.steps.map((s) => `${s.id}=${s.status}`).join(' '), valid: checkRecord(r, defs).length === 0 })), null, 1));
  } finally {
    if (!argv.includes('--keep')) { dk(['rm', '-f', box, pg]); dk(['network', 'rm', net]); }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
