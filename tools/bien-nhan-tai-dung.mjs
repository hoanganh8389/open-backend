#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 11:47 AM Johnny Chu - Chu Hoàng Anh] LEAN-07 (chủ duyệt 2026-12-29: B + R1 + S2) — biên nhận dùng lại lõi cho từng app: mỗi app một tệp JSON
//   ghim nội dung bằng băm cây (sha256) + commit nền, ghi chỗ DÙNG LẠI và phát hiện DỰNG LẠI theo năm vùng UAR · Entity · Action · View · Trust
//   (bộ kiểm ④ của tools/kiem-repo-khach.mjs; định nghĩa: docs/uar/10-KIEN-TRUC.md §5.1).
//
//   node tools/bien-nhan-tai-dung.mjs --write                    ghi lại biên nhận của mọi app trong repo (templates/* + examples/*)
//   node tools/bien-nhan-tai-dung.mjs --check                    (cổng trước merge) biên nhận đủ, đúng nội dung, phát hiện = sổ nợ; app ngoài: đọc lại bản ghim
//   node tools/bien-nhan-tai-dung.mjs --ngoai <owner/repo>@<commit>   tải app kết nối tại commit đó (gh api, chỉ đọc), ghi biên nhận ngoài; phát hiện chỉ LIỆT KÊ
//   [--json]
//
//   Biên nhận: docs/receipts/tai-dung/<thư mục>--<app>.json (trong repo) · docs/receipts/tai-dung/external/<repo>@<commit 8>.json (app ngoài).
//   Sổ nợ: docs/receipts/tai-dung/no.json — phát hiện đã biết của app TRONG repo, mỗi dòng có lý do + người quyết; --check KHÔNG ĐẠT khi có phát hiện mới
//   ngoài sổ, hoặc một dòng sổ không còn xảy ra (xoá dòng đó: nợ chỉ giảm). Phát hiện của app ngoài không sửa ở đây, không chặn — chỉ in.
//   Lõi để so: thư mục nguồn packages/ (đọc như gói phát hành). Thoát: 0 ĐẠT · 1 KHÔNG ĐẠT · 2 dùng sai.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, tgzEntries } from './ban-phat-hanh.mjs';
import { REUSE_AREAS, checkCustomerRepo, sourceFiles } from './kiem-repo-khach.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = 'bizcity_reuse_receipt@1';
export const DEFINITION = 'docs/uar/10-KIEN-TRUC.md §5.1';
const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage']);

/** App trong repo: mọi thư mục con của templates/ và examples/. */
export function repoApps(root = ROOT) {
  const out = [];
  for (const top of ['templates', 'examples']) {
    const d = path.join(root, top);
    if (!existsSync(d)) continue;
    for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) out.push(`${top}/${e.name}`);
  }
  return out.sort();
}

function listFiles(dir, base = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out);
    else if (e.isFile()) out.push({ name: path.relative(base, p).split(path.sep).join('/'), body: readFileSync(p) });
  }
  return out;
}

/** Băm cây: sha256 của các dòng "<sha256 tệp>  <tên>" xếp theo tên; tệp chữ CRLF → LF (bản checkout Windows / Linux cho cùng một băm). */
export function treeHash(files) {
  const norm = (b) => (b.subarray(0, 8000).includes(0) ? b : Buffer.from(b.toString('utf8').replace(/\r\n/g, '\n'), 'utf8'));
  const rows = files.map((f) => `${sha256(norm(f.body))}  ${f.name}`).sort((a, b) => (a.slice(66) < b.slice(66) ? -1 : 1));
  return { files: files.length, sha256: sha256(Buffer.from(`${rows.join('\n')}\n`, 'utf8')) };
}

const findingKey = (app, h) => `${app}|${h.file}|${h.area}|${h.what}`;

