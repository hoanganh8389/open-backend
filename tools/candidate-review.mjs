#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 10:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 FR08 G22 — candidate review writer: the board (tools/backend-maturity.mjs reviewStatus) only READS
//   docs/receipts/candidate/<sha12>.review.json; nothing wrote it. This tool measures the three areas on a NAMED CLEAN candidate checkout and writes
//   candidate-review@1. The machine measures; the reviewer (lane R or the owner) attests by passing --reviewer. Without it, or when any area or app could not
//   be measured, it writes only <sha12>.review.draft.json, which the board never reads (a draft is not a review).
//
//   trust  = trust-scoreboard --run on the candidate, then the mandatory blockers of the core scope outside T09 (0 = pass)
//   t09    = the mandatory T09 checks of the core scope (Engineering Memory & Regression: ledger check, ledger tool) all PASS
//   uar    = api-surface --check and be-mat --check both pass (the published surface and its record agree)
//   apps   = per --app name=<dir>@<ref>: migration-app-tren-ung-vien (0 pass · 1 fail · 3 inconclusive · other = not run)
//
//   node tools/candidate-review.mjs --commit <sha> [--reviewer "lane R"|owner] [--app open-ketoan=../open-ketoan-main@origin/dev …] [--skip-trust-run] [--out <file>]
//   node tools/candidate-review.mjs --status <review.json> --candidate <sha>    print the G22 status (no run)
//   Exit: 0 review written, every area and app pass · 1 review written with a fail · 2 misuse (dirty / wrong commit) · 3 draft only.
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkResult, scoreScope, sha256 } from './trust-scoreboard.mjs';
import { reviewStatus } from './backend-maturity.mjs';

const ROOT_DEFAULT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = 'candidate-review@1';
export const REVIEWERS = ['owner', 'lane R'];
export const AREA_RESULTS = ['pass', 'fail'];

/** Trust + T09 areas from the stored trust evidence. Not measured on this commit (no evidence, other commit, dirty tree) ⇒ not_run. Pure. */
export function trustAreas(rubric, evidence, current, commit) {
  const notRun = (why) => ({ trust: { result: 'not_run', why }, t09: { result: 'not_run', why } });
  if (!evidence) return notRun('no trust evidence — run trust-scoreboard --run on the candidate');
  if (evidence.commit !== commit) return notRun(`trust evidence is of ${String(evidence.commit ?? '?').slice(0, 12)}, not the candidate ${commit.slice(0, 12)}`);
  if (evidence.dirty) return notRun('trust evidence was measured on a dirty tree');
  const results = Object.fromEntries(rubric.checks.map((c) => [c.id, checkResult(c, evidence, current)]));
  const core = scoreScope(rubric, 'core', results);
  const ids = (xs) => xs.map((c) => `${c.id} ${c.status}`);
  const other = core.blockers.filter((c) => c.pillar !== 'T09'); const t09 = core.blockers.filter((c) => c.pillar === 'T09');
  return {
    trust: { result: other.length ? 'fail' : 'pass', blockers: ids(other), score: Number(core.score.toFixed(1)), coverage: Number(core.coverage.toFixed(1)) },
    t09: { result: t09.length ? 'fail' : 'pass', blockers: ids(t09) },
  };
}

// [2027-01-01 11:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — G22 run 2 on v0.9.19: trust-scoreboard --run was refused (exit 2, missing environment) and its exit was ignored, so the
//   area read whatever evidence file was on disk. A refused run, or one that wrote no evidence, is not_run with what the run said was missing.
/** Both trust areas not_run with the same reason. Pure. */
export const trustNotRun = (why) => ({ trust: { result: 'not_run', why }, t09: { result: 'not_run', why } });
/** null when the run measured (evidence written, pass or fail); otherwise the reason, with up to 4 "✗" lines of its output. Pure. */
export function trustRunVerdict({ exit, wrote, out }) {
  const lack = String(out ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('✗')).slice(0, 4).map((l) => l.slice(0, 200));
  const said = lack.length ? `: ${lack.join(' · ')}` : '';
  if (exit === 2) return `trust-scoreboard --run refused (missing environment)${said}`;
  if (!wrote) return `trust-scoreboard --run exited ${exit ?? 'without a status'} without writing evidence${said}`;
  return null;
}

/** UAR area from the two check exits (0 = pass, 1 = fail, anything else = not run). Pure. */
export function uarArea({ apiSurface, beMat }) {
  const one = (x) => (x === 0 ? 'pass' : x === 1 ? 'fail' : 'not_run');
  const r = [one(apiSurface), one(beMat)];
  const result = r.includes('not_run') ? 'not_run' : r.includes('fail') ? 'fail' : 'pass';
  return { result, apiSurface: r[0], beMat: r[1] };
}

/** migration-app-tren-ung-vien exit ⇒ app result. Pure. */
export const appResult = (exit) => ({ 0: 'pass', 1: 'fail', 3: 'inconclusive' })[exit] ?? 'not_run';

