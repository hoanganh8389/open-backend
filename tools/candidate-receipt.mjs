#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 10:14 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 (owner-approved G drafts on #1260; design agreed with OB-L0 / OB-L1 2026-12-30) — candidate receipt:
//   on a NAMED CLEAN commit run build + kiem:truoc-merge + the full suite one file at a time, with a per-file limit (the whole process tree is killed) and a
//   per-test limit, so one hang (L-302) is recorded as a timeout and the run goes on. Writes candidate-suite@1: commit, results, skips with their reasons,
//   durations. candidateStatus(receipt, candidate) is the G19 status: PASS only when build, gate and every file pass on the candidate commit and every skip
//   has a reason; stale commit / no receipt / no candidate = NOT_RUN. candidateFresh() is the G24 freshness part (receipt commit = candidate).
//
//   node tools/candidate-receipt.mjs --commit <sha>                         the checkout must be clean and at <sha>; writes docs/receipts/candidate/<sha12>.json
//   node tools/candidate-receipt.mjs --status <receipt.json> --candidate <sha>   print the G19 status of a receipt (no run)
//   [--out <file>] [--file-timeout <s>=900] [--test-timeout <s>=300] [--jobs <n>=1] [--files <a,b,…>] [--skip-build] [--skip-gate]
//   --files / --skip-* are for tests and partial runs: a receipt made with them is never PASS (marked partial).
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DEFAULT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = 'candidate-suite@1';
/** The full suite: the same globs as `test:chuoi` in package.json (dir patterns: <dir>/*.test.mjs, `*` = one path segment). */
export const SUITE = ['packages/platform/test', 'packages/web-shell/test', 'packages/catalog/test', 'packages/server/test', 'packages/testing/test', 'packages/cli/test', 'examples/personal-assets/test', 'templates/*/test'];

/** Expand SUITE under root into sorted repo-relative paths. */
export function suiteFiles(root, dirs = SUITE) {
  const out = [];
  for (const d of dirs) {
    const parts = d.split('/');
    let bases = [''];
    for (const p of parts) bases = bases.flatMap((b) => p === '*' ? (existsSync(path.join(root, b)) ? readdirSync(path.join(root, b), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.posix.join(b, e.name)) : []) : [path.posix.join(b, p)]);
    for (const b of bases) if (existsSync(path.join(root, b))) for (const f of readdirSync(path.join(root, b))) if (f.endsWith('.test.mjs')) out.push(path.posix.join(b, f));
  }
  return [...new Set(out)].sort();
}

