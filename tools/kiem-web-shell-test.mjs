#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 09:34 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-386 — cổng chạy TOÀN BỘ test của web-shell (packages/web-shell/test/*.test.mjs) trên Postgres thử.
//   #1329 thêm khoá i18n `sync.peer.firstPacketHint` (sai khuôn snake_case) ⇒ i18n-shell.test đỏ trên main mà cổng vẫn ĐẠT, vì cổng không chạy test node nào của web-shell.
//   Đo 2026-12-31: 673 test, ~150 s, 0 bỏ qua khi có TEST_DATABASE_URL. Không có TEST_DATABASE_URL ⇒ SKIP (thoát 3), không bao giờ ĐẠT; còn test bị bỏ qua ⇒ SKIP. Cần dist.
//
//   node tools/kiem-web-shell-test.mjs    thoát 0 ĐẠT · 1 hỏng · 3 SKIP
// [2027-01-01 12:01 AM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — hỏng ⇒ TAP ĐẦY ĐỦ của mọi tệp hỏng ghi vào <thư mục tạm của hệ điều hành>/kiem-web-shell-test-*/hong.tap, in đường dẫn
//   (trước chỉ in dòng "not ok <n> - <tệp>": loc-cot, tim-ban-ghi hỏng dưới tải cổng 2026-12-31 mà không còn chữ lỗi nào). --mau <glob> chỉ để test.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dem, MA_SKIP } from './kiem-console-csdl.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAU = 'packages/web-shell/test/*.test.mjs';

// [2027-01-01 12:01 AM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — khối TAP của từng tệp cấp đầu (từ "# Subtest: <tệp>" tới hết khối YAML sau dòng kết quả); giữ khối "not ok". Thuần.
export function khoiHong(tap) {
  const L = String(tap ?? '').split(/\r?\n/); const out = []; let cur = null; let ket = null;
  const dong = () => { if (cur && ket === 'not ok') out.push(cur.join('\n')); cur = null; ket = null; };
  for (const l of L) {
    if (/^# Subtest: /.test(l)) { dong(); cur = [l]; continue; }
    if (!cur) continue;
    if (ket && !/^ {2}/.test(l)) { dong(); continue; }
    cur.push(l);
    const m = /^(not ok|ok) \d+ /.exec(l); if (m) ket = m[1];
  }
  dong();
  return out;
}

function main() {
  // [2027-01-01 06:10 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-394 — --ten <tên>: cổng dùng lại máy kiểm này cho một bộ test khác (--mau), lời in mang đúng tên bộ đó
  const ti = process.argv.indexOf('--ten'); const ten = ti >= 0 ? process.argv[ti + 1] : 'kiem-web-shell-test';
  if (!process.env.TEST_DATABASE_URL) {
    console.log(`${ten}: SKIP — không có TEST_DATABASE_URL (máy kiểm chạy test trên Postgres thử)`);
    return MA_SKIP;
  }
  const t0 = Date.now();
  const i = process.argv.indexOf('--mau'); const mau = i >= 0 ? process.argv[i + 1] : MAU;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', mau], { cwd: ROOT, encoding: 'utf8', env: process.env, maxBuffer: 256 << 20 });
  const d = dem(r.stdout ?? '');
  const tom = `tests ${d.tests} · pass ${d.pass} · fail ${d.fail} · cancelled ${d.cancelled} · skipped ${d.skipped} · todo ${d.todo} · ${((Date.now() - t0) / 1000).toFixed(1)} s`;
  if (r.status !== 0 || d.fail !== 0 || d.cancelled !== 0 || !(d.pass > 0)) {
    const hong = (r.stdout ?? '').split('\n').filter((l) => /^\s*not ok /.test(l)).slice(0, 12).map((l) => `  ${l.trim().slice(0, 200)}`);
    console.log([...hong, ...(r.stderr ?? '').trim().split('\n').slice(-5).map((l) => `  ${l.slice(0, 200)}`)].join('\n'));
    // [2027-01-01 12:01 AM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — giữ TAP đầy đủ của tệp hỏng (không có khối nào ⇒ giữ cả đầu ra)
    const k = khoiHong(r.stdout); const tep = path.join(mkdtempSync(path.join(os.tmpdir(), 'kiem-web-shell-test-')), 'hong.tap');
    writeFileSync(tep, `${k.length ? k.join('\n\n') : r.stdout ?? ''}\n\n# stderr\n${r.stderr ?? ''}`);
    // [2027-01-01 12:29 AM Johnny Chu - Chu Hoàng Anh] OB-L4 L-391 — lần đỏ đầu có tệp này: một tệp chết cả tiến trình (exitCode 1, không ca nào hỏng) có khối không kèm chi tiết ⇒ giữ thêm toàn bộ đầu ra cạnh hong.tap
    writeFileSync(path.join(path.dirname(tep), 'day-du.tap'), `${r.stdout ?? ''}\n\n# stderr\n${r.stderr ?? ''}`);
    console.log(`  TAP đầy đủ của tệp hỏng: ${tep}`);
    console.log(`  toàn bộ đầu ra: ${path.join(path.dirname(tep), 'day-du.tap')}`);
    console.log(`${ten}: ${tom} — KHÔNG ĐẠT (thoát ${r.status})`);
    return 1;
  }
  if (d.skipped > 0 || d.todo > 0) { console.log(`${ten}: ${tom} — SKIP: còn test bị bỏ qua, chưa đo đủ`); return MA_SKIP; }
  console.log(`${ten}: ${tom} — ĐẠT`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
