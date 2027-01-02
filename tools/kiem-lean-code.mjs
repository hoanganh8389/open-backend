#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer platform
// [2026-12-10 10:56 PM Johnny Chu - Chu Hoàng Anh] LCQ-05 — pilot Lean Code ở open-silk (bizcity-platform PHASE-005; chủ duyệt 2026-12-10 "pilot + đưa vào rubric"): bọc mỏng cho phép kiểm T09.code-quality
//   của docs/trust/trust-rubric.json. Bộ so nợ ở bizcity-platform (bizcity_code_quality@1); analyzer ghim ở tools/lean-code (chỉ dev, ngoài workspace — ADR-0002).
//   BIZCITY_PLATFORM_DIR=<bản sao bizcity-platform> node tools/kiem-lean-code.mjs [--changed <base>]
//   Thoát: mã của code-quality-check (0 ĐẠT · 1 KHÔNG ĐẠT / BỊ CHẶN / CHƯA ĐO) · 2 thiếu BIZCITY_PLATFORM_DIR hoặc công cụ — không bao giờ coi là đạt.
// [2026-12-31 06:20 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-VS-BASE (owner: block a PR that CREATES more findings; old debt in touched files is paid gradually) —
//   `--changed <base>`: a finding the ledger does not cover is compared with the SAME file at the merge-base. It blocks only when it is new there or worse than there;
//   the same as at the base ⇒ reported "như ở gốc", never blocked; a base finding gone ⇒ reported paid. The ledger (tools/lean-code/no.json) is unchanged.
//   The base copy of the touched files is scanned in a throwaway sparse worktree. Base not found ⇒ exit 2 (never ĐẠT).
//   `--repo <dir>` (tests) checks another checkout instead of this one.
// [2027-01-01 10:57 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT SW-3 — `--changed` also blocks a NEW clone or import cycle (jscpd / depcruise run on the whole repo, only findings touching a changed file are kept);
//   the base side is a full checkout so the same clone or cycle already there stays "như ở gốc". Needs bizcity-platform with `--cross-file` (LCQ 0.7).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POLICY_FILE = 'bizcity.code-quality.json';
const arg = (argv, k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const readJson = (p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined);
const git = (cwd, args, env = {}) => { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...env } }); return r.status === 0 ? r.stdout.trim() : null; };
const where = (f) => {
  if (f.rule.startsWith('jscpd:') || f.rule.startsWith('depcruise:')) return `${f.rule} ${f.anchor.split(' #')[0]}`; // both files of a clone / both ends of a cycle edge
  return `${f.rule} ${f.path}${f.line ? `:${f.line}` : ''}`;
};

/**
 * Splits the ledger gate's new / worsened findings by what the same files had at the merge-base: `chan` (new there, or worse than there) blocks,
 * `cu` (same or better than there) does not. `tra` = base findings the PR removed. `matchDebt` is the tool's own matcher (fingerprint, then anchor, then path).
 */
export function soVoiGoc({ delta, head, base, matchDebt }) {
  const { matched, gone } = matchDebt(head, base);
  const goc = new Map(matched.map(([f, d]) => [f.fp, d]));
  const chan = []; const cu = [];
  for (const f of [...delta.new, ...delta.worsened]) {
    const d = goc.get(f.fp);
    if (d && (f.measure ?? 0) <= (d.measure ?? 0)) cu.push(f); else chan.push({ ...f, goc: d ? d.measure : null });
  }
  return { chan, cu, tra: gone };
}

