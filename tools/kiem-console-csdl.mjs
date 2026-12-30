#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-301 (bắt rẻ của L-300) bắt rẻ (2): cổng chạy hai bộ test console trên Postgres thật khi có TEST_DATABASE_URL.
//   #1244 làm main đỏ ở ob08-console (hai createServer trong một tiến trình) mà cổng vẫn ĐẠT vì cổng không chạy test CSDL nào. Không có TEST_DATABASE_URL ⇒ SKIP
//   (thoát 3, in lý do), không bao giờ ĐẠT; có mà còn test bị bỏ qua / huỷ ⇒ cũng SKIP. Mỗi tệp test tự tạo CSDL riêng (_csdl.mjs csdlMoi). Cần dist (`pnpm run build`).
//
//   node tools/kiem-console-csdl.mjs    chạy ob08-console + lf09-console-migrations; thoát 0 ĐẠT · 1 hỏng · 3 SKIP
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TEP = ['packages/server/test/ob08-console.test.mjs', 'packages/server/test/lf09-console-migrations.test.mjs'];
export const MA_SKIP = 3;

/** Đọc các dòng tổng của reporter TAP (`# pass 12`). Thuần. */
export function dem(tap) {
  const o = {};
  for (const k of ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) o[k] = Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(tap)?.[1] ?? NaN);
  return o;
}

function main() {
  if (!process.env.TEST_DATABASE_URL) {
    console.log('kiem-console-csdl: SKIP — không có TEST_DATABASE_URL (ob08-console + lf09 cần Postgres thử; vd TEST_DATABASE_URL=postgres://octest:octest@127.0.0.1:55499/postgres)');
    return MA_SKIP;
  }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=2', ...TEP], { cwd: ROOT, encoding: 'utf8', env: process.env, maxBuffer: 64 << 20 });
  const d = dem(r.stdout ?? '');
  const giay = ((Date.now() - t0) / 1000).toFixed(1);
  const tom = `tests ${d.tests} · pass ${d.pass} · fail ${d.fail} · cancelled ${d.cancelled} · skipped ${d.skipped} · todo ${d.todo} · ${giay} s`;
  if (r.status !== 0 || !(d.fail === 0) || !(d.cancelled === 0) || !(d.pass > 0)) {
    const hong = (r.stdout ?? '').split('\n').filter((l) => /^\s*not ok /.test(l)).slice(0, 10).map((l) => `  ${l.trim().slice(0, 200)}`);
    const loi = [...new Set((r.stdout ?? '').split('\n').filter((l) => /^\s*error: /.test(l)).map((l) => l.trim().slice(0, 200)))].slice(0, 3).map((l) => `  ${l}`);
    console.log([...hong, ...loi, ...(r.stderr ?? '').trim().split('\n').slice(-5).map((l) => `  ${l.slice(0, 200)}`)].join('\n'));
    console.log(`kiem-console-csdl: ${tom} — KHÔNG ĐẠT (thoát ${r.status})`);
    return 1;
  }
  if (d.skipped > 0 || d.todo > 0) {
    console.log(`kiem-console-csdl: ${tom} — SKIP: còn test bị bỏ qua, chưa đo đủ`);
    return MA_SKIP;
  }
  console.log(`kiem-console-csdl: ${tom} — ĐẠT`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
