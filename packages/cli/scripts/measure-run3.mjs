#!/usr/bin/env node
// [2026-12-29 11:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2-LF05 — LF-05: time the three-command "Run Open Backend" quick start
//   (init → npm install && npm run setup → npm start until READY + GET health/ready), from release tarballs packed from this tree,
//   in a temporary folder outside the repository, a new empty database each run, cold and warm npm cache. Same rules as measure-quickstart.mjs
//   (OB09-R2): only the CLI URL is replaced by the packed tarball (+ --core-from); a failed run keeps its step and error; no secret is printed.
//   `npm start` is run as the command of the app's `start` script (what npm runs), so the server can be stopped cleanly; that is the one other substitution.
//
//   node packages/cli/scripts/measure-run3.mjs --admin-url <postgres url allowed to CREATE DATABASE> [--runs 5] [--modes cold,warm] [--rel <packed folder>] --observed "<what you saw before the runs>" [--observed …]
//   [2027-01-01 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-422 — --observed is required (at least once, not blank)
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freshDb, machine, portFree } from './measure-quickstart.mjs';
import { watchOtherLoad } from './measure-footprint.mjs';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';

// [2027-01-01 06:33 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — the receipt names where its packages came from: packed by this run from this tree, or a --rel folder
//   (2027-01-01: run3 on the v0.9.19 release assets said "the tarball just packed"). --rel does not know the folder's origin, so the receipt lists each tgz's sha256.
/** The substitution sentence of the receipt; `packedByRun` = no --rel (this run packed the tree with tools/dong-goi.mjs). */
export function substitutionText(packedByRun) {
  const from = packedByRun ? 'the tarball this run packed from this tree (tools/dong-goi.mjs)' : 'the tarball of the same name in the --rel folder (not packed by this run; its sha256 is in `packages`)';
  return `the CLI release URL is replaced by ${from}, with \`--core-from <that folder>\` added to \`bizcity init\`; \`npm start\` runs as the command of the app's \`start\` script (what npm runs) so the server can be stopped cleanly; READY is followed by \`GET /api/v1/system/health/ready\`.`;
}
/** sha256 of every .tgz in the packages folder, by file name. */
export async function relPackages(dir) {
  const out = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.tgz')).sort()) out[f] = createHash('sha256').update(readFileSync(path.join(dir, f))).digest('hex');
  return out;
}

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const WIN = process.platform === 'win32';
export const STEPS = ['init', 'install', 'setup', 'start-ready'];
export const SCHEMA = 'lf05-run3@1';

/** The three commands of the README "Run Open Backend" block (rendered by opensilk-growth from brand/messaging.json). */
export const RUN_COMMANDS = (ver) => [
  `npx --yes --package https://github.com/hoanganh8389/open-backend/releases/download/v${ver}/bizcity-cli-${ver}.tgz bizcity init my-app && cd my-app`,
  'npm install && npm run setup',
  'npm start',
];

/** The run blocks of a README: ```bash blocks whose first command is `… bizcity init my-app …`. Comments and blank lines dropped. */
export function runBlocks(text) {
  const out = [];
  for (const m of text.matchAll(/```bash\n([\s\S]*?)```/g)) {
    const lines = m[1].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (lines[0] && /bizcity init my-app\b/.test(lines[0])) out.push(lines);
  }
  return out;
}

