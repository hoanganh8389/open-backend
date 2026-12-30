#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-299 — git merge-conflict markers in tracked text files block the pre-merge gate.
//   Seen 2026-12-30 on #1245: a merge of main left `<<<<<<< HEAD` … `>>>>>>> origin/main` in CHANGELOG.md, was committed and pushed, and
//   kiem:truoc-merge still said ĐẠT (no gate check looked for markers). OB-L0 asked for a blocking check.
//   A marker is a line that starts with `<<<<<<< `, `>>>>>>> `, `||||||| ` (diff3), or is exactly `<<<<<<<` / `>>>>>>>` / `|||||||`.
//   A lone `=======` is NOT a marker (Markdown setext headings use it); it is reported only between a `<<<<<<<` and a `>>>>>>>`.
//   Scope: every file `git ls-files` lists. Skipped: binary files (a NUL byte in the first 8 KiB, or an extension in BINARY_EXT) and the
//   files in EXCLUDE (each with its reason; a test fixture that holds markers on purpose goes there).
//   Usage: node tools/kiem-dau-xung-dot.mjs [--root <git dir>] [--json]   exit 0 ĐẠT · 1 KHÔNG ĐẠT · 2 not a git tree
import { spawnSync } from 'node:child_process';
import { openSync, readSync, closeSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Extensions read as binary without opening them. */
export const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.tgz', '.gz', '.zip', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.sqlite', '.db', '.mo', '.wasm']);
/** Tracked text files allowed to hold markers on purpose: path ⇒ reason. Empty today: no fixture in the repository holds markers. */
export const EXCLUDE = {};

const START = /^(<<<<<<<|>>>>>>>|\|\|\|\|\|\|\|)( |$)/;

/** Marker lines of one text (1-based line numbers). */
export function markersIn(text) {
  const out = [];
  let open = false;
  text.split(/\r?\n/).forEach((line, i) => {
    const m = START.exec(line);
    if (m) { out.push({ line: i + 1, text: line.slice(0, 80) }); open = m[1] === '<<<<<<<' ? true : m[1] === '>>>>>>>' ? false : open; return; }
    if (open && line === '=======') out.push({ line: i + 1, text: line });
  });
  return out;
}

function isBinary(file) {
  if (BINARY_EXT.has(path.extname(file).toLowerCase())) return true;
  const fd = openSync(file, 'r');
  try { const b = Buffer.alloc(8192); const n = readSync(fd, b, 0, b.length, 0); return b.subarray(0, n).includes(0); } finally { closeSync(fd); }
}

/** Scan the tracked files of a git work tree. */
export function scan(root = ROOT) {
  const r = spawnSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return { error: `not a git work tree: ${root}` };
  const files = r.stdout.split('\0').filter(Boolean);
  const found = []; let binary = 0; let excluded = 0; let missing = 0;
  for (const f of files) {
    if (EXCLUDE[f]) { excluded++; continue; }
    const abs = path.join(root, f);
    try { if (!statSync(abs).isFile()) { missing++; continue; } } catch { missing++; continue; }
    if (isBinary(abs)) { binary++; continue; }
    for (const m of markersIn(readFileSync(abs, 'utf8'))) found.push({ file: f, ...m });
  }
  return { files: files.length, binary, excluded, missing, found };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--root');
  const s = scan(i > 0 ? path.resolve(process.argv[i + 1]) : ROOT);
  if (s.error) { console.error(`kiem-dau-xung-dot: ${s.error}`); process.exit(2); }
  if (process.argv.includes('--json')) console.log(JSON.stringify(s, null, 1));
  for (const m of s.found) console.log(`${m.file}:${m.line}: conflict marker ${JSON.stringify(m.text)}`);
  const files = new Set(s.found.map((m) => m.file));
  console.log(`kiem-dau-xung-dot: ${s.files} tracked files, ${s.binary} binary skipped, ${s.excluded} excluded (EXCLUDE), ${s.found.length} marker line(s) in ${files.size} file(s) — ${s.found.length ? 'KHÔNG ĐẠT: resolve the merge (keep both sides where both belong), remove every marker line, commit' : 'ĐẠT'}`);
  process.exit(s.found.length ? 1 : 0);
}
