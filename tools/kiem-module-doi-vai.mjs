#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 07:48 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 — bắt rẻ trong kiem:truoc-merge cho luật "migration module không đổi vai" (chủ duyệt 2026-12-31):
//   mọi tệp .sql được git theo dõi của module, ví dụ và khuôn app (không gồm migration lõi packages/platform/db, không gồm test / fixtures) qua đúng hàm
//   findRoleSwitchStatements của lõi (dist) mà runModuleMigrations dùng lúc chạy. Có câu đổi vai ⇒ in tệp:dòng, thoát 1.
//
//   node tools/kiem-module-doi-vai.mjs              kiểm repo (cần `pnpm run build` trước)
//   node tools/kiem-module-doi-vai.mjs --self-test  mẫu đỏ / xanh
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'packages', 'platform', 'dist', 'db', 'migration-safety.js');

/** Tệp .sql được kiểm: không phải migration lõi, không phải test / fixtures. Thuần. */
export function laTepKiem(f) {
  return /\.sql$/i.test(f) && !f.startsWith('packages/platform/db/') && !/(^|\/)(test|tests|fixtures)\//.test(f);
}

/** Lỗi của các tệp [{ tep, sql }]: [{ tep, dong, loai, chu }]. */
export function kiem(tepList, find) {
  return tepList.flatMap(({ tep, sql }) => find(sql).map((s) => ({ tep, dong: s.line, loai: s.kind, chu: s.text })));
}

const MAU = [
  ['đỏ: RESET ROLE', 'CREATE TABLE a (id int);\nRESET ROLE;', 1],
  ['đỏ: khối DO, chữ lẫn hoa thường', "DO $$ BEGIN pErFoRm set_config('ROLE', 'x', true); END $$;", 1],
  ['xanh: chú thích, chuỗi, cột role', "-- RESET ROLE\nUPDATE u SET role = 'a';\nCOMMENT ON TABLE u IS 'SET ROLE';", 0],
];

async function main(argv) {
  if (!existsSync(DIST)) { console.log(`kiem-module-doi-vai: thiếu ${path.relative(ROOT, DIST)} — chạy \`pnpm run build\` trước — KHÔNG ĐẠT`); return 1; }
  const { findRoleSwitchStatements } = await import(pathToFileURL(DIST).href);
  if (argv.includes('--self-test')) {
    let hong = 0;
    for (const [ten, sql, mong] of MAU) {
      const n = kiem([{ tep: 'x.sql', sql }], findRoleSwitchStatements).length;
      if (n !== mong) hong++;
      console.log(`${n === mong ? '✓' : '✗'} ${ten}: ${n} (mong ${mong})`);
    }
    console.log(`kiem-module-doi-vai --self-test: ${MAU.length - hong}/${MAU.length} mẫu đúng — ${hong ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
    return hong ? 1 : 0;
  }
  const tep = execFileSync('git', ['ls-files', '-z', '*.sql'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean).filter(laTepKiem);
  const loi = kiem(tep.map((t) => ({ tep: t, sql: readFileSync(path.join(ROOT, t), 'utf8') })), findRoleSwitchStatements);
  for (const l of loi) console.log(`  ${l.tep}:${l.dong} ${l.loai} «${l.chu}» — migration module chạy dưới vai mod_<khoá>_owner, không được đổi vai (MODULE_MIGRATION_ROLE_SWITCH)`);
  console.log(`kiem-module-doi-vai: ${tep.length} tệp .sql · câu đổi vai ${loi.length} — ${loi.length ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
  return loi.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