/** Two plumbing commits on top of the base (no hook, no ref): C = base without `files`, D = base again. `scan --changed C` on a checkout of D sees exactly those files. */
function baseCommits(repo, baseSha, files) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'lean-goc-idx-'));
  const ienv = { GIT_INDEX_FILE: path.join(tmp, 'index') };
  const who = { GIT_AUTHOR_NAME: 'kiem-lean-code', GIT_AUTHOR_EMAIL: 'kiem-lean-code@localhost', GIT_COMMITTER_NAME: 'kiem-lean-code', GIT_COMMITTER_EMAIL: 'kiem-lean-code@localhost' };
  try {
    if (git(repo, ['read-tree', baseSha], ienv) === null || git(repo, ['update-index', '--force-remove', '--', ...files], ienv) === null) throw new Error('không dựng được chỉ mục gốc (git)');
    const tree = git(repo, ['write-tree'], ienv);
    const c = tree && git(repo, ['commit-tree', tree, '-p', baseSha, '-m', 'kiem-lean-code: base without the touched files'], who);
    const d = c && git(repo, ['commit-tree', `${baseSha}^{tree}`, '-p', c, '-m', 'kiem-lean-code: base'], who);
    if (!d) throw new Error('không dựng được bản gốc (git commit-tree)');
    return { c, d };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** The touched files as they are at `baseSha`, scanned with the base's own policy in a throwaway worktree of the base (full: clones and cycles need the other files). Files absent at the base have no findings there. */
async function quetGoc(cq, repo, baseSha, files, crossFile) {
  const atBase = files.filter((f) => git(repo, ['cat-file', '-e', `${baseSha}:${f}`]) !== null);
  if (!atBase.length) return [];
  const { c, d } = baseCommits(repo, baseSha, atBase);
  const toolsDir = readJson(path.join(repo, POLICY_FILE)).tools_dir;
  const wt = mkdtempSync(path.join(tmpdir(), 'lean-goc-'));
  let link = null;
  try {
    if (git(repo, ['worktree', 'add', '-q', '--detach', wt, d]) === null) throw new Error('không tạo được worktree gốc (git)');
    const policy = readJson(path.join(wt, POLICY_FILE));
    if (!policy) return [];
    link = path.join(wt, policy.tools_dir, 'node_modules');
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.join(repo, toolsDir, 'node_modules'), link, 'junction');
    const report = await cq.scan(wt, policy, { changed: c, crossFile });
    const bad = report.analyzers.filter((a) => a.status !== 'ok' && a.status !== 'skipped');
    if (bad.length) throw new Error(`quét bản gốc chưa đủ: ${bad.map((a) => `${a.name} ${a.status}`).join(', ')}`);
    return report.findings;
  } finally {
    if (link && existsSync(link)) unlinkSync(link); // the junction first: never delete through it
    git(repo, ['worktree', 'remove', '--force', wt]);
    rmSync(wt, { recursive: true, force: true });
    git(repo, ['worktree', 'prune']);
  }
}

// [2027-01-01 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-411 — the status of one --changed run. NOT_IN_SCOPE / NO_CHANGES: nothing was scanned, so it is
//   never printed as ĐẠT; the exit code stays 0 (scope and blocking are the owner's call, LEAN-CODE-AUDIT §1.4 / SW-7).
function changedStatus(g, fail, changed, inScope) {
  if (g.verdict === 'BLOCKED') return ['BLOCKED', 'BỊ CHẶN'];
  if (g.verdict === 'NOT_MEASURED') return ['NOT_MEASURED', 'CHƯA ĐO'];
  if (fail) return ['FAIL', 'KHÔNG ĐẠT'];
  if (!inScope) return changed ? ['NOT_IN_SCOPE', 'NGOÀI PHẠM VI — không quét tệp nào (không phải ĐẠT)'] : ['NO_CHANGES', 'KHÔNG CÓ TỆP ĐỔI — không quét tệp nào (không phải ĐẠT)'];
  return ['PASS', 'ĐẠT'];
}

function printChanged(other, v, g, report, baseSha, debt, all = [], json = false) {
  for (const e of other) console.log(`  ${e.level === 'blocked' ? '⛔' : '✗'} ${e.rule}: ${e.message}`);
  for (const f of v.chan) console.log(`  ✗ ${f.goc == null ? `R-STD-LCQ-1: nợ mới ${where(f)}${f.measure != null ? ` (${f.measure})` : ''}` : `R-STD-LCQ-2: nợ tăng ${where(f)} ${f.goc} → ${f.measure}`}`);
  for (const f of v.cu) console.log(`  · như ở gốc ${where(f)}${f.measure != null ? ` (${f.measure})` : ''} — nợ cũ, trả dần khi tiện`);
  if (g.delta.retired.length) console.log(`  ↓ đã trả ${g.delta.retired.length} mục của sổ nợ — chạy "debt --shrink" để thu nhỏ sổ nợ`);
  // [2027-01-01 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-411 — how many files changed, how many the policy covers, which it does not
  const scoped = report?.scope?.files ?? [];
  const outside = all.filter((p) => !scoped.includes(p)).sort();
  if (report?.scope) {
    console.log(`  ℹ ${all.length} tệp đổi so với ${baseSha.slice(0, 8)}, ${scoped.length} trong phạm vi chính sách (bizcity.code-quality.json)${scoped.length ? "; so với bản ở gốc, không chỉ sổ nợ — ĐẠT ở đây không thay quét đủ ở CI" : " — không tệp nào được quét"}`);
    if (outside.length) console.log(`  ℹ ngoài chính sách: ${outside.slice(0, 20).join(', ')}${outside.length > 20 ? ` … (+${outside.length - 20})` : ''}`);
  }
  const fail = v.chan.length > 0 || other.length > 0;
  const [status, label] = changedStatus(g, fail, all.length, scoped.length);
  console.log(`kiem-lean-code: ${report?.findings.length ?? 0} phát hiện · sổ nợ ${debt?.known.length ?? 0} · mới ${v.chan.filter((f) => f.goc == null).length} · tăng ${v.chan.filter((f) => f.goc != null).length} · như ở gốc ${v.cu.length} · trả so với gốc ${v.tra.length} · trả sổ nợ ${g.delta.retired.length} · dời ${g.delta.moved.length} — ${label}`);
  if (json) console.log(JSON.stringify({ schema: 'kiem-lean-code-changed@1', status, base: baseSha, changed: all.length, inScope: scoped.length, outsidePolicy: outside, new: v.chan.filter((f) => f.goc == null).length, worsened: v.chan.filter((f) => f.goc != null).length }));
  return status === 'PASS' || status === 'NOT_IN_SCOPE' || status === 'NO_CHANGES' ? 0 : 1;
}

