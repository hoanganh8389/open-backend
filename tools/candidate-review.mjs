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
//   silk   = (OB-L5 5a) Silk check, the gate over the release window (--since <last published tag> + --silk-prs <gh pr list --state merged --json number,title,body,
//            author,headRefName,baseRefName,mergeCommit --limit 1000>, reaching past the window start), silk.lanes --require-close, the failure ledger
//            (no P0 row opened in the window and still mở; open P1–P3 rows of the window are listed)
//   node tools/candidate-review.mjs --commit <sha> --since <tag> --silk-prs <file> [--reviewer "lane R"|owner] [--app open-ketoan=../open-ketoan-main@origin/dev …] [--skip-trust-run] [--out <file>]
//   node tools/candidate-review.mjs --status <review.json> --candidate <sha>    print the G22 status (no run)
//   Exit: 0 review written, every area and app pass · 1 review written with a fail · 2 misuse (dirty / wrong commit) · 3 draft only.
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkResult, scoreScope, sha256 } from './trust-scoreboard.mjs';
import { reviewStatus } from './backend-maturity.mjs';
import { parse as parseLedger, statusOf } from './kiem-loi-da-gap.mjs';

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

// [2027-01-02 03:34 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-417 step 4 — be-mat --check reads app imports only from OPENSILK_CAKE_DIR / OPENSILK_KETOAN_DIR; without them it checks nothing
//   the apps use (the 9 undeclared names of L-417 went unseen). Missing ⇒ the uar area is not_run, naming what is missing.
export const BE_MAT_APP_ENV = ['OPENSILK_CAKE_DIR', 'OPENSILK_KETOAN_DIR'];
/** The app checkouts be-mat needs that are unset or not a folder. Pure (isDir injected). */
export const missingAppDirs = (env, isDir) => BE_MAT_APP_ENV.flatMap((k) => (!env[k] ? [`${k} not set`] : !isDir(env[k]) ? [`${k}=${env[k]} is not a folder`] : []));

/** UAR area from the two check exits (0 = pass, 1 = fail, anything else = not run); app checkouts missing (missingApps) ⇒ be-mat not_run. Pure. */
export function uarArea({ apiSurface, beMat, missingApps = [] }) {
  const one = (x) => (x === 0 ? 'pass' : x === 1 ? 'fail' : 'not_run');
  const r = [one(apiSurface), missingApps.length ? 'not_run' : one(beMat)];
  const result = r.includes('not_run') ? 'not_run' : r.includes('fail') ? 'fail' : 'pass';
  return { result, apiSurface: r[0], beMat: r[1], ...(missingApps.length ? { why: `be-mat needs the app checkouts: ${missingApps.join('; ')}` } : {}) };
}

/** migration-app-tren-ung-vien exit ⇒ app result. Pure. */
export const appResult = (exit) => ({ 0: 'pass', 1: 'fail', 3: 'inconclusive' })[exit] ?? 'not_run';

/** "name=dir@ref" ⇒ { app, dir, ref }; null when malformed. Pure. */
export function parseApp(s) {
  const m = /^([A-Za-z0-9._-]+)=(.+?)(?:@([^@]+))?$/.exec(String(s ?? ''));
  return m ? { app: m[1], dir: m[2], ref: m[3] ?? null } : null;
}

// [2027-01-01 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5a — silk area: Silk check, the gate over the release window (merged PRs since the last
//   published tag), the lane tree of the window and the failure ledger. UNKNOWN / INVALID never pass (owner rule: unknown ≠ PASS); a part not measured ⇒ not_run.
const WINDOW_BAD = new Set(['MISSING', 'INVALID', 'UNKNOWN']);
/**
 * check: exit of `tool run silk.check` (0 clean · 1 INVALID · other = not run). window: silk gate shadow JSON over the window's PRs, or null.
 * lanes: `tool run silk.lanes --require-close` JSON, or null. ledger: { exit of kiem-loi-da-gap --check, opened: ids opened in the window }, or null. Pure.
 */
