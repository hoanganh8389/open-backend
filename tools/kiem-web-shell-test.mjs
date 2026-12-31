#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 09:34 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-386 — cổng chạy TOÀN BỘ test của web-shell (packages/web-shell/test/*.test.mjs) trên Postgres thử.
//   #1329 thêm khoá i18n `sync.peer.firstPacketHint` (sai khuôn snake_case) ⇒ i18n-shell.test đỏ trên main mà cổng vẫn ĐẠT, vì cổng không chạy test node nào của web-shell.
//   Đo 2026-12-31: 673 test, ~150 s, 0 bỏ qua khi có TEST_DATABASE_URL. Không có TEST_DATABASE_URL ⇒ SKIP (thoát 3), không bao giờ ĐẠT; còn test bị bỏ qua ⇒ SKIP. Cần dist.
//
//   node tools/kiem-web-shell-test.mjs    thoát 0 ĐẠT · 1 hỏng · 3 SKIP
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dem, MA_SKIP } from './kiem-console-csdl.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAU = 'packages/web-shell/test/*.test.mjs';

function main() {
  if (!process.env.TEST_DATABASE_URL) {
    console.log('kiem-web-shell-test: SKIP — không có TEST_DATABASE_URL (một số test web-shell chạy app mẫu trên Postgres thử)');
    return MA_SKIP;
  }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', MAU], { cwd: ROOT, encoding: 'utf8', env: process.env, maxBuffer: 256 << 20 });
  const d = dem(r.stdout ?? '');
  const tom = `tests ${d.tests} · pass ${d.pass} · fail ${d.fail} · cancelled ${d.cancelled} · skipped ${d.skipped} · todo ${d.todo} · ${((Date.now() - t0) / 1000).toFixed(1)} s`;
  if (r.status !== 0 || d.fail !== 0 || d.cancelled !== 0 || !(d.pass > 0)) {
    const hong = (r.stdout ?? '').split('\n').filter((l) => /^\s*not ok /.test(l)).slice(0, 12).map((l) => `  ${l.trim().slice(0, 200)}`);
    console.log([...hong, ...(r.stderr ?? '').trim().split('\n').slice(-5).map((l) => `  ${l.slice(0, 200)}`)].join('\n'));
    console.log(`kiem-web-shell-test: ${tom} — KHÔNG ĐẠT (thoát ${r.status})`);
    return 1;
  }
  if (d.skipped > 0 || d.todo > 0) { console.log(`kiem-web-shell-test: ${tom} — SKIP: còn test bị bỏ qua, chưa đo đủ`); return MA_SKIP; }
  console.log(`kiem-web-shell-test: ${tom} — ĐẠT`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