async function changedMode(tool, repo, base, argv) {
  const cq = await import(pathToFileURL(tool).href);
  const baseSha = git(repo, ['rev-parse', '--verify', '-q', `${base}^{commit}`]);
  if (!baseSha) { console.log(`kiem-lean-code: không xác định được gốc so sánh "${base}" — không đo (không phải ĐẠT)`); return 2; }
  const policy = readJson(path.join(repo, POLICY_FILE));
  const debt = policy && readJson(path.join(repo, policy.debt));
  const exceptions = policy?.exceptions ? readJson(path.join(repo, policy.exceptions)) : undefined;
  const report = policy ? await cq.scan(repo, policy, { changed: baseSha, crossFile: true }) : undefined;
  // An older bizcity-platform ignores crossFile and leaves clones / cycles unmeasured — that is not a pass.
  if (report?.analyzers.some((a) => a.status === 'skipped')) { console.log('kiem-lean-code: bizcity-platform chưa có --cross-file (LCQ 0.7) — đoạn trùng / vòng import CHƯA ĐO (không phải ĐẠT); cập nhật bản sao bizcity-platform'); return 2; }
  const g = cq.checkGate({ policy, report, debt, exceptions, now: arg(argv, '--now') ?? new Date().toISOString() });
  const other = g.errors.filter((e) => e.level === 'blocked' || !['R-STD-LCQ-1', 'R-STD-LCQ-2'].includes(e.rule));
  let v = { chan: [...g.delta.new, ...g.delta.worsened], cu: [], tra: [] };
  const measured = g.verdict !== 'BLOCKED' && g.verdict !== 'NOT_MEASURED';
  if (measured && report.scope?.files.length) v = soVoiGoc({ delta: g.delta, head: report.findings, base: await quetGoc(cq, repo, baseSha, report.scope.files, [...g.delta.new, ...g.delta.worsened].some((f) => /^(jscpd|depcruise):/.test(f.rule))), matchDebt: cq.matchDebt });
  // [2027-01-01 10:02 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-411 — every changed file, in scope or not (the scanner keeps only the in-scope ones)
  const all = typeof cq.changedFiles === 'function' ? cq.changedFiles(repo, baseSha) ?? [] : report?.scope?.files ?? [];
  return printChanged(other, v, g, report, baseSha, debt, [...new Set(all)], argv.includes('--json'));
}

async function main(argv) {
  const dir = process.env.BIZCITY_PLATFORM_DIR;
  const tool = dir && path.join(dir, 'tools', 'code-quality-check.mjs');
  if (!tool || !existsSync(tool)) {
    console.error(`kiem-lean-code: thiếu ${dir ? tool : 'BIZCITY_PLATFORM_DIR'} — đặt BIZCITY_PLATFORM_DIR về bản sao bizcity-platform (main)`);
    return 2;
  }
  const repo = path.resolve(arg(argv, '--repo') ?? HERE);
  const rest = argv.filter((a, i) => a !== '--repo' && argv[i - 1] !== '--repo');
  if (rest.includes('--changed')) {
    try { return await changedMode(tool, repo, arg(rest, '--changed'), rest); } catch (e) { console.log(`kiem-lean-code: lỗi khi so với gốc — ${e.message} (không phải ĐẠT)`); return 2; }
  }
  const r = spawnSync(process.execPath, [tool, 'check', '--repo', repo, ...rest], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (out) console.log(out);
  const last = out.split(/\r?\n/).filter((l) => l.startsWith('code-quality-check:')).pop();
  console.log(`kiem-lean-code: ${last ? last.slice('code-quality-check: '.length) : `không đọc được kết quả (mã thoát ${r.status})`}`);
  return r.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