/** The commands split on ` && ` into measured steps. An unknown command throws (the README would have a step this measurement does not run). */
export function splitRun(lines) {
  return lines.flatMap((l) => l.split(' && ')).map((c) => {
    if (/^npx .* bizcity init \S+$/.test(c)) return { step: 'init', argv: c.split(' ') };
    if (/^cd \S+$/.test(c)) return { step: 'cd', dir: c.slice(3) };
    if (c === 'npm install') return { step: 'install', argv: ['npm', 'install'] };
    if (c === 'npm run setup') return { step: 'setup', argv: ['npm', 'run', 'setup'] };
    if (c === 'npm start') return { step: 'start-ready' };
    throw new Error(`run block command the measurement does not know: ${c}`);
  });
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const r1 = (ms) => Math.round(ms / 100) / 10;
const scrub = (s, secrets) => { let t = String(s ?? ''); for (const x of secrets) if (x) t = t.split(x).join('<redacted>'); return t.replace(/postgres(ql)?:\/\/[^\s"']+/g, 'postgres://<redacted>').split(os.homedir()).join('~').slice(-1500); };

export function summary(runs) {
  const ok = runs.filter((r) => r.ok);
  const by = (k) => ok.map((r) => (k === 'total' ? r.total : r.steps[k]));
  const keys = [...STEPS, 'total'];
  return { runs: runs.length, passed: ok.length, failed: runs.length - ok.length, median: Object.fromEntries(keys.map((k) => [k, ok.length ? Math.round(median(by(k)) * 10) / 10 : null])), max: Object.fromEntries(keys.map((k) => [k, ok.length ? Math.max(...by(k)) : null])) };
}

/** Errors of a record (empty = fine): shape, the current block, clean tree, machine, passing runs, summary = its runs. */
export function checkRunRecord(rep, commands) {
  const out = [];
  if (rep?.schema !== SCHEMA) return [`schema ${rep?.schema}: need ${SCHEMA}`];
  if (JSON.stringify(rep.commands) !== JSON.stringify(commands)) out.push('the record measured another block than RUN_COMMANDS of this version: rerun');
  if (rep.source?.dirty !== false) out.push('measured from a dirty working tree');
  for (const k of ['os', 'cpu', 'node', 'npm', 'postgres']) if (!rep.machine?.[k]) out.push(`machine.${k} missing`);
  if (!rep.modes || !Object.keys(rep.modes).length) out.push('no measured mode');
  for (const [mode, m] of Object.entries(rep.modes ?? {})) {
    if (!m.runs.some((r) => r.ok)) out.push(`${mode}: no passing run`);
    for (const [i, r] of m.runs.entries()) {
      if (r.ok) { for (const k of STEPS) if (typeof r.steps?.[k] !== 'number') out.push(`${mode} run ${i + 1}: step ${k} not measured`); }
      else if (!r.failedStep || !r.error) out.push(`${mode} run ${i + 1}: failed run without step and error`);
    }
    if (JSON.stringify(m.summary) !== JSON.stringify(summary(m.runs))) out.push(`${mode}: summary does not match its runs`);
  }
  return out;
}
checkRunRecord.summary = summary;

/** One run of the block. Never throws: { ok, steps, total } or { ok: false, failedStep, error, output }. */
export async function oneRun({ commands, rel, dbUrl, cache, work, port = 4100 }) {
  const env = { ...process.env, npm_config_cache: cache, npm_config_update_notifier: 'false', OTEL_SDK_DISABLED: 'true' };
  for (const k of ['DATABASE_URL', 'JWT_SECRET', 'BIZCITY_SECRETS_KEY', 'DB_SET_ROLE', 'APP_RUNTIME_ROLE', 'PORT', 'NODE_ENV', 'TENANT_CODE', 'TEST_DATABASE_URL', 'OB09_ADMIN_URL', 'npm_config_prefix', 'INIT_CWD']) delete env[k];
  env.DATABASE_URL = dbUrl; // the prerequisite the README states: DATABASE_URL set to an empty database before init
  const steps = Object.fromEntries(STEPS.map((s) => [s, 0]));
  let cwd = work, server = null, secrets = [], step = 'prepare';
  const timed = async (s, fn) => { step = s; const t = performance.now(); try { return await fn(); } finally { steps[s] += performance.now() - t; } };
  try {
    for (const c of splitRun(commands)) {
      if (c.step === 'cd') { cwd = path.join(cwd, c.dir); continue; }
      if (c.step === 'start-ready') {
        const script = JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8')).scripts.start.split(' ');
        if (script[0] !== 'node') throw new Error(`start script is not a node command: ${script.join(' ')}`);
        await timed('start-ready', () => new Promise((ok, no) => {
          server = spawn(process.execPath, script.slice(1), { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
          let log = '';
          const t = setTimeout(() => no(Object.assign(new Error('no READY line in 120 s'), { out: log })), 120_000);
          const on = (d) => { log += d; if (/READY /.test(log)) { clearTimeout(t); server.removeAllListeners('exit'); ok(); } };
          server.stdout.on('data', on); server.stderr.on('data', on);
          server.on('exit', (code) => { clearTimeout(t); no(Object.assign(new Error(`server exited ${code}`), { out: log })); });
        }).then(async () => { const r = await fetch(`http://127.0.0.1:${port}/api/v1/system/health/ready`); if (!r.ok) throw Object.assign(new Error(`health/ready → HTTP ${r.status}`), { out: await r.text() }); }));
        continue;
      }
      let argv = c.argv.map((a) => a.replace(/^https:\/\/github\.com\/hoanganh8389\/open-backend\/releases\/download\/v[^/]+\/(bizcity-[a-z-]+-)[^/]+?\.tgz$/, (_m, f) => path.join(rel, `${f}${VER}.tgz`)));
      if (c.step === 'init') argv = [...argv, '--core-from', rel];
      const [exe, ...rest] = argv;
      const res = await timed(c.step, () => run(WIN ? `${exe}.cmd` : exe, rest, { cwd, env, encoding: 'utf8', shell: WIN, maxBuffer: 1 << 26, timeout: 900_000 }).catch((e) => { e.failed = true; return e; }));
      if (res.failed) throw Object.assign(new Error(`${c.argv.join(' ')} exited ${res.code}`), { out: `${res.stdout ?? ''}${res.stderr ?? ''}` });
      if (c.step === 'init') {
        const dotenv = readFileSync(path.join(cwd, argv[argv.indexOf('init') + 1], '.env'), 'utf8');
        secrets = ['JWT_SECRET', 'BIZCITY_SECRETS_KEY'].map((k) => dotenv.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]).filter(Boolean);
        if (secrets.some((s) => `${res.stdout}${res.stderr}`.includes(s))) throw new Error('init printed a secret');
      }
    }
    return { ok: true, steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, r1(v)])), total: r1(Object.values(steps).reduce((a, b) => a + b, 0)) };
  } catch (e) {
    return { ok: false, failedStep: step, error: scrub(e.message, secrets), output: scrub(e.out, secrets), steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, r1(v)])) };
  } finally {
    if (server) { server.kill(); await new Promise((ok) => { server.once('exit', ok); setTimeout(ok, 5000); }); }
  }
}

