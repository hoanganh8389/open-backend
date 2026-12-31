#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer platform
// [2026-12-31 08:57 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 — a migration a PR adds must be numbered ABOVE the newest file of the same folder on the
//   merge-base. A file numbered at or below it reaches databases that already have the newer one: one-database `migrate apply` applies it out of order, and
//   before L-381 `migrateSites` skipped it on every site without a word. Reads git only (a few ms), no database.
//   node tools/kiem-so-migration.mjs --base <ref>   check the files this branch adds since <ref> (the gate passes the merge-base with origin/main)
//   node tools/kiem-so-migration.mjs --self-test    check the checker on sample data (a low number must be caught)
//   Exit: 0 PASS · 1 FAIL · 2 git cannot answer / no --base.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIG = /^(.*\/)?(\d{4})_[^/]*\.sql$/;

/** `{ folder, num, file }` of a numbered migration path, or null (down/ files and test fixtures are not migrations a database runs). */
export function migrationOf(p) {
  const m = MIG.exec(p);
  if (!m || /(^|\/)down\//.test(p) || /(^|\/)test\//.test(p)) return null;
  return { folder: (m[1] ?? '').replace(/\/$/, ''), num: Number(m[2]), file: p };
}

/** Findings: an added migration numbered at or below the newest one of its folder on the base. */
export function kiemSo(added, baseFiles) {
  const newest = new Map();
  for (const p of baseFiles) { const x = migrationOf(p); if (x && x.num > (newest.get(x.folder)?.num ?? -1)) newest.set(x.folder, x); }
  const loi = [];
  for (const p of added) {
    const x = migrationOf(p);
    const top = x && newest.get(x.folder);
    if (top && x.num <= top.num) {
      loi.push(`${x.file}: số ${String(x.num).padStart(4, '0')} không lớn hơn tệp mới nhất của thư mục ở gốc (${path.posix.basename(top.file)}) — `
        + `database đã có tệp mới hơn sẽ áp tệp này lệch thứ tự. Cách sửa: đổi số thành ${String(top.num + 1).padStart(4, '0')} (hoặc lớn hơn tệp mới nhất hiện có).`);
    }
  }
  return loi;
}

function selfTest() {
  const base = ['packages/platform/db/migrations/0042_a.sql', 'packages/platform/db/migrations/0041_b.sql', 'packages/platform/db/migrations/down/0042_a.down.sql', 'examples/x/migrations/0101_n.sql'];
  const cases = [
    [['packages/platform/db/migrations/0043_new.sql'], 0, 'above the newest'],
    [['packages/platform/db/migrations/0040_late.sql'], 1, 'below the newest'],
    [['packages/platform/db/migrations/0042_twin.sql'], 1, 'same number as the newest'],
    [['packages/platform/db/migrations/down/0001_x.down.sql'], 0, 'down file ignored'],
    [['examples/x/migrations/0101_dup.sql', 'examples/y/migrations/0001_first.sql'], 1, 'per folder: a new folder starts free'],
    [['packages/platform/test/fixtures/m/0001_f.sql'], 0, 'test fixture ignored'],
  ];
  let bad = 0;
  for (const [added, want, what] of cases) {
    const got = kiemSo(added, base).length;
    if (got !== want) { bad++; console.error(`self-test: ${what}: ${got} findings, want ${want}`); }
  }
  console.log(bad ? `kiem-so-migration --self-test: ${bad} ca sai — KHÔNG ĐẠT` : `kiem-so-migration --self-test: ${cases.length} ca — ĐẠT`);
  return bad ? 1 : 0;
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest();
  const i = argv.indexOf('--base');
  const base = i >= 0 ? argv[i + 1] : undefined;
  if (!base) { console.error('kiem-so-migration: thiếu --base <ref> (cổng truyền merge-base với origin/main)'); return 2; }
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean);
  let added, baseFiles;
  try {
    added = git('diff', '--name-only', '--no-renames', '--diff-filter=A', base, 'HEAD');
    baseFiles = git('ls-tree', '-r', '--name-only', base);
  } catch (err) { console.error(`kiem-so-migration: git không trả lời (${String(err.message).split('\n')[0]})`); return 2; }
  const loi = kiemSo(added, baseFiles);
  for (const l of loi) console.error(`  ${l}`);
  const n = added.filter((p) => migrationOf(p)).length;
  console.log(loi.length ? `kiem-so-migration: ${loi.length} migration số thấp — KHÔNG ĐẠT` : `kiem-so-migration: ${n} migration thêm mới, số đều cao hơn gốc — ĐẠT`);
  return loi.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