/** Biên nhận của một app (thư mục `dir`, tên `app`). */
export function buildReceipt({ app, dir, coreFiles, source }) {
  const r = checkCustomerRepo(dir, [], { coreFiles });
  const findings = r.findings.map(({ area, file, line, what, use }) => ({ area, file, line, what, use }));
  const other = r.errors.filter((e) => !/\[LEAN-07 /.test(e));
  return {
    schema: SCHEMA,
    gate: 'LEAN-07',
    definition: DEFINITION,
    app,
    source: { ...source, tree: treeHash(listFiles(dir)) },
    reused: r.stats.reuse,
    findings,
    extensionErrors: other,
  };
}

const receiptPath = (root, app) => path.join(root, 'docs', 'receipts', 'tai-dung', `${app.replace(/\//g, '--')}.json`);
const extDir = (root) => path.join(root, 'docs', 'receipts', 'tai-dung', 'external');
const debtPath = (root) => path.join(root, 'docs', 'receipts', 'tai-dung', 'no.json');
const stable = (rc) => JSON.stringify({ ...rc, source: { ...rc.source, commit: undefined } });

function baseCommit(root) {
  try { return execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: root, encoding: 'utf8' }).trim(); } catch { return null; }
}

/** --check: [{ app, ok, why }] + nợ. */
export function checkReceipts({ root = ROOT, coreFiles = sourceFiles(path.join(root, 'packages')) } = {}) {
  const rows = [];
  const debt = existsSync(debtPath(root)) ? JSON.parse(readFileSync(debtPath(root), 'utf8')) : { items: [] };
  const debtKeys = new Set(debt.items.map((d) => `${d.app}|${d.file}|${d.area}|${d.what}`));
  const seen = new Set();
  for (const app of repoApps(root)) {
    const p = receiptPath(root, app);
    const now = buildReceipt({ app, dir: path.join(root, app), coreFiles, source: { repo: 'hoanganh8389/open-backend', path: app, commit: null } });
    const why = [];
    if (!existsSync(p)) why.push('chưa có biên nhận — chạy node tools/bien-nhan-tai-dung.mjs --write');
    else {
      const old = JSON.parse(readFileSync(p, 'utf8'));
      if (old.schema !== SCHEMA) why.push(`schema ${old.schema} ≠ ${SCHEMA}`);
      if (old.source?.tree?.sha256 !== now.source.tree.sha256) why.push(`biên nhận cũ: băm cây ${String(old.source?.tree?.sha256).slice(0, 12)} ≠ hiện tại ${now.source.tree.sha256.slice(0, 12)} — chạy --write`);
      else if (stable(old) !== stable(now)) why.push('nội dung biên nhận khác kết quả kiểm hiện tại (lõi đổi?) — chạy --write');
    }
    for (const h of now.findings) {
      const k = findingKey(app, h);
      seen.add(k);
      if (!debtKeys.has(k)) why.push(`phát hiện mới ngoài sổ nợ: ${h.file}:${h.line} [${h.area}] ${h.what} — dùng ${h.use}`);
    }
    for (const e of now.extensionErrors) why.push(`kiem-repo-khach: ${e}`);
    rows.push({ app, ok: why.length === 0, findings: now.findings.length, why });
  }
  const stale = debt.items.filter((d) => !seen.has(`${d.app}|${d.file}|${d.area}|${d.what}`));
  const external = [];
  if (existsSync(extDir(root))) {
    for (const f of readdirSync(extDir(root)).filter((x) => x.endsWith('.json')).sort()) {
      const rc = JSON.parse(readFileSync(path.join(extDir(root), f), 'utf8'));
      const okShape = rc.schema === SCHEMA && /^[0-9a-f]{40}$/.test(rc.source?.commit ?? '') && /^[0-9a-f]{64}$/.test(rc.source?.tree?.sha256 ?? '') && Array.isArray(rc.findings);
      external.push({ file: f, ok: okShape, app: rc.app, findings: rc.findings?.length ?? 0, why: okShape ? [] : ['biên nhận ngoài sai khuôn (schema / commit 40 hex / tree sha256 / findings)'] });
    }
  }
  return { rows, stale, external, debt: debt.items.length };
}

function writeRepo(root, coreFiles) {
  const commit = baseCommit(root);
  const out = [];
  mkdirSync(path.dirname(receiptPath(root, 'x/y')), { recursive: true });
  for (const app of repoApps(root)) {
    const rc = buildReceipt({ app, dir: path.join(root, app), coreFiles, source: { repo: 'hoanganh8389/open-backend', path: app, commit } });
    const p = receiptPath(root, app);
    // Không đổi gì ngoài commit nền ⇒ giữ tệp cũ (không tạo diff vô nghĩa).
    if (existsSync(p) && stable(JSON.parse(readFileSync(p, 'utf8'))) === stable(rc)) { out.push({ app, kept: true, findings: rc.findings.length }); continue; }
    writeFileSync(p, `${JSON.stringify(rc, null, 2)}\n`);
    out.push({ app, kept: false, findings: rc.findings.length });
  }
  return out;
}