function markdown(rep) {
  const L = ['# LF-05 — "Run Open Backend" in three commands, measured', '', `<!-- generated by packages/cli/scripts/measure-run3.mjs on ${rep.generatedAt}; do not edit by hand, rerun the script -->`, ''];
  L.push('```bash', ...rep.commands, '```', '');
  L.push(`Run in a temporary folder outside the repository, a new empty PostgreSQL database each run (\`DATABASE_URL\` set before init, as the README states). Core and CLI packed with \`tools/dong-goi.mjs\` (version ${rep.version}, source \`${rep.source.commit.slice(0, 12)}\`). Seconds, wall clock.`, '');
  L.push(`Substitutions: ${rep.substitution}`, '');
  L.push('Observed before the runs:', '', ...(rep.observedBefore ?? []).map((x) => `- ${x}`), '', `Other databases active on the PostgreSQL server during the runs (pg_stat_activity every 10 s): ${rep.otherLoad.busySamples} of ${rep.otherLoad.samples} samples${rep.otherLoad.databases.length ? ` (${rep.otherLoad.databases.join(', ')})` : ''}.`, '');
  L.push(`Machine: ${rep.machine.os} · ${rep.machine.cpu} (${rep.machine.cores} threads) · ${rep.machine.memGb} GB · Node ${rep.machine.node} · npm ${rep.machine.npm} · PostgreSQL ${rep.machine.postgres}.`, '');
  for (const [mode, m] of Object.entries(rep.modes)) {
    L.push(`## ${mode} npm cache — ${m.summary.passed}/${m.summary.runs} runs passed`, '', m.note, '');
    L.push(`| Step | ${m.runs.map((_, i) => `run ${i + 1}`).join(' | ')} | median | max |`, `|---|${m.runs.map(() => '---:').join('|')}|---:|---:|`);
    for (const k of [...STEPS, 'total']) L.push(`| ${k} | ${m.runs.map((r) => (r.ok ? (k === 'total' ? r.total : r.steps[k]) : k === r.failedStep ? 'FAILED' : '—')).join(' | ')} | ${m.summary.median[k] ?? '—'} | ${m.summary.max[k] ?? '—'} |`);
    for (const [i, r] of m.runs.entries()) if (!r.ok) L.push('', `Run ${i + 1} failed at \`${r.failedStep}\`: ${r.error}`);
    L.push('');
  }
  return `${L.join('\n')}\n`;
}