/** Parse node:test TAP: counts, skipped tests with reasons, failing test names. Pure. */
export function parseTap(tap) {
  const n = (k) => Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(tap)?.[1] ?? 0);
  const skips = []; const failures = [];
  for (const m of tap.matchAll(/^\s*(not ok|ok) \d+ - (.*?)(?: # (SKIP|TODO)\b ?(.*))?$/gm)) {
    if (m[3] === 'SKIP') skips.push({ name: m[2].trim(), reason: (m[4] ?? '').trim() });
    else if (m[1] === 'not ok' && m[3] !== 'TODO') failures.push(m[2].trim());
  }
  return { tests: n('tests'), pass: n('pass'), fail: n('fail'), cancelled: n('cancelled'), skipped: n('skipped'), todo: n('todo'), skips, failures: [...new Set(failures)], failureDetails: failureDetails(tap) };
}

// [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — the first error message of each failing test (the YAML block node:test prints under
//   "not ok"), so a G19 FAIL can be read without a rerun. Both forms: error: '<single-quoted>' and error: |- followed by indented lines. ≤ 400 chars, ≤ 20 tests.
const unquote = (s) => s.replace(/^'|'$/g, '').replace(/''/g, "'").replace(/\\n/g, '\n');
/** [{ name, error }] for each failing (non-TODO) test, in order. Pure. */
export function failureDetails(tap) {
  const lines = String(tap ?? '').split(/\r?\n/); const out = [];
  for (let i = 0; i < lines.length && out.length < 20; i++) {
    const m = /^\s*not ok \d+ - (.*?)(?: # (SKIP|TODO)\b.*)?$/.exec(lines[i]);
    if (!m || m[2]) continue;
    let error = null;
    for (let j = i + 1; j < lines.length && !/^\s*(not ok|ok) \d+ /.test(lines[j]) && !/^\s*\.\.\.\s*$/.test(lines[j]); j++) {
      const e = /^(\s*)error: (.*)$/.exec(lines[j]);
      if (!e) continue;
      if (/^[|>]-?$/.test(e[2].trim())) {
        const body = [];
        for (let k = j + 1; k < lines.length && lines[k].length - lines[k].trimStart().length > e[1].length && lines[k].trim(); k++) body.push(lines[k].trim());
        error = body.join('\n');
      } else error = unquote(e[2].trim());
      break;
    }
    out.push({ name: m[1].trim(), error: (error ?? '(no error message in the TAP output)').trim().slice(0, 400) });
  }
  return out;
}

// [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — every check line of kiem-truoc-merge with status, time and reason, plus the tail printed under a
//   blocking failure. Format (kiem-truoc-merge.mjs): "<✓|·|✗|!> <name padded> <ĐẠT|SKIP|KHÔNG ĐẠT[ (báo, không chặn)]>[ · <n> ms][ · <reason>…]" and "✗ dist  <msg>".
const MARK = { '✓': 'pass', '·': 'skip', '✗': 'fail', '!': 'warn' };
/** [{ name, status: pass|skip|fail|warn, ms?, reason?, tail? }]. Pure. */
export function parseGate(out) {
  const rows = []; let last = null;
  for (const l of String(out ?? '').split(/\r?\n/)) {
    const d = /^✗ dist {2}(.*)$/.exec(l);
    if (d) { rows.push(last = { name: 'dist', status: 'fail', reason: d[1].trim().slice(0, 300) }); continue; }
    const m = /^([✓·✗!]) (.+?)\s+(ĐẠT|SKIP|KHÔNG ĐẠT(?: \(báo, không chặn\))?)(?: · (\d+) ms)?(?: · (.*))?$/.exec(l);
    if (m) {
      const r = { name: m[2].trim(), status: MARK[m[1]] };
      if (m[4]) r.ms = Number(m[4]);
      if (m[5] && r.status !== 'pass') r.reason = m[5].trim().slice(0, 300);
      rows.push(last = r); continue;
    }
    if (last && last.status === 'fail' && /^ {4}\S/.test(l)) { (last.tail ??= []).push(l.slice(4, 244)); continue; }
    last = null;
  }
  return rows;
}

// [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — setup the full suite needs. G19 run 1 on v0.9.19 skipped 37 tests for missing setup
//   (TEST_PG_CONTAINER with pg_dump, pnpm install in templates/*, LEAN04_APP_DIRS); a receipt made that way is a FAIL naming what is missing, never a quiet skip.
//   Skips that depend on the machine (Windows signals, symlinks, STAB_MACHINE) are not setup and stay skips with reasons.
/** { ok, missing[] }. pgDump(container) ⇒ true when `docker exec <container> pg_dump --version` works. */
export function setupCheck({ root, env, pgDump }) {
  const missing = [];
  if (!env.TEST_DATABASE_URL) missing.push('TEST_DATABASE_URL not set (the database tests skip)');
  if (!env.TEST_PG_CONTAINER) missing.push('TEST_PG_CONTAINER not set (backup / restore tests skip: they need a container with pg_dump)');
  else if (!pgDump(env.TEST_PG_CONTAINER)) missing.push(`TEST_PG_CONTAINER=${env.TEST_PG_CONTAINER}: no pg_dump in that container (docker exec … pg_dump --version failed)`);
  if (!env.LEAN04_APP_DIRS) missing.push('LEAN04_APP_DIRS not set (lean04-app-sets skips)');
  const tpl = path.join(root, 'templates');
  if (existsSync(tpl)) for (const e of readdirSync(tpl, { withFileTypes: true })) {
    if (!e.isDirectory() || !existsSync(path.join(tpl, e.name, 'test')) || !existsSync(path.join(tpl, e.name, 'package.json'))) continue;
    if (!existsSync(path.join(tpl, e.name, 'node_modules', '@bizcity', 'testing'))) missing.push(`templates/${e.name}: core packages not installed (run pnpm install there)`);
  }
  return { ok: missing.length === 0, missing };
}
const dockerPgDump = (c) => spawnSync('docker', ['exec', c, 'pg_dump', '--version'], { stdio: 'ignore', timeout: 30_000 }).status === 0;

function killTree(p) {
  if (!p.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { /* gone */ } } }
}

/** Run a command with a hard limit; returns { code, out, ms, timedOut }. */
export function runLimited(cmd, args, { cwd, env, limitMs, shell = false }) {
  return new Promise((resolve) => {
    const t0 = Date.now(); let out = ''; let timedOut = false;
    const p = spawn(cmd, args, { cwd, env, shell, detached: process.platform !== 'win32', windowsHide: true });
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { timedOut = true; killTree(p); }, limitMs);
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out: out + String(e), ms: Date.now() - t0, timedOut }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code: code ?? -1, out, ms: Date.now() - t0, timedOut }); });
  });
}