export function silkArea({ check, window, windowWhy, lanes, ledger }) {
  const missing = [];
  if (check !== 0 && check !== 1) missing.push('silk.check did not run');
  if (!window || !Array.isArray(window.rows)) missing.push(windowWhy ?? 'no gate over the release window (give --silk-prs and --since)');
  if (!lanes || typeof lanes.status !== 'string') missing.push('silk.lanes did not run');
  if (!ledger || (ledger.exit !== 0 && ledger.exit !== 1) || !Array.isArray(ledger.opened)) missing.push('kiem-loi-da-gap --check did not run');
  if (missing.length) return { result: 'not_run', why: missing.join('; ') };
  const problems = [];
  if (check === 1) problems.push('silk.check INVALID');
  for (const r of window.rows) if (r.business && WINDOW_BAD.has(r.status)) problems.push(`#${r.number} ${r.status}${r.codes?.length ? ` (${r.codes.join(', ')})` : ''}`);
  if (!['PASS', 'NO_TASKS'].includes(lanes.status)) {
    const ps = (lanes.problems ?? []).map((p) => `${p.code ?? '?'}${p.message ? `: ${p.message}` : ''}`);
    problems.push(`silk.lanes ${lanes.status}${ps.length ? ` — ${ps.slice(0, 5).join('; ')}` : ''}`);
  }
  if (ledger.exit === 1) problems.push('kiem-loi-da-gap --check KHÔNG ĐẠT');
  // [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5a review (OB-L4 #1417) — OB-L0 rule (written in the release rule of PHASE-009 · 56, step 5c): only an OPEN P0 row opened in the window blocks; open P1–P3 rows of the window are listed
  // [2027-01-02 07:23 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5c — the rule text: docs/phases/PHASE-009-UNIVERSAL-INHERITANCE-UPGRADE/56-SILK-COMPLETION-GATE.md §8
  // [2027-01-02 07:46 PM Johnny Chu - Chu Hoàng Anh] OB-L5 (OB-L0 duyệt) — P is the ledger's prevention level (mức phòng), not severity; an open row is always P0 (kiem-loi-da-gap), so every new open row blocks. A row opened as đường vòng is listed, never blocking
  const listed = [];
  for (const r of ledger.opened) {
    if (r.st === 'đường vòng') listed.push(`${r.id} P${r.p ?? '?'} opened in the window, đường vòng`);
    else if (r.p === 0) problems.push(`${r.id} P0 opened in the window and still mở`);
    else listed.push(`${r.id} P${r.p ?? '?'} opened in the window, still mở`);
  }
  const business = window.rows.filter((r) => r.business).length;
  return { result: problems.length ? 'fail' : 'pass', problems, listed, prs: window.rows.length, business, lanes: lanes.status };
}

/** PRs (gh pr list --json …,mergeCommit) whose merge commit is in the window. Pure. */
export const windowPrs = (prs, shas) => prs.filter((p) => p?.mergeCommit?.oid && shas.has(p.mergeCommit.oid));
/** The window's PRs, only when the list reaches past its start (≥ 1 PR merged at or before --since); else { prs: null, why }. Pure. */
export function windowFrom(prs, inWindow, beforeWindow) {
  const list = Array.isArray(prs) ? prs : [];
  if (!list.some((p) => p?.mergeCommit?.oid && beforeWindow.has(p.mergeCommit.oid))) return { prs: null, why: `the PR list (${list.length}) does not reach past the window start — list with gh pr list --state merged --limit 1000` };
  return { prs: windowPrs(list, inWindow), why: null };
}

