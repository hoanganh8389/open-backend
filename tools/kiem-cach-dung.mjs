#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 12:08 AM Johnny Chu - Chu Hoàng Anh] OB-L1 (OB-L3 đề xuất, OB-L0 giao) — chạy ĐÚNG các dòng cách dùng ghi ở đầu mỗi tools/*.mjs, bỏ cờ tuỳ chọn.
//   L-277 / L-278 cùng một lỗi: test luôn truyền cờ tuỳ chọn (--at) nên đường mặc định của công cụ không bao giờ chạy, dù đầu tệp và CHANGELOG
//   chỉ người dùng chạy đúng dạng không cờ. Công cụ này lấy mỗi dòng `node tools/<tệp> …` ở đầu tệp, bỏ mọi nhóm `[…]` (tuỳ chọn), thay `<…>` bằng giá trị
//   khai trong tools/kiem-cach-dung.json, rồi chạy. Đạt = thoát 0, hoặc một lần từ chối ĐÃ KHAI (mã thoát + lý do trong tệp khai). Thoát 2 / in cách dùng
//   trên một dạng đã ghi = ĐỎ. Dòng cần CSDL, mạng, repo khác, ghi tệp, hay chạy rất lâu thì khai `skip` có lý do: liệt kê là SKIP, không bao giờ tính đạt.
//   Dòng mà kiem-truoc-merge đã chạy đúng y như vậy thì ghi GATE (đã chạy ở cổng, không chạy lại). Một dòng làm đổi cây git ⇒ ĐỎ.
//
//   node tools/kiem-cach-dung.mjs                 chạy mọi dòng; có ĐỎ ⇒ thoát 1
//   node tools/kiem-cach-dung.mjs --list          chỉ in kế hoạch (dòng · cách xử lý), không chạy gì
//   node tools/kiem-cach-dung.mjs --json          in kết quả JSON
//   node tools/kiem-cach-dung.mjs --only <tệp>    chỉ các dòng của một công cụ (vd silk-ref.mjs)
//   node tools/kiem-cach-dung.mjs --no-changelog  bỏ các ví dụ `node tools/…` lấy từ CHANGELOG.md (mặc định có, ghi nguồn CHANGELOG.md:<dòng>)
//   Chỉ báo, không nằm trong kiem-truoc-merge: lượt đầy đủ mất ~45–55 s trên máy dev (ngưỡng cổng 30 s) — OB-L0 2026-12-30. [2026-12-30 12:21 AM Johnny Chu - Chu Hoàng Anh] OB-L1
//   --khai <json> dùng tệp khai khác, --tools <thư mục> quét thư mục khác (chỉ để test; dòng vẫn chạy với cwd = gốc repo)
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Lines of the leading comment block (shebang, //, /* … *\/, blank) of a tool file. Pure. */
export function headerLines(src) {
  const out = [];
  let inBlock = false;
  for (const l of src.split('\n')) {
    const t = l.trim();
    if (inBlock) { out.push(l); if (t.includes('*/')) inBlock = false; continue; }
    if (t.startsWith('/*')) { out.push(l); inBlock = !t.includes('*/'); continue; }
    if (!t || t.startsWith('//') || t.startsWith('#!')) { out.push(l); continue; }
    break;
  }
  return out;
}

/** Split argument text into tokens; `<…>` and `[…]` groups (nested) stay one token. Pure. */
function tokens(s) {
  const out = []; let cur = ''; let depth = 0;
  for (const ch of s) {
    if (ch === '[' || ch === '<') depth += 1;
    if (ch === ']' || ch === '>') depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const isArgToken = (t) => !/^(\d?>|\||&)/.test(t) && (/^[-<[…]/.test(t) || /^[\x21-\x7e]+$/.test(t)); // không lấy chuyển hướng / ống của shell

/**
 * The documented usage lines of one tool: `{ file, doc, args }`. `doc` = the line as written (description cut at the first run of 2+ spaces,
 * a backtick, or the first prose word); `args` = the same without optional `[…]` groups, placeholders left as `<…>`. Pure.
 */
export function usageLines(file, src) {
  return usageIn(file, headerLines(src));
}

/** Same parse over any text lines (used for CHANGELOG examples); `where` = 1-based line number in the source. Pure. */
// [2026-12-30 12:21 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — ví dụ CLI trong CHANGELOG cũng là dạng đã ghi: cùng một bộ tách dòng
export function usageIn(file, rawLines, source) {
  const out = [];
  for (const [i, raw] of rawLines.entries()) {
    if (!raw.includes(`node tools/${file}`)) continue;
    const m = new RegExp(`node tools/${file.replace(/[.]/g, '\\.')}(?=\\s|$|\`)([^\`\\n]*)`).exec(raw);
    if (!m) continue;
    const rest = m[1].replace(/\*\/.*$/, '').split(/\s{2,}/)[0];
    const toks = [];
    for (const t of tokens(rest.trim())) { if (!isArgToken(t)) break; toks.push(t.replace(/[,;:]$/, '')); }
    const doc = toks.join(' ');
    const args = toks.filter((t) => !t.startsWith('['));
    out.push({ file, doc, args, ...(source ? { source: `${source}:${i + 1}` } : {}) });
  }
  return out;
}

/**
 * Decide how to treat one usage line from the declarations: `{ kind: 'run' | 'skip' | 'gate', argv?, reason?, refusal? }`. Pure.
 * Declarations: `{ tools: { <file>: { values?: { '<x>': 'v' }, skip?: reason, lines?: { <doc>: { skip?, refusal?: { exit, reason }, values? } } } }, gate: [ '<file> <args>' ] }`.
 */
/** A declared precondition holds when its base folder (env var, else `path` from the repo root) contains `file` (or exists, with no `file`). */
export function preconditionMet(need, env = process.env) {
  const base = (need.env && env[need.env]) || (need.path && path.resolve(ROOT, need.path));
  return !!base && existsSync(path.resolve(base, need.file ?? '.'));
}

export function plan(line, khai) {
  const t = khai.tools?.[line.file] ?? {};
  const l = t.lines?.[line.doc] ?? t.lines?.[line.args.join(' ')] ?? {};
  const key = [line.file, ...line.args].join(' ');
  if (l.skip) return { kind: 'skip', reason: l.skip };
  if (t.skip) return { kind: 'skip', reason: t.skip };
  // [2026-12-30 12:14 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — điều kiện trước đã khai (biến môi trường hoặc thư mục): thiếu ⇒ SKIP có tên, không tính là đạt
  const need = khai.needs?.[l.needs ?? t.needs];
  if (need && !preconditionMet(need)) return { kind: 'skip', reason: `precondition: ${need.reason}` };
  if ((khai.gate ?? []).includes(key)) return { kind: 'gate', reason: 'kiem-truoc-merge runs this exact line' };
  const values = { ...(t.values ?? {}), ...(l.values ?? {}) };
  const argv = [];
  for (const a of line.args) {
    if (a in values || /[<…]/.test(a)) {
      if (!(a in values)) return { kind: 'skip', reason: `needs a declared value for ${a}` };
      const v = values[a]; argv.push(...(Array.isArray(v) ? v : [v]));
    } else argv.push(a);
  }
  return { kind: 'run', argv, ...(l.refusal ? { refusal: l.refusal } : {}) };
}

// [2026-12-30 12:14 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — một dòng lỡ ghi tệp: trả cây về như trước (chỉ tệp sạch trước lúc chạy), để dòng sau không đọc trạng thái do dòng trước ghi
const statusMap = (txt) => new Map(txt.split(/\r?\n/).filter(Boolean).map((l) => [l.slice(3).replace(/^"|"$/g, ''), l.slice(0, 2)]));
export function restoreTree(cwd, before) {
  const was = statusMap(before); const left = [];
  for (const [p, code] of statusMap(gitStatus(cwd))) {
    if (was.has(p)) { if (was.get(p) !== code) left.push(p); continue; }
    if (code === '??') rmSync(path.join(cwd, p), { force: true });
    else spawnSync('git', ['checkout', '--', p], { cwd });
  }
  return left;
}
const gitStatus = (cwd) => spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd, encoding: 'utf8' }).stdout;

/** Run one planned line with cwd = repo root. Returns `{ status: 'PASS'|'FAIL', exit, ms, why? }`. */
export function runLine(toolsDir, p, line, { timeout = 120_000, cwd = ROOT } = {}) {
  const before = gitStatus(cwd);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(toolsDir, line.file), ...p.argv], { cwd, encoding: 'utf8', timeout, env: { ...process.env, FORCE_COLOR: '0' } });
  const ms = Date.now() - t0;
  const exit = r.status ?? (r.signal ? `signal ${r.signal}` : 'none');
  const tail = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ').slice(0, 300);
  if (gitStatus(cwd) !== before) {
    const left = restoreTree(cwd, before);
    return { status: 'FAIL', exit, ms, why: `the line changed the git tree (a documented form must not write unless declared)${left.length ? ` — NOT restored: ${left.join(', ')}` : ' — restored'}` };
  }
  if (r.error?.code === 'ETIMEDOUT') return { status: 'FAIL', exit, ms, why: `timed out after ${timeout} ms` };
  if (exit === 0) return { status: 'PASS', exit, ms };
  if (p.refusal && exit === p.refusal.exit) return { status: 'PASS', exit, ms, why: `declared refusal: ${p.refusal.reason}` };
  return { status: 'FAIL', exit, ms, why: exit === 2 ? `usage refusal on a documented form: ${tail}` : tail };
}