/** Run one test file; returns its receipt row. */
export async function runFile(root, file, { fileTimeoutS, testTimeoutS, env }) {
  const r = await runLimited(process.execPath, ['--test', '--test-reporter=tap', `--test-timeout=${testTimeoutS * 1000}`, file], { cwd: root, env, limitMs: fileTimeoutS * 1000 });
  const t = parseTap(r.out);
  const status = r.timedOut ? 'timeout' : (r.code !== 0 || t.fail > 0 || t.cancelled > 0) ? 'fail' : t.pass > 0 ? 'pass' : t.skipped > 0 ? 'skip-only' : 'empty';
  const tail = status === 'pass' || status === 'skip-only' ? undefined : r.out.trim().split(/\r?\n/).slice(-6).map((l) => l.slice(0, 200));
  return { file, status, ms: r.ms, tests: t.tests, pass: t.pass, fail: t.fail, cancelled: t.cancelled, skipped: t.skipped, todo: t.todo, skips: t.skips, failures: t.failures, ...(t.failureDetails.length ? { failureDetails: t.failureDetails } : {}), ...(tail ? { tail } : {}) };
}

/** G19: PASS only when build, gate and every file pass on the candidate commit, the run was not partial and every skip has a reason. Pure. */
export function candidateStatus(rec, candidate) {
  if (!candidate) return { status: 'NOT_RUN', why: 'no candidate commit declared' };
  if (!rec) return { status: 'NOT_RUN', why: 'no candidate receipt' };
  if (rec.schema !== SCHEMA) return { status: 'NOT_RUN', why: `not a ${SCHEMA} receipt` };
  if (!candidateFresh(rec, candidate)) return { status: 'NOT_RUN', why: `stale: receipt for ${String(rec.commit ?? '?').slice(0, 12)}, candidate ${candidate.slice(0, 12)}` };
  if (!rec.clean) return { status: 'NOT_RUN', why: 'the checkout was not clean' };
  // [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — missing test setup is a FAIL naming it on a full run (a partial run is NOT_RUN anyway; receipts without `setup` are read as before)
  if (rec.setup?.ok === false && !rec.partial) return { status: 'FAIL', why: `test setup missing: ${(rec.setup.missing ?? []).join('; ')}` };
  if (rec.build?.ok === false) return { status: 'FAIL', why: 'build failed on the candidate' };
  if (rec.gate?.ok === false) return { status: 'FAIL', why: `kiem:truoc-merge failed: ${rec.gate.line ?? ''}`.trim() };
  const files = rec.suite?.files ?? [];
  const bad = files.filter((f) => f.status === 'fail' || f.status === 'timeout' || f.status === 'empty');
  if (bad.length) return { status: 'FAIL', why: `${bad.length} file(s) not passing: ${bad.slice(0, 3).map((f) => `${f.file} (${f.status})`).join(', ')}` };
  if (rec.partial || rec.build?.ok !== true || rec.gate?.ok !== true || !files.length) return { status: 'NOT_RUN', why: 'partial run (build, gate or full suite not run)' };
  const noReason = files.flatMap((f) => f.skips.filter((s) => !s.reason).map((s) => `${f.file}: ${s.name}`));
  if (noReason.length) return { status: 'NOT_RUN', why: `${noReason.length} skip(s) without a reason, e.g. ${noReason[0]}` };
  const skips = files.reduce((s, f) => s + f.skipped, 0);
  return { status: 'PASS', why: `build, gate and ${files.length} files pass on ${candidate.slice(0, 12)}; ${skips} skip(s) listed with reasons` };
}

/** G24 freshness part: the receipt was measured on the candidate commit. Pure. */
export function candidateFresh(rec, candidate) {
  return !!(rec && candidate && typeof rec.commit === 'string' && rec.commit.length === 40 && rec.commit === candidate);
}