async function main() {
  const o = { runs: 5, modes: ['cold', 'warm'], out: path.join(REPO, 'docs', 'receipts', 'LF-05-run3'), adminUrl: process.env.TEST_DATABASE_URL, rel: null, observed: [] };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i], v = process.argv[++i];
    if (a === '--runs') o.runs = Number(v); else if (a === '--modes') o.modes = v.split(','); else if (a === '--admin-url') o.adminUrl = v; else if (a === '--rel') o.rel = path.resolve(v); else if (a === '--out') o.out = path.resolve(v); else if (a === '--observed') o.observed.push(v); else throw new Error(`unknown flag ${a}`);
  }
  if (!o.adminUrl) throw new Error('need --admin-url (or TEST_DATABASE_URL)');
  // [2027-01-01 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-422 — the record must state what was seen before the runs (lf05-run.test.mjs refuses an empty observedBefore); refuse here, before any pack or database
  o.observed = o.observed.map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!o.observed.length) throw new Error('need --observed "<what you saw before the runs>" (at least once: other sessions / processes, lanes paused or not); the LF-05 record must carry it');
  const commands = RUN_COMMANDS(VER);
  const home = mkdtempSync(path.join(os.tmpdir(), 'lf05-'));
  let rel = o.rel;
  if (!rel) { rel = path.join(home, 'rel'); await run(process.execPath, ['tools/dong-goi.mjs', VER, rel, '--goc', `file:${rel.split(path.sep).join('/')}/`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 900_000 }); }
  const git = async (...a) => (await run('git', a, { cwd: REPO, encoding: 'utf8' })).stdout.trim();
  const rep = { schema: SCHEMA, generatedAt: new Date().toISOString(), version: VER, source: { commit: await git('rev-parse', 'HEAD'), dirty: (await git('status', '--porcelain', '--untracked-files=no')) !== '' }, commands, substitution: substitutionText(!o.rel), packages: await relPackages(rel), machine: await machine(o.adminUrl), modes: {} };
  // what the operator saw before the runs (process list, other lanes paused) and a pg_stat_activity sample every 10 s during them
  rep.observedBefore = o.observed;
  const stopWatch = watchOtherLoad(o.adminUrl, /^lf05_/);
  const warm = path.join(home, 'cache-warm');
  for (const mode of o.modes) {
    const runs = [];
    if (mode === 'warm') { const w = path.join(home, 'warm-prime'); mkdirSync(w); const p = await oneRun({ commands, rel, dbUrl: await freshDb(o.adminUrl, 'lf05_prime'), cache: warm, work: w }); rep.warmPrime = p.ok ? { ok: true, total: p.total } : { ok: false, failedStep: p.failedStep, error: p.error }; }
    for (let i = 0; i < o.runs; i++) {
      if (!(await portFree(4100))) { runs.push({ ok: false, failedStep: 'prepare', error: 'port 4100 is busy', steps: {} }); continue; }
      const w = path.join(home, `${mode}-${i + 1}`); mkdirSync(w);
      const r = await oneRun({ commands, rel, dbUrl: await freshDb(o.adminUrl, `lf05_${mode}_${i + 1}`), cache: mode === 'cold' ? path.join(home, `cache-cold-${i + 1}`) : warm, work: w });
      console.error(`${mode} ${i + 1}/${o.runs}: ${r.ok ? `${r.total} s` : `FAILED at ${r.failedStep}: ${r.error}`}`);
      runs.push(r);
    }
    rep.modes[mode] = { note: mode === 'cold' ? 'A new empty npm cache folder each run: every registry package is downloaded.' : 'One npm cache folder shared by the runs, filled by one uncounted priming run first.', runs, summary: summary(runs) };
  }
  rep.otherLoad = stopWatch();
  writeFileSync(`${o.out}.json`, `${JSON.stringify(rep, null, 2)}\n`);
  writeFileSync(`${o.out}.md`, markdown(rep));
  rmSync(home, { recursive: true, force: true });
  for (const [m, x] of Object.entries(rep.modes)) console.log(`${m}: ${x.summary.passed}/${x.summary.runs} passed · median total ${x.summary.median.total ?? '—'} s · max ${x.summary.max.total ?? '—'} s`);
  if (Object.values(rep.modes).some((x) => x.summary.failed)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