function writeExternal(root, coreFiles, spec) {
  const m = /^([\w.-]+\/[\w.-]+)@([0-9a-f]{40})$/.exec(spec ?? '');
  if (!m) throw new Error('--ngoai cần <owner/repo>@<commit 40 hex>');
  const [, repo, commit] = m;
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'tai-dung-'));
  try {
    const tgz = path.join(tmp, 'src.tgz');
    writeFileSync(tgz, execFileSync('gh', ['api', `repos/${repo}/tarball/${commit}`], { maxBuffer: 512 * 1024 * 1024 }));
    const dir = path.join(tmp, 'app');
    for (const e of tgzEntries(tgz)) {
      const name = e.name.split('/').slice(1).join('/');
      if (!name || name.split('/').some((s) => SKIP.has(s) || s === '..')) continue;
      const p = path.join(dir, name);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, e.body);
    }
    const app = repo.split('/')[1];
    const rc = buildReceipt({ app: `${repo}`, dir, coreFiles, source: { repo, path: '.', commit } });
    rc.note = 'App kết nối ghim tại commit; phát hiện chỉ liệt kê, không sửa trong app đó (chủ 2026-12-29).';
    mkdirSync(extDir(root), { recursive: true });
    const p = path.join(extDir(root), `${app}@${commit.slice(0, 8)}.json`);
    writeFileSync(p, `${JSON.stringify(rc, null, 2)}\n`);
    return { app: repo, file: path.relative(root, p).split(path.sep).join('/'), findings: rc.findings, tree: rc.source.tree };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const root = ROOT;
  const coreFiles = sourceFiles(path.join(root, 'packages'));
  if (args.includes('--write')) {
    const out = writeRepo(root, coreFiles);
    console.log(json ? JSON.stringify(out) : `bien-nhan-tai-dung --write: ${out.length} app · ghi ${out.filter((x) => !x.kept).length} · giữ ${out.filter((x) => x.kept).length} · phát hiện ${out.reduce((s, x) => s + x.findings, 0)}`);
  } else if (args.includes('--ngoai')) {
    let r;
    try { r = writeExternal(root, coreFiles, args[args.indexOf('--ngoai') + 1]); } catch (e) { console.error(`bien-nhan-tai-dung: ${e.message}`); process.exit(2); }
    console.log(json ? JSON.stringify(r) : `bien-nhan-tai-dung --ngoai ${r.app}: ${r.file} · ${r.tree.files} tệp · cây ${r.tree.sha256.slice(0, 12)} · phát hiện ${r.findings.length} (liệt kê, không sửa ở app đó)\n${r.findings.map((h) => `  - ${h.file}:${h.line} [${h.area}] ${h.what}`).join('\n')}`);
  } else if (args.includes('--check')) {
    const r = checkReceipts({ root, coreFiles });
    const bad = r.rows.filter((x) => !x.ok);
    const extBad = r.external.filter((x) => !x.ok);
    const fail = bad.length + r.stale.length + extBad.length;
    if (json) console.log(JSON.stringify({ ok: !fail, ...r }));
    else {
      for (const x of bad) console.log(`  ✗ ${x.app}\n${x.why.map((w) => `      ${w}`).join('\n')}`);
      for (const d of r.stale) console.log(`  ✗ sổ nợ: ${d.app} ${d.file} [${d.area}] ${d.what} không còn xảy ra — xoá dòng này khỏi docs/receipts/tai-dung/no.json`);
      for (const x of r.external) console.log(`  ${x.ok ? '·' : '✗'} ngoài ${x.app} (${x.file}): ${x.findings} phát hiện (liệt kê, không chặn)${x.why.length ? ` — ${x.why.join('; ')}` : ''}`);
      console.log(`bien-nhan-tai-dung: ${r.rows.length} app · biên nhận lỗi ${bad.length} · nợ ${r.debt} (cũ ${r.stale.length}) · app ngoài ${r.external.length} — ${fail ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
    }
    process.exit(fail ? 1 : 0);
  } else {
    console.error('Dùng: node tools/bien-nhan-tai-dung.mjs --write | --check | --ngoai <owner/repo>@<commit> [--json]');
    process.exit(2);
  }
}