/** "name=dir@ref" ⇒ { app, dir, ref }; null when malformed. Pure. */
export function parseApp(s) {
  const m = /^([A-Za-z0-9._-]+)=(.+?)(?:@([^@]+))?$/.exec(String(s ?? ''));
  return m ? { app: m[1], dir: m[2], ref: m[3] ?? null } : null;
}

/** The review record and whether it is final (counts for G22) or a draft. Pure. */
export function buildReview({ commit, reviewer, at, areas, apps }) {
  const why = [];
  if (!REVIEWERS.includes(reviewer)) why.push('no reviewer (lane R or the owner attests with --reviewer)');
  for (const [k, a] of Object.entries(areas)) if (!AREA_RESULTS.includes(a.result)) why.push(`area ${k} not measured: ${a.why ?? a.result}`);
  for (const a of apps) if (a.result === 'not_run') why.push(`app ${a.app} not checked`);
  const rec = { schema: SCHEMA, commit, at, reviewer: REVIEWERS.includes(reviewer) ? reviewer : null, areas, appsChecked: apps };
  return { rec, final: why.length === 0, why };
}

/** Where the record goes: the receipt the board reads, or the draft it never reads. */
export const reviewPath = (root, commit, final) => path.join(root, 'docs/receipts/candidate', `${commit.slice(0, 12)}.review${final ? '' : '.draft'}.json`);

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const node = (root, args) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: process.env }).status ?? -1;

function measure(root, { skipTrustRun, apps }) {
  const read = (f) => (existsSync(path.join(root, f)) ? JSON.parse(readFileSync(path.join(root, f), 'utf8')) : null);
  // [2027-01-01 11:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — read the run's exit and whether it wrote evidence, instead of ignoring both
  let runWhy = null;
  if (!skipTrustRun) {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['tools/trust-scoreboard.mjs', '--run'], { cwd: root, encoding: 'utf8', env: process.env, maxBuffer: 256 * 1024 * 1024 });
    process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
    const ev = read('docs/trust/trust-evidence.json');
    runWhy = trustRunVerdict({ exit: r.status, wrote: !!ev && Date.parse(ev.at) >= t0 - 1000, out: r.stdout });
  }
  const current = (f) => (existsSync(path.join(root, f)) ? sha256(readFileSync(path.join(root, f))) : null);
  const tr = runWhy ? trustNotRun(runWhy) : trustAreas(read('docs/trust/trust-rubric.json'), read('docs/trust/trust-evidence.json'), current, git(root, 'rev-parse', 'HEAD'));
  const uar = uarArea({ apiSurface: node(root, ['tools/api-surface.mjs', '--check']), beMat: node(root, ['tools/be-mat.mjs', '--check']) });
  const checked = apps.map((a) => ({ app: a.app, ref: a.ref, result: appResult(node(root, ['tools/migration-app-tren-ung-vien.mjs', '--app', a.dir, ...(a.ref ? ['--ref', a.ref] : [])])) }));
  return { areas: { trust: tr.trust, uar, t09: tr.t09 }, apps: checked };
}

async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const all = (k) => argv.flatMap((x, i) => (x === k ? [argv[i + 1]] : []));
  const root = path.resolve(opt('--root', ROOT_DEFAULT));
  if (argv.includes('--status')) {
    const s = reviewStatus(JSON.parse(readFileSync(opt('--status'), 'utf8')), opt('--candidate'));
    console.log(`candidate-review: G22 ${s.status} — ${s.why}`);
    return 0;
  }
  const want = opt('--commit');
  if (!want) { console.error('candidate-review: --commit <sha> is required'); return 2; }
  const apps = all('--app').map(parseApp);
  if (apps.some((a) => !a)) { console.error('candidate-review: --app must be name=<dir>[@<ref>]'); return 2; }
  const commit = git(root, 'rev-parse', `${want}^{commit}`);
  if (git(root, 'rev-parse', 'HEAD') !== commit) { console.error(`candidate-review: the checkout is not at ${commit.slice(0, 12)} — check out the candidate first`); return 2; }
  const dirty = git(root, 'status', '--porcelain', '--untracked-files=no');
  if (dirty) { console.error(`candidate-review: the checkout has tracked changes — refuse:\n${dirty.split('\n').slice(0, 10).join('\n')}`); return 2; }
  const m = measure(root, { skipTrustRun: argv.includes('--skip-trust-run'), apps });
  const { rec, final, why } = buildReview({ commit, reviewer: opt('--reviewer'), at: new Date().toISOString().slice(0, 10), ...m });
  const out = path.resolve(opt('--out', reviewPath(root, commit, final)));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(rec, null, 2) + '\n');
  for (const [k, a] of Object.entries(rec.areas)) console.log(`  ${k}: ${a.result}${a.blockers?.length ? ` (${a.blockers.join(', ')})` : ''}`);
  for (const a of rec.appsChecked) console.log(`  app ${a.app}: ${a.result}`);
  if (!final) { console.log(`candidate-review: DRAFT ${path.relative(root, out)} — does not count for G22:\n  - ${why.join('\n  - ')}`); return 3; }
  const s = reviewStatus(rec, commit);
  console.log(`candidate-review: wrote ${path.relative(root, out)} — G22 ${s.status}: ${s.why}`);
  return s.status === 'PASS' ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