/** Lines the pre-merge gate runs exactly (file + args), from its exported list; entries that need the platform checkout or a database are left out (the gate may SKIP them). */
// [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-301 (bắt rẻ của L-300): máy kiểm cần CSDL (canCsdl) của cổng có thể SKIP ⇒ không tính là dòng cổng đã chạy
export async function gateLines() {
  const { DANH_SACH } = await import(pathToFileURL(path.join(ROOT, 'tools', 'kiem-truoc-merge.mjs')).href);
  return DANH_SACH.filter((x) => !x.canNen && !x.canCsdl).map((x) => [path.basename(x.tep), ...(x.doi ?? [])].join(' '));
}

async function main(argv) {
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const toolsDir = path.resolve(ROOT, opt('--tools') ?? 'tools');
  const khaiPath = path.resolve(ROOT, opt('--khai') ?? 'tools/kiem-cach-dung.json');
  const khai = existsSync(khaiPath) ? JSON.parse(readFileSync(khaiPath, 'utf8')) : { tools: {} };
  // dòng mà cổng kiem-truoc-merge chạy đúng y như vậy (trừ máy kiểm cần nền, cổng có thể SKIP chúng) ⇒ GATE, không chạy lại
  if (!opt('--khai')) khai.gate = [...(khai.gate ?? []), ...(await gateLines())];
  const only = opt('--only');
  const files = readdirSync(toolsDir).filter((f) => /\.(mjs|cjs)$/.test(f) && f !== 'kiem-cach-dung.mjs' && (!only || f === only)).sort();
  const rows = [];
  const lines = files.flatMap((f) => usageLines(f, readFileSync(path.join(toolsDir, f), 'utf8')));
  // [2026-12-30 12:21 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — thêm ví dụ trong CHANGELOG (dòng chưa có ở đầu tệp), ghi nguồn CHANGELOG.md:<dòng>
  const cl = path.join(ROOT, 'CHANGELOG.md');
  if (!argv.includes('--no-changelog') && existsSync(cl)) {
    const clLines = readFileSync(cl, 'utf8').split('\n');
    const seen = new Set(lines.map((l) => `${l.file} ${l.args.join(' ')}`));
    for (const f of files) for (const l of usageIn(f, clLines, 'CHANGELOG.md')) {
      const k = `${l.file} ${l.args.join(' ')}`;
      if (!seen.has(k)) { seen.add(k); lines.push(l); }
    }
  }
  for (const line of lines) {
    const p = plan(line, khai);
    if (argv.includes('--list') || p.kind !== 'run') { rows.push({ ...line, kind: p.kind, status: p.kind === 'run' ? 'PLAN' : p.kind.toUpperCase(), why: p.reason, argv: p.argv }); continue; }
    rows.push({ ...line, kind: 'run', argv: p.argv, ...runLine(toolsDir, p, line) });
  }
  const count = (s) => rows.filter((r) => r.status === s).length;
  const summary = { PASS: count('PASS'), FAIL: count('FAIL'), SKIP: count('SKIP'), GATE: count('GATE'), PLAN: count('PLAN'), ms: rows.reduce((a, r) => a + (r.ms ?? 0), 0) };
  if (argv.includes('--json')) console.log(JSON.stringify({ summary, rows }, null, 2));
  else {
    for (const r of rows) console.log(`${r.status.padEnd(4)} ${r.file} ${r.doc}${r.source ? ` [${r.source}]` : ""}${r.argv && r.kind === 'run' ? `  → ${r.argv.join(' ')}` : ''}${r.exit !== undefined ? ` (exit ${r.exit}, ${r.ms} ms)` : ''}${r.why ? `\n       ${r.why}` : ''}`);
    console.log(`kiem-cach-dung: ${rows.length} dòng · ĐẠT ${summary.PASS} · ĐỎ ${summary.FAIL} · SKIP ${summary.SKIP} · cổng đã chạy ${summary.GATE}${summary.PLAN ? ` · kế hoạch ${summary.PLAN}` : ''} · ${(summary.ms / 1000).toFixed(1)} s — ${summary.FAIL ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
  }
  return summary.FAIL ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