const git = (root, ...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();

async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const has = (k) => argv.includes(k);
  const root = path.resolve(opt('--root', ROOT_DEFAULT));
  if (has('--status')) {
    const rec = JSON.parse(readFileSync(opt('--status'), 'utf8'));
    const s = candidateStatus(rec, opt('--candidate'));
    console.log(`candidate-receipt: G19 ${s.status} — ${s.why}`);
    return 0;
  }
  const want = opt('--commit');
  if (!want) { console.error('candidate-receipt: --commit <sha> is required'); return 2; }
  const head = git(root, 'rev-parse', 'HEAD');
  const commit = git(root, 'rev-parse', `${want}^{commit}`);
  if (head !== commit) { console.error(`candidate-receipt: checkout is at ${head.slice(0, 12)}, not ${commit.slice(0, 12)} — check out the candidate first`); return 2; }
  const dirty = git(root, 'status', '--porcelain', '--untracked-files=no');
  if (dirty) { console.error(`candidate-receipt: the checkout has tracked changes — refuse (a receipt must name a clean commit):\n${dirty.split('\n').slice(0, 10).join('\n')}`); return 2; }
  const fileTimeoutS = Number(opt('--file-timeout', 900)); const testTimeoutS = Number(opt('--test-timeout', 300)); const jobs = Math.max(1, Number(opt('--jobs', 1)));
  const files = opt('--files') ? opt('--files').split(',').filter(Boolean) : suiteFiles(root);
  const partial = !!(opt('--files') || has('--skip-build') || has('--skip-gate'));
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT; // run under node --test (our own test): the child must still print TAP, not report to a parent runner
  const t0 = Date.now();
  const rec = { schema: SCHEMA, commit, clean: true, partial, startedAt: new Date(t0).toISOString(), node: process.version, platform: `${process.platform}-${process.arch}`,
    limits: { fileTimeoutS, testTimeoutS, jobs }, testDatabase: !!env.TEST_DATABASE_URL, setup: setupCheck({ root, env, pgDump: dockerPgDump }) };
  if (!rec.setup.ok) console.log(`setup missing (G19 will be FAIL):\n  ${rec.setup.missing.join('\n  ')}`);
  // pnpm on Windows is a .cmd shim: run one command string through the shell (no args array with shell: DEP0190)
  const pnpm = (script, limitMs) => (process.platform === 'win32' ? runLimited(`pnpm run ${script}`, [], { cwd: root, env, limitMs, shell: true }) : runLimited('pnpm', ['run', script], { cwd: root, env, limitMs }));
  if (has('--skip-build')) rec.build = { ok: null, why: 'skipped' };
  else { const b = await pnpm('build', 30 * 60_000); rec.build = { ok: b.code === 0 && !b.timedOut, ms: b.ms, ...(b.code === 0 ? {} : { tail: b.out.trim().split(/\r?\n/).slice(-6) }) }; console.log(`build: ${rec.build.ok ? 'ok' : 'FAILED'} · ${b.ms} ms`); }
  if (has('--skip-gate')) rec.gate = { ok: null, why: 'skipped' };
  else {
    const g = await pnpm('kiem:truoc-merge', 30 * 60_000);
    const line = /kiem-truoc-merge \(tat-ca\): .*$/m.exec(g.out)?.[0] ?? null;
    rec.gate = { ok: g.code === 0 && !g.timedOut, ms: g.ms, line, checks: parseGate(g.out) }; // [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — every check, not only the summary line
    console.log(`kiem:truoc-merge: ${line ?? `exit ${g.code}`}`);
  }
  const rows = new Array(files.length); let next = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (next < files.length) {
      const k = next++;
      rows[k] = await runFile(root, files[k], { fileTimeoutS, testTimeoutS, env });
      const r = rows[k];
      console.log(`${r.status === 'pass' ? '✓' : r.status === 'skip-only' ? '·' : '✗'} ${r.file} ${r.status} · ${r.pass}/${r.tests}${r.skipped ? ` · skip ${r.skipped}` : ''} · ${r.ms} ms`);
    }
  }));
  const tot = (k) => rows.reduce((s, r) => s + r[k], 0);
  rec.suite = { files: rows, totals: { files: rows.length, tests: tot('tests'), pass: tot('pass'), fail: tot('fail'), skipped: tot('skipped'), timeouts: rows.filter((r) => r.status === 'timeout').length, ms: tot('ms') } };
  rec.finishedAt = new Date().toISOString();
  const st = candidateStatus(rec, commit);
  rec.selfStatus = st;
  const out = path.resolve(root, opt('--out', `docs/receipts/candidate/${commit.slice(0, 12)}.json`));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(rec, null, 2) + '\n');
  const T = rec.suite.totals;
  console.log(`candidate-receipt ${commit.slice(0, 12)}: files ${T.files} · tests ${T.tests} · pass ${T.pass} · fail ${T.fail} · skip ${T.skipped} · timeouts ${T.timeouts} — G19 ${st.status} (${st.why}) · ${path.relative(root, out)}`);
  return st.status === 'FAIL' ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