/** Ledger rows open (mở) or on a workaround (đường vòng) at the candidate that were in neither state at the previous tag (prev = null: file absent then). Pure. */
export function openedInWindow(prevMd, curMd) {
  // [2027-01-02 07:46 PM Johnny Chu - Chu Hoàng Anh] OB-L5 (OB-L0 duyệt) — đường vòng rows count too (listed by silkArea); st tells the two apart
  const open = (md) => (md ? parseLedger(md).filter((r) => ['mở', 'đường vòng'].includes(statusOf(r.trangThai))) : []);
  const before = new Set(open(prevMd).map((r) => r.id));
  // [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5a review (OB-L4 #1417) — each row carries its mức phòng (prevention level; P0 = not yet prevented) and its status
  return open(curMd).filter((r) => !before.has(r.id)).map((r) => ({ id: r.id, p: /·\s*P(\d)/.test(r.loai ?? '') ? Number(/·\s*P(\d)/.exec(r.loai)[1]) : null, st: statusOf(r.trangThai) }));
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

// [2027-01-01 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE 5a — read `bizcity tool run <op>`: the header line names the op and its status; JSON ops print the
//   report right after it. A missing header (tool not found / not at the pin) ⇒ null, never a pass.
/** Status word of the header "── <op> @ <pin> (…) — <STATUS>; …", or null. Pure. */
export function toolStatus(out, op) {
  const h = String(out ?? '').split(/\r?\n/).find((l) => l.startsWith(`── ${op} @`));
  return h ? (/ — ([A-Z_]+);/.exec(h)?.[1] ?? null) : null;
}
/** The JSON report printed after the header, or null. Pure. */
export function toolJson(out, op) {
  const s = String(out ?? ''); const h = s.indexOf(`── ${op} @`); if (h < 0) return null;
  // [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5a review (OB-L4 #1417) — a later line holding a brace must not hide the report: try each closing brace from the end
  const a = s.indexOf('{', h); if (a < 0) return null;
  for (let b = s.lastIndexOf('}'); b > a; b = s.lastIndexOf('}', b - 1)) { try { return JSON.parse(s.slice(a, b + 1)); } catch { /* next brace */ } }
  return null;
}
/** silk.check header ⇒ the exit silkArea expects (0 clean · 1 INVALID · null not run). Pure. */
export const silkCheckExit = (status) => (status === 'OK' ? 0 : status === 'INVALID' ? 1 : null);

const CLI = 'packages/cli/bin/bizcity.mjs';
// stdout carries the header and the report; stderr is kept apart (a warning there never breaks the report)
const toolRun = (root, args) => { const r = spawnSync(process.execPath, [CLI, 'tool', 'run', ...args], { cwd: root, encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 }); return r.stdout ?? ''; };

/** The silk area on the candidate checkout: since = last published tag (prerelease included), prsFile = gh pr list --state merged --json …,mergeCommit. */
function measureSilk(root, { since, prsFile }) {
  if (!since) return { result: 'not_run', why: 'no --since <last published tag>: the release window is unknown' };
  let shas;
  try { shas = new Set(git(root, 'rev-list', `${since}..HEAD`).split('\n').filter(Boolean)); } catch { return { result: 'not_run', why: `tag ${since} not found` }; }
  const check = silkCheckExit(toolStatus(toolRun(root, ['silk.check']), 'silk.check'));
  // [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L5 5a review (OB-L4 #1417) — the list must reach past the window start (gh pr list stops at --limit), the missing file is named, the temp folder is removed
  let window = null; let windowWhy = null;
  if (!prsFile) windowWhy = 'no --silk-prs <gh pr list --state merged --limit 1000 --json …,mergeCommit>';
  else if (!existsSync(prsFile)) windowWhy = `--silk-prs ${prsFile} not found`;
  else {
    let before; try { before = new Set(git(root, 'rev-list', since).split('\n').filter(Boolean)); } catch { before = new Set(); }
    const w = windowFrom(JSON.parse(readFileSync(prsFile, 'utf8')), shas, before);
    if (!w.prs) windowWhy = w.why;
    else {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'cr-silk-'));
      try {
        writeFileSync(path.join(dir, 'prs.json'), JSON.stringify(w.prs));
        const shadow = toolJson(toolRun(root, ['silk.shadow', path.join(dir, 'prs.json')]), 'silk.shadow');
        window = shadow && Array.isArray(shadow.rows) && shadow.prs === w.prs.length ? shadow : null; // every PR of the window was read, or the window is not measured
        if (!window) windowWhy = 'silk.shadow did not read every PR of the window';
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  }
  const lanes = toolJson(toolRun(root, ['silk.lanes', '--base', since, '--require-close']), 'silk.lanes');
  const exit = spawnSync(process.execPath, ['tools/kiem-loi-da-gap.mjs', '--check'], { cwd: root, encoding: 'utf8' }).status;
  let prev = null; try { prev = git(root, 'show', `${since}:docs/LOI-DA-GAP.md`); } catch { prev = null; }
  const cur = existsSync(path.join(root, 'docs/LOI-DA-GAP.md')) ? readFileSync(path.join(root, 'docs/LOI-DA-GAP.md'), 'utf8') : null;
  const ledger = cur === null ? null : { exit, opened: openedInWindow(prev, cur) };
  return { ...silkArea({ check, window, windowWhy, lanes, ledger }), since };
}

function measure(root, { skipTrustRun, apps, since, prsFile }) {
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
  // [2027-01-02 03:34 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-417 step 4 — be-mat runs only with both app checkouts
  const missingApps = missingAppDirs(process.env, (d) => existsSync(d) && statSync(d).isDirectory());
  const uar = uarArea({ apiSurface: node(root, ['tools/api-surface.mjs', '--check']), beMat: missingApps.length ? null : node(root, ['tools/be-mat.mjs', '--check']), missingApps });
  const checked = apps.map((a) => ({ app: a.app, ref: a.ref, result: appResult(node(root, ['tools/migration-app-tren-ung-vien.mjs', '--app', a.dir, ...(a.ref ? ['--ref', a.ref] : [])])) }));
  return { areas: { trust: tr.trust, uar, t09: tr.t09, silk: measureSilk(root, { since, prsFile }) }, apps: checked };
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
  const m = measure(root, { skipTrustRun: argv.includes('--skip-trust-run'), apps, since: opt('--since'), prsFile: opt('--silk-prs') && path.resolve(opt('--silk-prs')) });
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
